// Run only against your trusted Relay instance with a separate synthetic TMS tenant.
import assert from "node:assert/strict";
import { challenges } from "./challenges";
import { Tms, Limiter, events, languages } from "../src/tms";
import { say } from "../src/messages";
import { iso, options } from "../src/fields";
const base = process.argv[2];
const key = process.env.TEST_TMS_KEY;
assert(
  key && base && /^https:\/\//.test(base),
  "Supply a trusted HTTPS deployment and TEST_TMS_KEY",
);
const api = new Tms(
  "https://d2fx6o52qv8n2b.cloudfront.net",
  key,
  new Limiter({ times: [], until: 0 }, () => {}),
);
async function send(path: string, data: object) {
  const r = await fetch(base + "/api/eval/conversations" + path, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(35000),
  });
  assert.equal(r.status, 200);
  const result: any = await r.json();
  assert(Array.isArray(result.messages));
  return result;
}
const tomorrow = iso(Date.now() + 19800000 + 86400000);
assert(
  options(Date.now()).includes(tomorrow),
  "These tomorrow fixtures require a non-Sunday delivery date",
);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const range = process.argv.slice(3).map(Number);
let passed = 0,
  failed = 0;
let reservations: number[] = [];
for (const [index, s] of challenges.entries()) {
  if (range.length && !range.includes(index + 1)) continue;
  // Provision the expected calls across BOTH the worker and independent timeline reader.
  const cost =
    4 +
    s.expected.reduce((v, [, kind]) => v + (kind === "opt_out" ? 1 : 2), 0) +
    (s.reason === "ADDRESS_ISSUE" ? 2 : 0);
  reservations = reservations.filter((t) => t > Date.now() - 62000);
  if (reservations.length + cost > 25) {
    await sleep(
      Math.max(
        0,
        reservations[reservations.length + cost - 26] + 62000 - Date.now(),
      ),
    );
    reservations = reservations.filter((t) => t > Date.now() - 62000);
  }
  try {
    const n = await api.create(s.reason, "en");
    const initial = await send("", { awb: n.awb, tms_api_key: key });
    assert(initial.conversation_id && initial.messages[0]?.text);
    let handed = false;
    for (const [i, text] of s.turns.entries()) {
      const { messages } = await send(
        "/" + initial.conversation_id + "/messages",
        { text },
      );
      const reply: string = messages[0]?.text ?? "";
      const suppressed: boolean =
        handed || s.expected.some(([at, k]) => k === "opt_out" && at < i + 1);
      assert.equal(
        !!reply,
        !suppressed,
        "unexpected reply count at turn " + (i + 1),
      );
      if (s.clear?.includes(i + 1))
        assert(
          !languages.some(
            (l) =>
              reply.includes(say(l, "confirm")) ||
              reply.includes(say(l, "bookPrompt")),
          ),
          "unexpected proposal",
        );
      if (languages.some((l) => reply === say(l, "human"))) handed = true;
      const expected = s.expected.find(([at]) => at === i + 1);
      if (expected) {
        const receipt = (
          {
            reattempt: "booked",
            address_update: "updated",
            prepaid: "paid",
            rto: "returned",
            opt_out: "stop",
          } as const
        )[expected[1]];
        assert(
          languages.some((l) => reply.includes(say(l, receipt))),
          "missing " + receipt + " receipt",
        );
      }
    }
    assert.equal(handed, !!s.handoff, "handoff");
    const sh = await api.shipment(n.awb);
    assert.deepEqual(
      sh.timeline?.map((x) => x.event),
      ["DELIVERY_FAILED", ...s.expected.map((e) => events[e[1]])],
    );
    for (const [, kind, field] of s.expected) {
      if (kind === "reattempt")
        assert.deepEqual(sh.next_attempt, { date: tomorrow, slot: field });
      if (kind === "address_update") {
        assert.equal(sh.address.pincode, field);
        assert.equal(sh.address.line1, "Flat 14, Lake Road");
        assert.equal(sh.address.landmark, "Metro");
      }
      if (kind === "opt_out") assert(sh.opted_out);
      if (kind === "prepaid")
        assert(["PREPAID_PENDING", "PREPAID"].includes(sh.payment_mode));
    }
    passed++;
    console.log("PASS", index + 1, s.name);
  } catch (err) {
    failed++;
    console.log(
      "FAIL",
      index + 1,
      s.name,
      err instanceof Error ? err.message.slice(0, 140) : "request error",
    );
  }
  reservations.push(...Array(cost).fill(Date.now()));
}
console.log({ passed, failed });
if (failed) process.exitCode = 1;
