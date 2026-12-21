# Evaluation record · 21 December 2026

## Pilot replay

The supplied sample contains 300 conversations, 499 customer turns and 130 distinct turn sequences including silence. The simulator starts on Monday 21 December at 10:00 IST to avoid accidental Sunday conflicts in the baseline. The local classifier and actual agent process each turn. A simulated TMS captures writes. The scorer checks outcome, count, language, absence of premature writes, expected slot or address fields, PIN corrections, opt-out silence and reminder behavior. These results are in-sample.

| Language | Passed / total |
|---|---:|
| English | 94 / 94 |
| Hinglish | 88 / 88 |
| Hindi | 69 / 69 |
| Tamil | 49 / 49 |
| **All** | **300 / 300** |

| Result | Correct |
|---|---:|
| Reattempt | 97 |
| Address update | 55 |
| Prepaid link | 31 |
| RTO | 26 |
| No reply | 21 |
| Close politely | 20 |
| Redirect | 18 |
| No promise | 17 |
| Opt out | 15 |

## Fault and behavior tests

The automated suite covers Unicode phrases, consent, 429 cooldown, permanent validation failure, a successful write with a lost response, restart recovery, overlapping pagination, opt-out, negative replies, stale proposals, date expiry, IST midnight, Sunday exclusions, operator handoff and cost/metric denominators. Run `npm test` for the current count. Simulated loss is deliberately reproducible. Do not induce load failures on the hosted TMS.

## Real API results

The local Worker and the [public deployment](https://dellivery-ndr-rescue.solotunes2020.workers.dev/) both passed the six scenarios below. The smoke test sent JSON POSTs to `/api/eval/conversations` and `/api/eval/conversations/{id}/messages` without a browser login. It read each resulting shipment timeline independently from the dashboard sandbox. No credentials or raw profiles are included below.

| Flow | Verified effect after the initial failure |
|---|---|
| Hinglish booking, duplicate confirmation | One REATTEMPT_SCHEDULED, matching date |
| Tamil correction after malformed and unsupported PIN | One ADDRESS_UPDATED, final PIN and landmark matched |
| Hindi payment switch | One PAYMENT_LINK_SENT |
| English confirmed refusal | One RTO_CONFIRMED |
| STOP and another turn | One CUSTOMER_OPTED_OUT, suppression flag true and no subsequent reply |
| Request for a discount | Zero mutations |

The browser test verified taking ownership, sending a desk reply, releasing the conversation and checking all four performance targets. The sandbox can keep an NDR open after address, payment or opt-out changes. A shipment update is not proof of delivery. No four-week business improvement or hidden-test score is claimed.

### Public release checks

Tested on 21 December 2026 with application commit `b7e06d8` and Cloudflare Worker version `c9acd2bd-30c8-4d0a-b9e6-0ec8f4959ff9`. All 59 automated tests passed before deployment.

- Anonymous HTTPS returned 200 for the root page, JavaScript, CSS, icon, health, inbox and NDR feed. Invalid start requests returned 400 and an unknown conversation returned 404.
- Two browser windows showed the same Hindi conversation. An operator took over, replied and released the chat. The customer confirmed the next morning. An independent shipment read verified the date, slot and a single reattempt event.
- A separate test repeated the start request, obtained the same conversation ID, then sent two simultaneous confirmations. One reply contained a receipt, the other was empty, and exactly one reattempt appeared on the TMS timeline.
- The evaluator used a different tenant from the demo. Its test AWB stayed outside the public inbox. Starting that AWB with the demo credential and opening the evaluation ID through the public case endpoint both returned 404.
