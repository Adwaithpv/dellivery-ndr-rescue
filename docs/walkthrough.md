# A 20-minute walkthrough rehearsal

Use your own words and trace the actual files. Explain what Codex generated and which decisions you have personally reviewed. Do not claim ownership of work you cannot explain.

| Minutes | Demonstration or question |
|---|---|
| 0–2 | Describe the 40-person desk, the contact delay, the cost of a return and why the first 30 minutes matter. Distinguish the 18% first failure rate from the 31% RTO baseline. |
| 2–5 | Open an unreachable case, choose Play the customer, ask for a permitted day in Hinglish, change the slot and confirm once. Find the new event in the timeline. |
| 5–7 | Create a Tamil address issue. Try 40002, 999999 and 400021 in sequence. Show the retained landmark and PIN check. Avoid using any real address. |
| 7–10 | In worker.ts trace the supplied key into the isolated desk. In agent.ts find the durable checkpoint. In tms.ts point to matches, the retry path, and the shared limiter. Run the dropped-response test. |
| 10–12 | Take over and send an operator message. In Customer view type STOP. Show blocked sends and explain why the same phone number is unsafe as an identity in the synthetic sandbox. |
| 12–15 | Explain trigram similarity, precedence of safety rules, language detection, Sunday handling and why a model cannot book a shipment. Explain why the 300 cases do not prove generalization. |
| 15–17 | Discuss the implementation bug where Workers rejected the redirect mode. Fix was manual redirect handling with refusal of redirects. Mention where AI helped. |
| 17–20 | Show Performance, report unknown final deliveries honestly, and answer the incident and rollout questions below. |

### Ritu asks why a courier received the wrong booking

Pause further automated writes on the affected shipment. Compare the last confirmed proposal, actual IST date, key and TMS timeline. Coordinate correction with dispatch before making any new booking. The sandbox has no cancellation operation. Check nearby cases for the same defect. Reproduce it with a regression test, communicate impact and remediation, and resume only after verifying one correct courier instruction.

### What would change in week one?

Reconcile SLA misses, contact rate, complaints, opt-out compliance, duplicates, pending writes, takeovers and cost per rescue daily. Segment by brand, language, reason and attempt number. Obtain final delivery scans and compare mature cohorts to the same baseline. Avoid extrapolating from the seeded backlog. Pause on a duplicate write, privacy incident or suppression failure.

### Readiness questions

- Can you predict what happens when a 500 arrives after a successful reschedule?
- Why is PREPAID_PENDING different from a successful payment?
- Why can the same NDR still appear open after an address update?
- Which two non-English phrases would you use to demonstrate a change of mind?
- What is the difference between the monthly infrastructure estimate, return freight and avoided spend?
- What would you add before accepting real customer data?
