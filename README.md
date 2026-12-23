# Email Lifecycle Campaign Lab

**Lab project** by **Ayomide Titus Alonge**, Ibadan, Nigeria. Digital marketing track.

Six email lifecycle flows for **Zuri Home Living**, a fictional e-commerce brand, built as
**executable state machines** — not screenshots of a flow builder. Triggers, delays, behaviour
branches, suppression rules, a global frequency cap and a sunset policy all run in code, with
full copy (plain-text + HTML) for every email and a seeded synthetic simulation.

> **Honesty label:** the brand, subscribers, events and metrics are synthetic. The simulation
> rates are illustrative inputs chosen to exercise the funnel maths. Nothing here is a real
> campaign result, and no real email is ever sent.

## Strategy

Lifecycle email earns its keep by being *timely and restrained*. The design rules across all
six flows:

1. **Help before incentive.** Cart recovery asks "did checkout break?" before it offers 10%.
   Discounts arrive last, so subscribers are not trained to abandon carts for codes.
2. **Branch on behaviour, not demographics.** Clickers get depth (guides, reviews); non-clickers
   get story or silence. Browse abandonment stops after one email if there is no click.
3. **Suppression is checked at send time**, because people buy, complain and unsubscribe
   *between* steps. Enrolment-time checks alone would email recent buyers "you left this behind".
4. **A global frequency cap** (3 emails per rolling 7 days across all flows) defers rather than
   drops, so flows queue politely instead of colliding. Post-purchase care/review mail is the
   one narrow exemption — it is service-adjacent — but it is still suppression-checked.
5. **Sunset with teeth.** 180 days unengaged triggers re-permission; silence after the second
   email suppresses the address. Protecting sender reputation protects every other flow.

## Flow map

| Flow | Trigger | Steps | Branch | Exits on |
|---|---|---|---|---|
| Welcome series | `subscribed` | 0h → +48/72h → +96h | clicked → guide, else story | purchase, unsubscribe, complaint |
| Abandoned cart | `checkout_started` | +1h → +12/24h → +48h | returned to checkout → details, else reminder | purchase, unsubscribe, complaint |
| Browse abandonment | `product_viewed` | +6h → +48h | clicked → owner reviews, else end | purchase, checkout start, unsubscribe |
| Post-purchase | `order_placed` | +1d → +7d → +7d → +21d | clicked care tips → review ask, else help offer | unsubscribe, complaint |
| Win-back | 90d since order + 30d unengaged | 0h → +5d | opened → 15% offer, else preference centre | purchase, unsubscribe |
| Sunset | 180d unengaged | 0h → +14d | — | any engagement saves the subscriber; completion suppresses |

**Suppression rules (send-time):** unsubscribed, spam complaint, hard bounce and sunset-suppressed
addresses are never emailed. Recent purchasers (14 days) are paused from cart, browse, win-back
and sunset flows. The frequency cap defers the 4th email in 7 days by a day.

## Copy rationale

- **Subject variants** (2–3 per email) test curiosity vs clarity vs personalisation; the engine
  assigns a variant deterministically per subscriber so a real deployment could measure cleanly.
- **One job per email, one CTA.** No email asks for a review *and* a purchase.
- **No countdown theatre.** Codes are stated plainly with honest expiry behaviour, matching the
  brand's "repair, don't replace" positioning.
- **Plain-text part on every email**, visible unsubscribe, preheader written deliberately —
  deliverability and accessibility, not decoration.

## Deliverability checklist

Built into the dashboard (`/api/flows`): SPF (one record, all senders), DKIM on an aligned
branded subdomain, DMARC with report monitoring and a tightening policy, double opt-in,
immediate hard-bounce/complaint suppression, sunset hygiene, no purchased lists, one-click
unsubscribe (RFC 8058), HTML weight, seed/postmaster monitoring, and gradual warm-up.

## Synthetic simulation

`GET /api/simulate?count=600&seed=42` enrols invented subscribers across all six flows,
including a deliberately dirty slice (~11%: unsubscribed, complained, bounced, recent purchasers)
to prove suppression fires. Output per flow: enrolled, sent, opened, clicked, converted,
suppressed, deferred, plus open/click/click-to-open/conversion rates. Deterministic for a
given seed, so results are reproducible in an interview. **These numbers demonstrate the
engine and the maths; they are not performance claims.**

## How to run

```bash
npm test     # 27 checks: transitions, branches, suppression, cap, sunset, metrics
npm start    # dashboard at http://127.0.0.1:4182
```

Zero dependencies; Node.js built-ins and vanilla HTML/CSS/JS only. The dashboard shows the
flow map, per-email subject variants with text/HTML preview, the simulation table and the
deliverability checklist.

## Architecture

- `src/flows.js` — flows as data: trigger, steps, delays, branches, exit conditions, copy,
  deliverability checklist. Adding a flow is adding data, not code.
- `src/engine.js` — enrolment state machine (`enrol`, `attemptSend`, `applyEvent`),
  send-time suppression, frequency cap, sunset/win-back trigger detection, seeded simulation.
- `src/server.js` + `public/` — dashboard and JSON API (`/api/flows`, `/api/preview`, `/api/simulate`).
- `test/run-tests.js` — 27 checks, all actually run.

## Limitations

- No real ESP integration, sending, bounce webhooks or open/click tracking; engagement in the
  simulation is sampled from stated illustrative rates.
- Behaviour branches read a subscriber flag; production needs event ingestion with identity
  resolution (cookie ↔ email ↔ order) and race handling.
- Frequency cap counts this engine's sends only; campaigns sent elsewhere must share the ledger.
- Copy is written for one fictional brand voice; real deployment needs legal review
  (consent basis, transactional vs marketing classification per market).

## Production next steps

1. Rebuild the six flows in **Klaviyo** (e-commerce events, predictive segments) or **Brevo**
   (automation + transactional on one platform), mapping each state/branch 1:1 from `flows.js`.
2. Wire real events: `subscribed`, `checkout_started`, `product_viewed`, `order_placed`,
   bounce/complaint webhooks into suppression.
3. Authenticate the sending subdomain (SPF/DKIM/DMARC), warm up gradually, seed-test inbox placement.
4. A/B subject variants with a significance rule; hold out a no-flow control to measure
   incremental revenue rather than last-click attribution.
5. Report weekly: flow revenue share, unsubscribe/complaint rate per flow, cap deferrals,
   sunset suppressions — and act on the worst flow first.

## Interview talking points

- Why suppression must be evaluated at send time, with the recent-purchaser cart example.
- Why the cap defers instead of dropping, and why post-purchase is exempt but not unchecked.
- Sunset economics: a smaller engaged list beats a large silent one for inbox placement.
- Incentive-last sequencing and how it avoids training cart abandonment.
- How I would prove incrementality with a holdout instead of trusting platform attribution.
