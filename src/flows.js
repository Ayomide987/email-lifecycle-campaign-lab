'use strict';
/**
 * Fictional brand: "Zuri Home Living" (invented for this lab; any resemblance
 * is coincidental). All copy, subscribers, events and metrics are synthetic.
 *
 * Each flow is data, not hard-coded send logic: trigger, ordered steps with
 * delays, subject-line variants, plain-text + HTML copy, optional behaviour
 * branch, and exit conditions. The engine in engine.js interprets this data
 * as a state machine, which is how production tools (Klaviyo/Brevo) model it.
 */

function email(subjects, preheader, heading, paragraphs, ctaLabel, ctaUrl) {
  const text = [
    heading,
    '',
    ...paragraphs,
    '',
    `${ctaLabel}: ${ctaUrl}`,
    '',
    '— Zuri Home Living (fictional brand, portfolio lab)',
    'You are receiving this because you subscribed or shopped with us.',
    'Unsubscribe: {{unsubscribeUrl}}',
  ].join('\n');
  const html = [
    '<!doctype html><html><body style="margin:0;background:#f6f3ef;font-family:Arial,Helvetica,sans-serif;color:#1f2937">',
    '<div style="display:none;max-height:0;overflow:hidden">', preheader, '</div>',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">',
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;padding:32px">',
    `<tr><td><h1 style="margin:0 0 16px;font-size:26px">${heading}</h1>`,
    ...paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.55">${p}</p>`),
    `<p style="margin:22px 0"><a href="${ctaUrl}" style="background:#0f766e;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${ctaLabel}</a></p>`,
    '<p style="font-size:12px;color:#6b7280">Zuri Home Living (fictional brand, portfolio lab). ',
    'You are receiving this because you subscribed or shopped with us. ',
    '<a href="{{unsubscribeUrl}}">Unsubscribe</a></p>',
    '</td></tr></table></td></tr></table></body></html>',
  ].join('');
  return { subjects, preheader, text, html };
}

const FLOWS = [
  {
    id: 'welcome',
    name: 'Welcome series',
    trigger: 'subscribed',
    purpose: 'Turn a new subscriber into a first-time buyer without discounting immediately.',
    exitOn: ['order_placed', 'unsubscribed', 'complained'],
    suppressRecentPurchasers: false,
    steps: [
      {
        id: 'welcome-1', delayHours: 0,
        ...email(
          ['Welcome to Zuri, {{firstName}}', 'Your home, but calmer', 'Start with the pieces people re-order'],
          'What we make, why it lasts, and where to begin.',
          'Welcome to Zuri, {{firstName}}',
          ['Thanks for joining. We make durable home essentials in small batches — designed to be repaired, not replaced.',
           'Start with the three pieces customers come back for, then tell us what your home needs most.'],
          'Shop bestsellers', 'https://example.invalid/bestsellers'),
        branch: { on: 'clicked', ifTrue: 'welcome-2-engaged', ifFalse: 'welcome-2-story' },
      },
      {
        id: 'welcome-2-engaged', delayHours: 48,
        ...email(
          ['You looked — here is how to choose', 'Sizing, materials, care: the honest guide'],
          'A practical guide before you spend anything.',
          'Choosing well beats buying twice',
          ['You browsed our bestsellers, so here is the guide we wish every shopper read first: materials, sizing and care, with no pressure to buy today.'],
          'Read the guide', 'https://example.invalid/guide'),
        next: 'welcome-3',
      },
      {
        id: 'welcome-2-story', delayHours: 72,
        ...email(
          ['Why we repair instead of replace', 'The Zuri workshop story'],
          'Small batches, spare parts, honest materials.',
          'Built to be kept',
          ['Every Zuri piece ships with spare parts and a repair guide. It costs us more upfront and saves you replacing things every year.'],
          'See how it works', 'https://example.invalid/story'),
        next: 'welcome-3',
      },
      {
        id: 'welcome-3', delayHours: 96,
        ...email(
          ['10% off your first order, {{firstName}}', 'A small welcome, if you are ready'],
          'One code, no countdown theatre.',
          'Ready when you are',
          ['If you have found something you like, here is 10% off your first order: WELCOME10. It does not expire this week — buy when it is right.'],
          'Use WELCOME10', 'https://example.invalid/shop'),
        next: null,
      },
    ],
  },
  {
    id: 'abandoned-cart',
    name: 'Abandoned cart',
    trigger: 'checkout_started',
    purpose: 'Recover checkouts with help first, incentive last.',
    exitOn: ['order_placed', 'unsubscribed', 'complained'],
    suppressRecentPurchasers: true,
    steps: [
      {
        id: 'cart-1', delayHours: 1,
        ...email(
          ['Did something go wrong at checkout?', 'Your cart is saved, {{firstName}}'],
          'Payment, delivery or sizing questions — reply and ask.',
          'Your cart is saved',
          ['You left {{cartItem}} in your cart. If checkout failed or delivery options were unclear, reply to this email and a human will help.'],
          'Return to checkout', 'https://example.invalid/checkout'),
        branch: { on: 'returned_to_checkout', ifTrue: 'cart-2-help', ifFalse: 'cart-2-reminder' },
      },
      {
        id: 'cart-2-help', delayHours: 12,
        ...email(
          ['Still deciding? Here are the details', 'Materials, delivery times and returns'],
          'Everything people usually ask before ordering.',
          'The details, plainly',
          ['Delivery takes 3–5 working days, returns are free within 60 days, and every piece includes spare parts. No surprises after you pay.'],
          'Complete your order', 'https://example.invalid/checkout'),
        next: 'cart-3',
      },
      {
        id: 'cart-2-reminder', delayHours: 24,
        ...email(
          ['{{cartItem}} is still in your cart', 'A gentle reminder, no pressure'],
          'We will release it back to stock soon.',
          'Still thinking it over?',
          ['Your cart is saved for now. Small batches mean popular pieces sell out, but we would rather you buy deliberately than hurriedly.'],
          'View your cart', 'https://example.invalid/cart'),
        next: 'cart-3',
      },
      {
        id: 'cart-3', delayHours: 48,
        ...email(
          ['Last note on your cart — 10% off', 'We will stop emailing about this cart after today'],
          'One incentive, then we let it go.',
          'A final nudge',
          ['Here is 10% off to complete your order: CART10. After this email we will stop reminding you about this cart.'],
          'Complete checkout', 'https://example.invalid/checkout'),
        next: null,
      },
    ],
  },
  {
    id: 'browse-abandonment',
    name: 'Browse abandonment',
    trigger: 'product_viewed',
    purpose: 'Help considered browsers decide; never chase casual views repeatedly.',
    exitOn: ['order_placed', 'checkout_started', 'unsubscribed', 'complained'],
    suppressRecentPurchasers: true,
    steps: [
      {
        id: 'browse-1', delayHours: 6,
        ...email(
          ['Thinking about {{productName}}?', 'The honest pros and cons'],
          'Who it suits, who it does not.',
          'A closer look at {{productName}}',
          ['You viewed {{productName}}. Here is who it suits, who should skip it, and how it compares with the alternative most people consider.'],
          'Compare options', 'https://example.invalid/compare'),
        branch: { on: 'clicked', ifTrue: 'browse-2-reviews', ifFalse: null },
      },
      {
        id: 'browse-2-reviews', delayHours: 48,
        ...email(
          ['What owners say after 6 months', 'Reviews that mention the flaws too'],
          'Long-term reviews, not launch-day hype.',
          'After six months of use',
          ['We asked owners what wore well and what annoyed them. The full, unedited summary is here — including the criticisms.'],
          'Read owner reviews', 'https://example.invalid/reviews'),
        next: null,
      },
    ],
  },
  {
    id: 'post-purchase',
    name: 'Post-purchase',
    trigger: 'order_placed',
    purpose: 'Reduce anxiety, drive correct use, earn the review and the second order.',
    exitOn: ['unsubscribed', 'complained'],
    suppressRecentPurchasers: false,
    frequencyCapExempt: true, // service-adjacent: care/review, still suppression-checked
    steps: [
      {
        id: 'post-1', delayHours: 24,
        ...email(
          ['Your order is on its way, {{firstName}}', 'What happens next with your delivery'],
          'Tracking, delivery window and what to check on arrival.',
          'On its way',
          ['Your order has left our workshop. When it arrives, check the spare-parts envelope first — it is easy to throw away with the packaging.'],
          'Track delivery', 'https://example.invalid/track'),
        next: 'post-2',
      },
      {
        id: 'post-2', delayHours: 24 * 7,
        ...email(
          ['How is it settling in?', 'Care tips for the first month'],
          'Two minutes now saves a repair later.',
          'Care in the first month',
          ['A week in is when small habits matter: how you clean it, where you store it, and the one mistake that shortens its life.'],
          'Read care tips', 'https://example.invalid/care'),
        branch: { on: 'clicked', ifTrue: 'post-3-review', ifFalse: 'post-3-help' },
      },
      {
        id: 'post-3-review', delayHours: 24 * 7,
        ...email(
          ['Would you review it honestly?', 'Flaws included — that helps most'],
          'Two minutes, no incentive, no script.',
          'Your honest review',
          ['You have used it for two weeks. Would you leave a review — including anything that disappointed you? That is what future buyers actually read.'],
          'Write a review', 'https://example.invalid/review'),
        next: 'post-4',
      },
      {
        id: 'post-3-help', delayHours: 24 * 7,
        ...email(
          ['Anything not right with your order?', 'Reply and we will fix it'],
          'Repairs, parts and returns without the runaround.',
          'We can help',
          ['If anything arrived damaged, confusing or simply not right for your home, reply here. Repairs and returns should be boringly easy.'],
          'Get help', 'https://example.invalid/help'),
        next: 'post-4',
      },
      {
        id: 'post-4', delayHours: 24 * 21,
        ...email(
          ['Pairs well with what you bought', 'The add-on owners actually re-order'],
          'One relevant suggestion, then we go quiet.',
          'Complete the set',
          ['Owners of your piece most often add this next — not because of a bundle discount, but because the two are designed to work together.'],
          'See the pairing', 'https://example.invalid/pairing'),
        next: null,
      },
    ],
  },
  {
    id: 'win-back',
    name: 'Win-back',
    trigger: 'inactive_90d',
    purpose: 'Re-earn attention from lapsed buyers with news, not guilt.',
    exitOn: ['order_placed', 'unsubscribed', 'complained'],
    suppressRecentPurchasers: true,
    steps: [
      {
        id: 'winback-1', delayHours: 0,
        ...email(
          ['We have changed a few things, {{firstName}}', 'New materials, same repair promise'],
          'What is different since your last order.',
          'Since you last ordered',
          ['We have improved two materials, cut delivery times, and kept the repair promise. Here is what changed and why.'],
          'See what is new', 'https://example.invalid/new'),
        branch: { on: 'opened', ifTrue: 'winback-2-offer', ifFalse: 'winback-2-preference' },
      },
      {
        id: 'winback-2-offer', delayHours: 24 * 5,
        ...email(
          ['15% off to come back', 'For returning customers only'],
          'A thank-you, not a countdown.',
          'Welcome back',
          ['As a returning customer, here is 15% off your next order: BACK15. Use it when something genuinely needs replacing.'],
          'Shop with BACK15', 'https://example.invalid/shop'),
        next: null,
      },
      {
        id: 'winback-2-preference', delayHours: 24 * 5,
        ...email(
          ['Fewer emails, or none?', 'Tell us what you actually want'],
          'Monthly digest, offers only, or unsubscribe.',
          'Your inbox, your rules',
          ['If our emails are too frequent or no longer relevant, change your preferences in one click. We would rather send less than be ignored.'],
          'Update preferences', 'https://example.invalid/preferences'),
        next: null,
      },
    ],
  },
  {
    id: 'sunset',
    name: 'Sunset / re-permission',
    trigger: 'unengaged_180d',
    purpose: 'Protect deliverability: re-permission the unengaged, then suppress them.',
    exitOn: ['opened', 'clicked', 'order_placed', 'unsubscribed', 'complained'],
    suppressRecentPurchasers: true,
    steps: [
      {
        id: 'sunset-1', delayHours: 0,
        ...email(
          ['Should we keep emailing you?', 'One click to stay, silence to leave'],
          'We will stop soon unless you say otherwise.',
          'Still want to hear from us?',
          ['You have not opened our emails in a while. That is fine — inboxes are busy. Click below to stay subscribed; do nothing and we will stop.'],
          'Keep me subscribed', 'https://example.invalid/stay'),
        next: 'sunset-2',
      },
      {
        id: 'sunset-2', delayHours: 24 * 14,
        ...email(
          ['Last email from Zuri (unless you say otherwise)', 'We are tidying our list'],
          'After this, we suppress your address.',
          'This is the last one',
          ['We are removing unengaged addresses to protect deliverability for everyone else. Click to stay; otherwise, thank you for your time and we will not email again.'],
          'Stay subscribed', 'https://example.invalid/stay'),
        next: null,
        onComplete: 'suppress_subscriber',
      },
    ],
  },
];

const DELIVERABILITY_CHECKLIST = [
  { area: 'Authentication', item: 'SPF record includes every sending service; one SPF record only', owner: 'DNS / IT' },
  { area: 'Authentication', item: 'DKIM signing on a branded subdomain (e.g. mail.example.com) with aligned From domain', owner: 'ESP + DNS' },
  { area: 'Authentication', item: 'DMARC published, reports monitored, policy tightened none → quarantine → reject', owner: 'DNS / IT' },
  { area: 'List hygiene', item: 'Double opt-in or confirmed opt-in for new subscribers', owner: 'Growth' },
  { area: 'List hygiene', item: 'Hard bounces and spam complaints suppressed immediately and permanently', owner: 'ESP automation' },
  { area: 'List hygiene', item: 'Sunset policy: re-permission at 180 days unengaged, then suppress (see sunset flow)', owner: 'Lifecycle' },
  { area: 'List hygiene', item: 'Never buy, rent or scrape lists; every address has a recorded consent source', owner: 'Growth' },
  { area: 'Sending practice', item: 'Frequency cap enforced across flows + campaigns (this lab: 3 per rolling 7 days)', owner: 'Lifecycle' },
  { area: 'Sending practice', item: 'One-click unsubscribe (RFC 8058) plus visible footer unsubscribe', owner: 'ESP' },
  { area: 'Sending practice', item: 'Plain-text part on every email; HTML under ~100KB; image-to-text balance sane', owner: 'Lifecycle' },
  { area: 'Monitoring', item: 'Watch bounce/complaint rates, inbox placement seeds, and postmaster tools weekly', owner: 'Lifecycle' },
  { area: 'Monitoring', item: 'Warm new domains/IPs gradually; never blast the full list on day one', owner: 'ESP + Lifecycle' },
];

function getFlow(flowId) {
  return FLOWS.find((f) => f.id === flowId) || null;
}

function getStep(flow, stepId) {
  return flow.steps.find((s) => s.id === stepId) || null;
}

function render(template, subscriber) {
  const values = {
    firstName: subscriber.firstName || 'there',
    cartItem: subscriber.cartItem || 'your item',
    productName: subscriber.productName || 'that piece',
    unsubscribeUrl: 'https://example.invalid/unsubscribe',
  };
  return String(template).replace(/\{\{(\w+)\}\}/g, (m, key) => values[key] ?? m);
}

module.exports = { FLOWS, DELIVERABILITY_CHECKLIST, getFlow, getStep, render };
