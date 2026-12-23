'use strict';
const assert = require('node:assert');
const { FLOWS, DELIVERABILITY_CHECKLIST, getFlow } = require('../src/flows');
const {
  DAY, HOUR, createSubscriber, suppressionReason, enrol, applyEvent,
  attemptSend, dueTrigger, simulate, withRates,
} = require('../src/engine');

let passed = 0; let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok - ${name}`); }
  catch (err) { failed += 1; console.log(`FAIL - ${name}: ${err.message}`); }
}
const T0 = Date.UTC(2026, 0, 1);

/* Flow catalogue */
check('six lifecycle flows exist with triggers and steps', () => {
  assert.strictEqual(FLOWS.length, 6);
  assert.deepStrictEqual(FLOWS.map((f) => f.id),
    ['welcome', 'abandoned-cart', 'browse-abandonment', 'post-purchase', 'win-back', 'sunset']);
  for (const f of FLOWS) { assert.ok(f.trigger); assert.ok(f.steps.length >= 2); }
});
check('every email has 2+ subject variants, text and HTML with unsubscribe', () => {
  for (const f of FLOWS) for (const s of f.steps) {
    assert.ok(s.subjects.length >= 2, s.id);
    assert.ok(s.text.includes('Unsubscribe'), s.id);
    assert.ok(s.html.includes('Unsubscribe'), s.id);
    assert.ok(s.html.includes('fictional'), s.id);
  }
});
check('branch and next targets all resolve to real steps', () => {
  for (const f of FLOWS) {
    const ids = new Set(f.steps.map((s) => s.id));
    for (const s of f.steps) {
      if (s.branch) {
        if (s.branch.ifTrue) assert.ok(ids.has(s.branch.ifTrue), s.id);
        if (s.branch.ifFalse) assert.ok(ids.has(s.branch.ifFalse), s.id);
      }
      if (s.next) assert.ok(ids.has(s.next), s.id);
    }
  }
});
check('deliverability checklist covers SPF, DKIM, DMARC and hygiene', () => {
  const text = DELIVERABILITY_CHECKLIST.map((c) => c.item).join(' ');
  for (const term of ['SPF', 'DKIM', 'DMARC', 'bounce', 'complaint', 'unsubscribe']) {
    assert.ok(text.toLowerCase().includes(term.toLowerCase()), term);
  }
});

/* State machine transitions */
check('welcome: engaged subscriber takes the engaged branch then completes', () => {
  const sub = createSubscriber({ behaviour: { clicked: true } });
  const e = enrol(sub, 'welcome', T0);
  let r = attemptSend(e, sub, T0);
  assert.ok(r.sent); assert.strictEqual(e.stepId, 'welcome-2-engaged');
  r = attemptSend(e, sub, e.nextSendAt);
  assert.ok(r.sent); assert.strictEqual(e.stepId, 'welcome-3');
  r = attemptSend(e, sub, e.nextSendAt);
  assert.ok(r.sent); assert.strictEqual(e.status, 'completed');
});
check('welcome: unengaged subscriber takes the story branch', () => {
  const sub = createSubscriber({ behaviour: { clicked: false } });
  const e = enrol(sub, 'welcome', T0);
  attemptSend(e, sub, T0);
  assert.strictEqual(e.stepId, 'welcome-2-story');
});
check('send before due time is refused as not-due', () => {
  const sub = createSubscriber({});
  const e = enrol(sub, 'abandoned-cart', T0);
  const r = attemptSend(e, sub, T0); // first cart email is +1h
  assert.strictEqual(r.sent, false); assert.strictEqual(r.reason, 'not-due');
});
check('purchase exits abandoned-cart flow immediately', () => {
  const sub = createSubscriber({});
  const e = enrol(sub, 'abandoned-cart', T0);
  applyEvent(e, sub, 'order_placed', T0 + HOUR);
  assert.strictEqual(e.status, 'exited');
  assert.strictEqual(sub.lastOrderAt, T0 + HOUR);
});
check('checkout start exits browse flow (cart flow takes over)', () => {
  const sub = createSubscriber({});
  const e = enrol(sub, 'browse-abandonment', T0);
  applyEvent(e, sub, 'checkout_started', T0 + HOUR);
  assert.strictEqual(e.status, 'exited');
});
check('browse flow ends after step 1 when subscriber does not click', () => {
  const sub = createSubscriber({ behaviour: { clicked: false } });
  const e = enrol(sub, 'browse-abandonment', T0);
  const r = attemptSend(e, sub, e.nextSendAt);
  assert.ok(r.sent); assert.strictEqual(e.status, 'completed');
});
check('rendered message personalises subject and body', () => {
  const sub = createSubscriber({ firstName: 'Tunde' });
  const e = enrol(sub, 'welcome', T0);
  const r = attemptSend(e, sub, T0);
  assert.ok(r.message.text.includes('Tunde'));
  assert.ok(!r.message.text.includes('{{firstName}}'));
});

/* Suppression */
check('unsubscribed, complained and bounced are always suppressed', () => {
  for (const status of ['unsubscribed', 'complained', 'bounced']) {
    const sub = createSubscriber({ status });
    assert.ok(suppressionReason(sub, getFlow('welcome'), T0), status);
    const e = enrol(sub, 'welcome', T0);
    assert.strictEqual(attemptSend(e, sub, T0).sent, false);
    assert.strictEqual(e.status, 'exited');
  }
});
check('recent purchaser is suppressed from cart flow but not post-purchase', () => {
  const sub = createSubscriber({ lastOrderAt: T0 - 2 * DAY });
  assert.strictEqual(suppressionReason(sub, getFlow('abandoned-cart'), T0), 'recent-purchaser');
  assert.strictEqual(suppressionReason(sub, getFlow('post-purchase'), T0), null);
});
check('purchaser outside the 14-day window is no longer suppressed', () => {
  const sub = createSubscriber({ lastOrderAt: T0 - 15 * DAY });
  assert.strictEqual(suppressionReason(sub, getFlow('abandoned-cart'), T0), null);
});
check('unsubscribe event mid-flow stops later steps', () => {
  const sub = createSubscriber({ behaviour: { clicked: true } });
  const e = enrol(sub, 'welcome', T0);
  attemptSend(e, sub, T0);
  applyEvent(e, sub, 'unsubscribed', T0 + DAY);
  assert.strictEqual(e.status, 'exited');
  assert.strictEqual(attemptSend(e, sub, T0 + 3 * DAY).sent, false);
});

/* Frequency cap */
check('frequency cap defers the 4th email in 7 days instead of dropping it', () => {
  const sub = createSubscriber({ sendLog: [T0 - DAY, T0 - 2 * DAY, T0 - 3 * DAY] });
  const e = enrol(sub, 'welcome', T0);
  const r = attemptSend(e, sub, T0);
  assert.strictEqual(r.sent, false);
  assert.strictEqual(r.reason, 'frequency-cap');
  assert.strictEqual(e.status, 'active');
  assert.strictEqual(e.nextSendAt, T0 + DAY);
});
check('post-purchase mail is exempt from the frequency cap', () => {
  const sub = createSubscriber({ sendLog: [T0 - DAY, T0 - 2 * DAY, T0 - 3 * DAY, T0 - 4 * DAY] });
  assert.strictEqual(suppressionReason(sub, getFlow('post-purchase'), T0), null);
});
check('old sends fall out of the rolling 7-day cap window', () => {
  const sub = createSubscriber({ sendLog: [T0 - 8 * DAY, T0 - 9 * DAY, T0 - 10 * DAY] });
  assert.strictEqual(suppressionReason(sub, getFlow('welcome'), T0), null);
});

/* Sunset + win-back triggers */
check('sunset trigger fires at 180 days unengaged, not before', () => {
  const sub = createSubscriber({ lastEngagedAt: T0 - 179 * DAY });
  assert.strictEqual(dueTrigger(sub, T0), null);
  sub.lastEngagedAt = T0 - 180 * DAY;
  assert.strictEqual(dueTrigger(sub, T0), 'sunset');
});
check('win-back trigger needs 90 days since order and 30 unengaged', () => {
  const sub = createSubscriber({ lastOrderAt: T0 - 100 * DAY, lastEngagedAt: T0 - 40 * DAY });
  assert.strictEqual(dueTrigger(sub, T0), 'win-back');
  sub.lastEngagedAt = T0 - 5 * DAY;
  assert.strictEqual(dueTrigger(sub, T0), null);
});
check('completing sunset without engagement suppresses the subscriber', () => {
  const sub = createSubscriber({ lastEngagedAt: T0 - 190 * DAY });
  const e = enrol(sub, 'sunset', T0);
  assert.ok(attemptSend(e, sub, T0).sent);
  assert.ok(attemptSend(e, sub, e.nextSendAt).sent);
  assert.strictEqual(sub.status, 'suppressed');
  assert.strictEqual(e.status, 'suppressed');
});
check('engagement during sunset exits and saves the subscriber', () => {
  const sub = createSubscriber({ lastEngagedAt: T0 - 190 * DAY });
  const e = enrol(sub, 'sunset', T0);
  attemptSend(e, sub, T0);
  applyEvent(e, sub, 'clicked', T0 + DAY);
  assert.strictEqual(e.status, 'exited');
  assert.strictEqual(sub.status, 'subscribed');
  assert.strictEqual(sub.lastEngagedAt, T0 + DAY);
});

/* Metrics + simulation */
check('metrics rates are computed correctly', () => {
  const m = withRates({ enrolled: 100, sent: 200, opened: 100, clicked: 40, converted: 10, suppressed: 5, deferred: 2, exited: 3 });
  assert.strictEqual(m.openRatePct, 50);
  assert.strictEqual(m.clickRatePct, 20);
  assert.strictEqual(m.clickToOpenPct, 40);
  assert.strictEqual(m.conversionRatePct, 5);
});
check('zero sends produce zero rates, not NaN', () => {
  const m = withRates({ enrolled: 0, sent: 0, opened: 0, clicked: 0, converted: 0, suppressed: 0, deferred: 0, exited: 0 });
  assert.strictEqual(m.openRatePct, 0);
});
check('simulation is deterministic for a fixed seed', () => {
  const a = simulate({ count: 600, seed: 42 });
  const b = simulate({ count: 600, seed: 42 });
  assert.deepStrictEqual(a.totals, b.totals);
});
check('simulation is labelled synthetic and suppresses dirty addresses', () => {
  const r = simulate({ count: 600, seed: 42 });
  assert.strictEqual(r.synthetic, true);
  assert.ok(r.disclaimer.includes('Not real'));
  assert.ok(r.totals.suppressed > 0, 'dirty slice should be suppressed');
  assert.ok(r.totals.sent > 0);
  for (const f of FLOWS) assert.ok(r.flows[f.id].enrolled > 0, f.id);
});
check('funnel ordering holds: sent >= opened >= clicked >= converted', () => {
  const r = simulate({ count: 1200, seed: 7 });
  for (const [id, m] of Object.entries(r.flows)) {
    assert.ok(m.sent >= m.opened && m.opened >= m.clicked && m.clicked >= m.converted, id);
  }
});

console.log(`\n${passed} passed, ${failed} failed, ${passed + failed} total`);
process.exit(failed ? 1 : 0);
