// Manual smoke test. Only point this script at a deployment you control.
// NDRs are synthetic. Test a different credential from a production demo whenever possible.
import assert from "node:assert/strict";
import {
  Tms,
  Limiter,
  events,
  type Action,
  type Reason,
  type Language,
} from "../src/tms";
import { options } from "../src/fields";
const base = process.argv[2] || "http://127.0.0.1:8787";
const key = process.env.TEST_TMS_KEY;
if (!key) throw new Error("Supply TEST_TMS_KEY for a disposable sandbox");
const api = new Tms(
  "https://d2fx6o52qv8n2b.cloudfront.net",
  key,
  new Limiter({ times: [], until: 0 }, () => {}),
);
async function post(path: string, body: object) {
  const res = await fetch(base + "/api/eval/conversations" + path, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data: any = await res.json();
  assert.equal(res.status, 200, String(data.error || res.status));
  assert(Array.isArray(data.messages));
  return data;
}
const date = options(Date.now()).at(-1)!;
const scenarios: [Reason, Language, string[], Action | null][] = [
  [
    "CUSTOMER_NOT_REACHABLE",
    "hinglish",
    ["Delivery " + date + " subah", "Haan sahi hai"],
    "reattempt",
  ],
  [
    "ADDRESS_ISSUE",
    "ta",
    [
      "முகவரி தவறு. Flat 9, Orbit Lane, Metro அருகில், பின்கோடு 40002",
      "999999",
      "400021",
      "ஆம், சரி",
    ],
    "address_update",
  ],
  ["COD_NOT_READY", "hi", ["ऑनलाइन भुगतान करना है", "हाँ, सही है"], "prepaid"],
  ["CUSTOMER_REFUSED", "en", ["Please return this parcel", "Yes"], "rto"],
  [
    "CUSTOMER_NOT_REACHABLE",
    "en",
    ["STOP", "Please deliver tomorrow"],
    "opt_out",
  ],
  ["FUTURE_DELIVERY_REQUESTED", "en", ["Give me a discount"], null],
];
for (const [reason, lang, texts, expected] of scenarios) {
  const { awb } = await api.create(reason, lang);
  const { conversation_id: id, messages } = await post("", {
    awb,
    tms_api_key: key,
  });
  assert(id && messages[0]?.text);
  const turn = (text: string) => post("/" + id + "/messages", { text });
  for (const [i, text] of texts.entries()) {
    const r = await turn(text);
    if (expected === "opt_out" && i === 1) assert.equal(r.messages.length, 0);
    else assert(r.messages[0]?.text);
  }
  if (expected === "reattempt") await turn("Yes");
  const sh = await api.shipment(awb);
  const changes = sh.timeline!.filter((e) => e.event !== "DELIVERY_FAILED");
  assert.equal(changes.length, expected ? 1 : 0);
  if (expected) assert.equal(changes[0].event, events[expected]);
  if (expected === "reattempt") assert.equal(sh.next_attempt?.date, date);
  if (expected === "address_update") {
    assert.equal(sh.address.pincode, "400021");
    assert.equal(sh.address.landmark, "Metro");
  }
  if (expected === "opt_out") assert(sh.opted_out);
  console.log(
    "PASS",
    lang,
    expected ?? "decline concession",
    changes.length,
    "TMS events",
  );
  if (process.argv.includes("--one")) break;
  await new Promise((resolve) => setTimeout(resolve, 19500));
}
