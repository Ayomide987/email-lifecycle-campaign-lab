'use strict';
/**
 * Executable lifecycle state machine + synthetic simulation.
 *
 * Core ideas a hiring manager should be able to interrogate:
 *  - Enrolment is explicit state: current step, status, next send time, history.
 *  - Suppression is checked at SEND time, not enrolment time (people buy,
 *    complain and unsubscribe between steps).
 *  - Frequency capping is global across flows, with a narrow exemption for
 *    service-adjacent post-purchase mail.
 *  - Sunset is a policy with teeth: unengaged subscribers are re-permissioned,
 *    then suppressed, protecting sender reputation.
 *  - All simulation data is synthetic and seeded, so results are reproducible
 *    and never presented as real campaign performance.
 */
const { FLOWS, getFlow, getStep, render } = require('./flows');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

const DEFAULT_POLICY = {
  frequencyCapPer7Days: 3,
  recentPurchaserSuppressDays: 14, // cart/browse/win-back/sunset pause after a purchase
  sunsetUnengagedDays: 180,
  winBackInactiveDays: 90,
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createSubscriber(overrides = {}) {
  return {
    id: overrides.id || 'sub-1',
    firstName: overrides.firstName || 'Ada',
    email: overrides.email || 'ada@example.invalid',
    status: overrides.status || 'subscribed', // subscribed | unsubscribed | complained | bounced | suppressed
    subscribedAt: overrides.subscribedAt ?? 0,
    lastOrderAt: overrides.lastOrderAt ?? null,
    lastEngagedAt: overrides.lastEngagedAt ?? overrides.subscribedAt ?? 0,
    cartItem: overrides.cartItem || 'the linen throw',
    productName: overrides.productName || 'the oak side table',
    behaviour: overrides.behaviour || {}, // e.g. { clicked: true, opened: false, returned_to_checkout: true }
    sendLog: overrides.sendLog || [], // timestamps of sent emails (for frequency cap)
  };
}

/** Why a send must not happen right now, or null if it may proceed. */
function suppressionReason(subscriber, flow, now, policy = DEFAULT_POLICY) {
  if (subscriber.status === 'unsubscribed') return 'unsubscribed';
  if (subscriber.status === 'complained') return 'spam-complaint';
  if (subscriber.status === 'bounced') return 'hard-bounce';
  if (subscriber.status === 'suppressed') return 'suppressed-sunset';
  if (
    flow.suppressRecentPurchasers &&
    subscriber.lastOrderAt !== null &&
    now - subscriber.lastOrderAt < policy.recentPurchaserSuppressDays * DAY
  ) {
    return 'recent-purchaser';
  }
  if (!flow.frequencyCapExempt) {
    const recent = subscriber.sendLog.filter((t) => now - t < 7 * DAY && t <= now);
    if (recent.length >= policy.frequencyCapPer7Days) return 'frequency-cap';
  }
  return null;
}

function enrol(subscriber, flowId, now) {
  const flow = getFlow(flowId);
  if (!flow) throw new Error(`Unknown flow: ${flowId}`);
  const first = flow.steps[0];
  return {
    subscriberId: subscriber.id,
    flowId,
    stepId: first.id,
    status: 'active', // active | completed | exited | suppressed
    enrolledAt: now,
    nextSendAt: now + first.delayHours * HOUR,
    history: [{ at: now, event: 'enrolled', stepId: first.id }],
  };
}

function exitEnrolment(enrolment, now, reason) {
  enrolment.status = reason === 'suppress_subscriber' ? 'suppressed' : 'exited';
  enrolment.nextSendAt = null;
  enrolment.history.push({ at: now, event: 'exited', reason });
  return enrolment;
}

/** Apply an external event (purchase, unsubscribe, engagement...) to an enrolment. */
function applyEvent(enrolment, subscriber, eventType, now) {
  const flow = getFlow(enrolment.flowId);
  if (enrolment.status !== 'active') return enrolment;
  if (eventType === 'unsubscribed') subscriber.status = 'unsubscribed';
  if (eventType === 'complained') subscriber.status = 'complained';
  if (eventType === 'order_placed') subscriber.lastOrderAt = now;
  if (eventType === 'opened' || eventType === 'clicked') subscriber.lastEngagedAt = now;
  if (flow.exitOn.includes(eventType)) return exitEnrolment(enrolment, now, eventType);
  enrolment.history.push({ at: now, event: eventType });
  return enrolment;
}

function nextStepId(step, subscriber) {
  if (step.branch) {
    const value = Boolean(subscriber.behaviour[step.branch.on]);
    return value ? step.branch.ifTrue : step.branch.ifFalse;
  }
  return step.next ?? null;
}

/**
 * Attempt to send the enrolment's current step at `now`.
 * Returns { sent, reason?, message? } and advances the state machine.
 * A frequency-cap block defers (retry tomorrow); hard suppression exits.
 */
function attemptSend(enrolment, subscriber, now, policy = DEFAULT_POLICY) {
  if (enrolment.status !== 'active') return { sent: false, reason: 'not-active' };
  if (now < enrolment.nextSendAt) return { sent: false, reason: 'not-due' };
  const flow = getFlow(enrolment.flowId);
  const step = getStep(flow, enrolment.stepId);
  if (!step) return { sent: false, reason: 'unknown-step' };

  const reason = suppressionReason(subscriber, flow, now, policy);
  if (reason === 'frequency-cap') {
    enrolment.nextSendAt = now + DAY; // defer, do not drop the step
    enrolment.history.push({ at: now, event: 'deferred', reason });
    return { sent: false, reason, deferredTo: enrolment.nextSendAt };
  }
  if (reason) {
    exitEnrolment(enrolment, now, reason);
    return { sent: false, reason };
  }

  const variantIndex = Math.abs(hashCode(subscriber.id + step.id)) % step.subjects.length;
  const message = {
    flowId: flow.id,
    stepId: step.id,
    to: subscriber.email,
    subject: render(step.subjects[variantIndex], subscriber),
    subjectVariant: variantIndex,
    preheader: render(step.preheader, subscriber),
    text: render(step.text, subscriber),
    html: render(step.html, subscriber),
    sentAt: now,
  };
  subscriber.sendLog.push(now);
  enrolment.history.push({ at: now, event: 'sent', stepId: step.id });

  const upcoming = nextStepId(step, subscriber);
  if (!upcoming) {
    if (step.onComplete === 'suppress_subscriber') {
      subscriber.status = 'suppressed';
      exitEnrolment(enrolment, now, 'suppress_subscriber');
    } else {
      enrolment.status = 'completed';
      enrolment.nextSendAt = null;
      enrolment.history.push({ at: now, event: 'completed' });
    }
  } else {
    const next = getStep(flow, upcoming);
    enrolment.stepId = upcoming;
    enrolment.nextSendAt = now + next.delayHours * HOUR;
  }
  return { sent: true, message };
}

function hashCode(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  return h;
}

/** Which lifecycle trigger (if any) a subscriber qualifies for at `now`. */
function dueTrigger(subscriber, now, policy = DEFAULT_POLICY) {
  if (subscriber.status !== 'subscribed') return null;
  const unengagedDays = (now - subscriber.lastEngagedAt) / DAY;
  if (unengagedDays >= policy.sunsetUnengagedDays) return 'sunset';
  if (
    subscriber.lastOrderAt !== null &&
    (now - subscriber.lastOrderAt) / DAY >= policy.winBackInactiveDays &&
    unengagedDays >= 30
  ) {
    return 'win-back';
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Synthetic simulation                                                */
/* ------------------------------------------------------------------ */

// Illustrative engagement probabilities per flow (synthetic, labelled).
// These exist to exercise the funnel maths, NOT to claim real performance.
const SIM_RATES = {
  welcome: { open: 0.52, click: 0.18, convert: 0.045 },
  'abandoned-cart': { open: 0.46, click: 0.22, convert: 0.09 },
  'browse-abandonment': { open: 0.34, click: 0.11, convert: 0.025 },
  'post-purchase': { open: 0.58, click: 0.16, convert: 0.03 },
  'win-back': { open: 0.24, click: 0.07, convert: 0.02 },
  sunset: { open: 0.09, click: 0.03, convert: 0.002 },
};

function emptyMetrics() {
  return { enrolled: 0, sent: 0, opened: 0, clicked: 0, converted: 0, suppressed: 0, deferred: 0, exited: 0 };
}

function withRates(m) {
  const pct = (n, d) => (d === 0 ? 0 : Math.round((n / d) * 1000) / 10);
  return {
    ...m,
    openRatePct: pct(m.opened, m.sent),
    clickRatePct: pct(m.clicked, m.sent),
    clickToOpenPct: pct(m.clicked, m.opened),
    conversionRatePct: pct(m.converted, m.sent),
  };
}

/**
 * Simulate `count` synthetic subscribers entering every flow over a
 * 60-day window. Deterministic for a given seed.
 */
function simulate({ count = 600, seed = 42, policy = DEFAULT_POLICY } = {}) {
  const rng = mulberry32(seed);
  const metrics = {};
  for (const flow of FLOWS) metrics[flow.id] = emptyMetrics();
  const start = Date.UTC(2026, 0, 1);

  for (let i = 0; i < count; i++) {
    const flow = FLOWS[i % FLOWS.length];
    const m = metrics[flow.id];
    const enrolledAt = start + Math.floor(rng() * 20) * DAY;
    const subscriber = createSubscriber({
      id: `sim-${i}`,
      email: `sim-${i}@example.invalid`,
      subscribedAt: enrolledAt - 200 * DAY,
      lastEngagedAt: flow.id === 'sunset' ? enrolledAt - 190 * DAY : enrolledAt - 5 * DAY,
      lastOrderAt: flow.id === 'win-back' || flow.id === 'post-purchase' ? enrolledAt - 100 * DAY : null,
      behaviour: {
        clicked: rng() < 0.4,
        opened: rng() < 0.5,
        returned_to_checkout: rng() < 0.35,
      },
    });
    // A slice of the synthetic list is dirty on purpose, to prove suppression.
    const roll = rng();
    if (roll < 0.03) subscriber.status = 'unsubscribed';
    else if (roll < 0.045) subscriber.status = 'complained';
    else if (roll < 0.06) subscriber.status = 'bounced';
    else if (roll < 0.11 && flow.suppressRecentPurchasers) subscriber.lastOrderAt = enrolledAt - 2 * DAY;

    const enrolment = enrol(subscriber, flow.id, enrolledAt);
    m.enrolled += 1;
    let guard = 0;
    while (enrolment.status === 'active' && guard++ < 50) {
      const now = enrolment.nextSendAt;
      if (now === null || now > start + 90 * DAY) break;
      const result = attemptSend(enrolment, subscriber, now, policy);
      if (!result.sent) {
        if (result.reason === 'frequency-cap') { m.deferred += 1; continue; }
        m.suppressed += 1;
        break;
      }
      m.sent += 1;
      const rates = SIM_RATES[flow.id];
      const opened = rng() < rates.open;
      const clicked = opened && rng() < rates.click / Math.max(rates.open, 0.0001);
      const converted = clicked && rng() < rates.convert / Math.max(rates.click, 0.0001);
      if (opened) { m.opened += 1; subscriber.lastEngagedAt = now; }
      if (clicked) m.clicked += 1;
      if (converted) {
        m.converted += 1;
        applyEvent(enrolment, subscriber, 'order_placed', now);
        if (enrolment.status === 'exited') m.exited += 1;
      }
      if (flow.id === 'sunset' && (opened || clicked)) {
        applyEvent(enrolment, subscriber, opened ? 'opened' : 'clicked', now);
      }
    }
    if (enrolment.status === 'suppressed') m.exited += 1;
  }

  const flows = {};
  let totals = emptyMetrics();
  for (const flow of FLOWS) {
    flows[flow.id] = withRates(metrics[flow.id]);
    for (const key of Object.keys(totals)) totals[key] += metrics[flow.id][key];
  }
  return {
    synthetic: true,
    disclaimer: 'Synthetic simulation over invented subscribers and illustrative rates. Not real campaign results.',
    seed,
    subscribersSimulated: count,
    flows,
    totals: withRates(totals),
  };
}

module.exports = {
  HOUR, DAY, DEFAULT_POLICY, SIM_RATES,
  createSubscriber, suppressionReason, enrol, applyEvent, attemptSend,
  dueTrigger, simulate, withRates, mulberry32,
};
