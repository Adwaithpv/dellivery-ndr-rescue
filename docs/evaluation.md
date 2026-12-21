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

The local Cloudflare Worker was exercised over HTTP through both exact evaluator endpoints. The test used the dashboard sandbox and read the resulting shipment timelines independently. No credentials, identifiers or raw profiles are included below.

| Flow | Verified effect after the initial failure |
|---|---|
| Hinglish booking, duplicate confirmation | One REATTEMPT_SCHEDULED, matching date |
| Tamil correction after malformed and unsupported PIN | One ADDRESS_UPDATED, final PIN and landmark matched |
| Hindi payment switch | One PAYMENT_LINK_SENT |
| English confirmed refusal | One RTO_CONFIRMED |
| STOP and another turn | One CUSTOMER_OPTED_OUT, suppression flag true and no subsequent reply |
| Request for a discount | Zero mutations |

The browser test verified taking ownership, sending a desk reply, releasing the conversation and checking all four performance targets. The sandbox can keep an NDR open after address, payment or opt-out changes. A shipment update is not proof of delivery. No four-week business improvement or hidden-test score is claimed.
