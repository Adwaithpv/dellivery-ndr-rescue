# Dellivery NDR rescue · pilot discovery

### 1 · Current workflow and four-week outcome

Ritu owns last-mile operations. Fatima’s 40-person desk calls from a spreadsheet in Gurugram, often after a return is initiated. It reaches roughly 35% of customers. Around 18% of COD shipments fail on the first attempt. A return costs a brand ₹150–200. Karan’s TMS tells the courier where and when to go. A duplicate reattempt can penalize the courier. A customer needs an understandable choice, an accurate recap and the right to stop.

| Goal | Measurement |
|---|---|
| Contact within 30 minutes | First outbound chat minus failed attempt for each eligible new NDR. Target 100%. Track historical backlog separately. A sent message does not prove a customer read it. |
| RTO from 31% to below 24% | Final returns / mature eligible pilot shipments using the same brand cohort and denominator as the baseline. Agree the cohort with Ritu. |
| Reattempt success above 70% | Delivered follow-up attempts / completed reattempts. Verify downstream courier scans. |
| Median resolution under 2 hours | Attempt to verified operational outcome. Include confirmed returns. Report outstanding and payment-pending counts to expose censoring. |

The pilot pack has 2,000 unique COD shipments. 1,027 involve contact or timing, 462 addresses, 266 refusals and 245 cash unavailable. 613 have no preferred language. Support English, Hinglish, Hindi and Tamil, adapting after the opening. For the first week review overdue contact, incorrect slots, engagement, write failures, handoffs and spend by brand, language and reason daily. Compare final outcomes against matched pre-pilot cohorts after they mature.

### 2 · Intervention and limits

Poll every open page because webhooks can disappear. Start a private web chat per failure. Ask about the specific issue, validate a proposed change, confirm it, update the TMS and show evidence to the desk. Send one reminder after 30 minutes of initial silence and assign to the desk at 60 minutes. These timings are pilot assumptions. Respect refusal and STOP. Let operators take over and return a case to automation.

Count a verified scheduled retry or corrected address once as a **rescue proxy**. A link sent still awaits payment. No delivery or RTO improvement can be inferred from the proxy. Review total operating cost / unique proxy rescues with finance when it exceeds ₹10 or when no rescue is recorded.

**Scope.** The web chat, TMS sandbox, serviceability, operator console, cost model and replay cover this pilot. A real messaging provider, telephony consent, final courier scan feed and payments settlement are outside it. Confirm when to close address-only NDRs and how the brand wants partial payment states handled.

**Risks.** A lost HTTP response can conceal a successful booking. Persist one intent and key before sending, reconcile uncertain outcomes and never retry under a new key. Pause automation for duplicate bookings, suppressed-contact violations or PII leakage. Limit TMS requests per credential. Keep contact details and address processing local. Treat the public sandbox as synthetic only. Real deployment requires authenticated operators, verified customer identities, retention review and explicit operating thresholds.
