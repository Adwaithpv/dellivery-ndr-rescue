import { readFileSync } from "node:fs";
import { Agent, begin } from "../src/agent";
import type { Intent, Language } from "../src/tms";
import { iso } from "../src/fields";
const path = process.argv[2] || "private/sample_conversations.jsonl";
const rows = readFileSync(path, "utf8")
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
const totals: Record<string, number[]> = {},
  bad: string[] = [];
const now = Date.parse("2026-12-21T10:00:00+05:30");
for (const row of rows) {
  const {
    conversation_id: id,
    language: lang,
    reason_code,
    city,
    brand,
    customer_turns,
  } = row;
  const c = begin(
    {
      reason_code,
      attempt_no: 1,
      attempted_at: iso(now),
      address: { city },
      awb: id,
      ndr_id: id,
      brand,
      customer: { preferred_language: lang },
    },
    id,
    now,
  );
  const actions: Intent[] = [],
    pins: string[] = [];
  let time = now;
  const agent = new Agent(
    c,
    {
      pin: async (code) => {
        pins.push(code);
        return { valid: /^\d{6}$/.test(code), serviceable: true };
      },
      commit: async (_, a) => {
        actions.push(a);
        return {} as any;
      },
    },
    () => {},
    () => time,
  );
  let early = false;
  for (const [i, turn] of customer_turns.entries()) {
    await agent.turn(turn);
    if (i < customer_turns.length - 1 && actions.length) early = true;
  }
  if (!customer_turns.length)
    for (let i = 0; i < 4; i++) {
      time += 1800000;
      agent.tick(1800000, 3600000);
    }
  const g = row.gold,
    a = actions[0],
    b = a?.body;
  const expectWrite = [
    "reattempt",
    "address_update",
    "prepaid",
    "rto",
    "opt_out",
  ].includes(g.action);
  const errs: string[] = [];
  if (c.outcome !== g.action) errs.push("outcome=" + c.outcome);
  if (
    early ||
    actions.length !== Number(expectWrite) ||
    (expectWrite && a?.kind !== g.action)
  )
    errs.push("writes");
  if (
    g.action === "reattempt" &&
    (b?.date !== iso(now + 86400000 * g.day_offset) || b?.slot !== g.slot)
  )
    errs.push("date/slot");
  if (
    g.action === "address_update" &&
    (b?.line1 !== g.line1 ||
      b?.landmark !== g.landmark ||
      b?.pincode !== g.pincode ||
      b?.city !== city ||
      !pins.includes(g.pincode) ||
      pins.includes(g.must_reject_pincode) ||
      (g.must_reject_pincode &&
        !c.log.some((l) => l.what.includes("format rejected"))))
  )
    errs.push("fields");
  if (g.action === "prepaid" && b?.mode !== "prepaid") errs.push("mode");
  if (
    g.action === "no_reply" &&
    (c.messages.length !== 2 || c.phase !== "human")
  )
    errs.push("reminder");
  if (
    g.action === "opt_out" &&
    ((await agent.turn("hello")) !== "" || c.messages.length !== 3)
  )
    errs.push("suppression");
  if (c.lang !== lang) errs.push("language=" + c.lang);
  if (errs.length) bad.push(id + " · " + errs.join(", "));
  for (const k of ["Overall", lang as Language, g.action]) {
    const count = (totals[k] ??= [0, 0]);
    count[1]++;
    if (!errs.length) count[0]++;
  }
}
console.log("Local model · simulated TMS · Monday IST");
for (const [k, v] of Object.entries(totals)) console.log(k, v.join("/"));
if (bad.length) {
  console.log(bad.slice(0, 30).join("\n"));
  process.exitCode = 1;
}
