import test from "node:test";
import assert from "node:assert/strict";
import { Agent, begin, handoffAt } from "../src/agent";
import { clue, someoneOrdered } from "../src/clarify";
import { openSlots, options, tooLate } from "../src/fields";
import {
  alerts,
  armOf,
  contact,
  holdoutShare,
  parseQuiet,
  quietEnd,
  returnRate,
} from "../src/policy";
import { cookie, locked, operatorOf, operators, signIn } from "../src/access";
import { newer, send, unsent } from "../src/channel";
import { opening } from "../src/messages";
import { answerOrder, callOrder, summary, need } from "../src/metrics";
import { languages, type Intent, type Reason, type Shipment } from "../src/tms";

const at = (time: string, day = "2026-12-21") =>
  Date.parse(day + "T" + time + ":00+05:30");
const setup = (
  time: number,
  reason: Reason = "CUSTOMER_NOT_REACHABLE",
  extra = {},
) => {
  const c = begin(
    {
      awb: "TEST",
      ndr_id: "N",
      brand: "Plum",
      reason_code: reason,
      attempt_no: 1,
      customer: { preferred_language: "en" },
      attempted_at: new Date(time).toISOString(),
      address: { city: "Pune" },
      ...extra,
    },
    "chat",
    time,
  );
  const writes: Intent[] = [];
  const clock = { now: time };
  const agent = new Agent(
    c,
    {
      pin: async () => ({ valid: true, serviceable: true }),
      commit: async (_: string, a: Intent) => {
        writes.push(a);
        return {} as Shipment;
      },
    },
    () => {},
    () => clock.now,
  );
  return { c, agent, writes, clock };
};

test("Same-day slots close one by one", () => {
  const monday = "2026-12-21";
  assert.equal(openSlots(monday, at("10:59")).length, 3);
  assert.deepEqual(openSlots(monday, at("11:00")), ["afternoon", "evening"]);
  assert.deepEqual(openSlots(monday, at("17:59")), ["evening"]);
  assert.deepEqual(openSlots(monday, at("18:00")), []);
  assert.equal(openSlots("2026-12-22", at("23:59")).length, 3);
  assert.ok(options(at("17:59")).includes(monday));
  assert.ok(!options(at("18:00")).includes(monday));
  // Sunday is refused for being Sunday, not for being late.
  assert.ok(!tooLate("2026-12-27", "evening", at("23:00", "2026-12-27")));
});
for (const [time, text] of [
  ["23:00", "tonight"],
  ["19:30", "today morning"],
  ["19:30", "आज शाम"],
  ["15:00", "aaj subah"],
  ["12:00", "இன்று காலை"],
])
  test("A slot that is over today is never offered · " + text, async () => {
    const { agent, c, writes } = setup(at(time));
    await agent.turn(text);
    assert.equal(c.phase, "collecting");
    await agent.turn("yes");
    assert.equal(writes.length, 0);
  });
test("A yes that arrives after the slot closed books nothing", async () => {
  const { agent, c, writes, clock } = setup(at("17:50"));
  await agent.turn("today evening");
  assert.equal(c.phase, "confirm");
  clock.now = at("18:05");
  await agent.turn("yes");
  assert.equal(writes.length, 0);
  await agent.turn("tomorrow");
  await agent.turn("yes");
  assert.deepEqual(
    writes.map((w) => [w.body.date, w.body.slot]),
    [["2026-12-22", "evening"]],
  );
});

test("Only known remarks count, and only with the matching reason", () => {
  assert.equal(clue("ADDRESS_ISSUE", "Pincode mismatch"), "fixPin");
  assert.equal(
    clue("ADDRESS_ISSUE", "Address incomplete, house number missing"),
    "fixHouse",
  );
  assert.equal(
    clue("ADDRESS_ISSUE", "Could not locate, landmark needed"),
    "fixLandmark",
  );
  assert.equal(
    clue("CUSTOMER_REFUSED", "Customer says not ordered"),
    "household",
  );
  assert.equal(clue("CUSTOMER_REFUSED", "Refused at door"), undefined);
  assert.equal(clue("COD_NOT_READY", "Pincode mismatch"), undefined);
  assert.equal(clue("ADDRESS_ISSUE", { toString: () => "pincode" }), undefined);
});
test("The courier's own words never reach the customer or the case", () => {
  const { c } = setup(at("10:00"), "ADDRESS_ISSUE", {
    courier_remark: "Pincode mismatch, call Asha on 9000012345",
  });
  assert.equal(c.clue, "fixPin");
  assert.ok(!/Asha|90000/.test(JSON.stringify(c)));
});
test("Every remark has an opening in every language", () => {
  for (const lang of languages)
    for (const line of [
      "fixPin",
      "fixHouse",
      "fixLandmark",
      "household",
    ] as const)
      assert.ok(opening(lang, line, "Plum", false, false).length > 40);
});
for (const [text, answer] of [
  ["no", false],
  ["nobody here did", false],
  ["घर में किसी ने नहीं किया", false],
  ["my brother ordered it", true],
  ["bhai ne order kiya tha", true],
  ["மகன் ஆர்டர் செய்தான்", true],
  ["my brother did not order it", undefined],
  ["what is this", undefined],
] as const)
  test("Did someone at home order it · " + text, () =>
    assert.equal(someoneOrdered(text), answer),
  );
test("Not ordered: no leads to a return, and only after a yes", async () => {
  const extra = { courier_remark: "Customer says not ordered" };
  const { agent, writes } = setup(at("10:00"), "CUSTOMER_REFUSED", extra);
  await agent.turn("no");
  assert.equal(writes.length, 0);
  await agent.turn("yes");
  assert.deepEqual(
    writes.map((w) => w.kind),
    ["rto"],
  );
});
test("Not ordered: a yes keeps the parcel and still needs acceptance", async () => {
  const extra = { courier_remark: "Customer says not ordered" };
  const { agent, writes } = setup(at("10:00"), "CUSTOMER_REFUSED", extra);
  await agent.turn("yes");
  await agent.turn("tomorrow evening");
  await agent.turn("yes");
  assert.equal(writes.length, 0);
  await agent.turn("Accept delivery");
  assert.deepEqual(
    writes.map((w) => w.kind),
    ["reattempt"],
  );
});

test("Quiet hours run overnight in IST", () => {
  const q = parseQuiet("21-9");
  assert.equal(quietEnd(at("20:59"), q), at("20:59"));
  assert.equal(quietEnd(at("21:00"), q), at("09:00", "2026-12-22"));
  assert.equal(quietEnd(at("03:00"), q), at("09:00"));
  assert.equal(quietEnd(at("09:00"), q), at("09:00"));
  assert.equal(quietEnd(at("14:00"), parseQuiet("13-15")), at("15:00"));
  assert.equal(parseQuiet(""), null);
  // A typo must not mean messages at 3 am.
  for (const raw of ["9pm-9am", "21", "25-9", "9-9"])
    assert.ok(quietEnd(at("12:00"), parseQuiet(raw)) > at("12:00"), raw);
});
test("The 30 minutes start when messaging is allowed", () => {
  const q = parseQuiet("21-9");
  const night = { at: at("02:00"), start: at("09:20") };
  const slow = { at: at("02:00"), start: at("09:40") };
  assert.deepEqual(contact([night, slow], 1, at("00:00"), q), {
    onTime: 1,
    eligible: 3,
  });
  assert.equal(contact([night], 0, at("00:00"), null).onTime, 0);
});
test("A reminder held overnight leaves time to answer", () => {
  const { c, agent, clock } = setup(at("20:50"));
  const half = 1800000;
  clock.now = at("09:00", "2026-12-22");
  agent.tick(half, 2 * half);
  assert.equal(c.phase, "waiting");
  clock.now += 60000;
  agent.tick(half, 2 * half);
  assert.equal(c.phase, "waiting");
  assert.equal(handoffAt(c, half, 2 * half), at("09:30", "2026-12-22"));
  clock.now = at("09:30", "2026-12-22");
  agent.tick(half, 2 * half);
  assert.equal(c.phase, "human");
});

test("The comparison group is stable and close to its share", () => {
  assert.equal(holdoutShare("ten"), 0);
  assert.equal(holdoutShare("90"), 50);
  assert.equal(armOf("00000000", 0), "relay");
  let held = 0;
  for (let i = 0; i < 10000; i++)
    held += Number(
      armOf((i * 429496).toString(16).padStart(8, "0"), 10) === "control",
    );
  assert.ok(held > 900 && held < 1100, String(held));
});
test("Return rate ignores parcels without a final scan", () => {
  assert.equal(returnRate({ parcels: 90, delivered: 0, returned: 0 }), null);
  assert.equal(returnRate({ parcels: 90, delivered: 6, returned: 2 }), 25);
});
test("Alerts appear only for a problem", () => {
  const fine = { late: 0, tmsDownFor: 0, unsaved: 0, unsent: 0, setup: [] };
  assert.deepEqual(alerts(fine), []);
  assert.deepEqual(alerts({ ...fine, tmsDownFor: 60000 }), []);
  assert.deepEqual(
    alerts({ late: 2, tmsDownFor: 240000, unsaved: 1, unsent: 1, setup: ["x"] })
      .map((a) => a.kind)
      .sort(),
    ["late", "send", "setup", "tms", "write"],
  );
});

test("Desk sign-in accepts the right pair and nothing else", () => {
  const raw =
    "Fatima=correct horse battery; Arun = another long phrase;Ed=short";
  assert.deepEqual([...operators(raw).keys()], ["Fatima", "Arun"]);
  assert.equal(signIn(raw, "s", "Fatima", "another long phrase"), null);
  assert.equal(signIn(raw, "s", "Ed", "short"), null);
  assert.equal(signIn(raw, "s", "nobody", "no such operator"), null);
  assert.equal(signIn("", "s", "", "no such operator"), null);
  const ok = signIn(raw, "s", " fatima ", "correct horse battery", 1000)!;
  const jar = "a=b; " + cookie(ok.token, true).split(";")[0];
  assert.equal(operatorOf(jar, raw, "s", 2000), "Fatima");
  assert.equal(operatorOf(jar, raw, "other", 2000), "");
  assert.equal(operatorOf(jar, raw, "s", 1000 + 13 * 3600000), "");
  assert.equal(operatorOf(jar.slice(0, -2) + "xx", raw, "s", 2000), "");
  // Changing the passphrase or removing the person ends the session.
  assert.equal(operatorOf(jar, "Fatima=a brand new phrase", "s", 2000), "");
  assert.equal(operatorOf(jar, "Arun=another long phrase", "s", 2000), "");
  assert.match(cookie(ok.token, true), /HttpOnly; SameSite=Strict.*Secure/);
  // An unusable list locks everyone out. It must not open the desk.
  assert.ok(locked("Ed=short"));
});

test("Only new messages go to the channel, never old chats", async () => {
  const { c, agent } = setup(at("10:00"));
  assert.deepEqual(unsent(c), []);
  c.sent = 0;
  await agent.turn("STOP");
  assert.deepEqual(
    unsent(c).map((m) => [m.kind, m.template]),
    [
      ["opening", "opening.customer_not_reachable"],
      ["stop", undefined],
    ],
  );
  c.sent = c.messages.length;
  assert.deepEqual(unsent(c), []);
});
test("Channel answers decide between sent, retry and failed", async () => {
  const m = {
    id: "1",
    awb: "A",
    lang: "en",
    kind: "reply",
    text: "x",
  } as const;
  const reply = (status: number) => async () => new Response("", { status });
  assert.equal(await send("https://x", "t", m, reply(202)), "sent");
  assert.equal(await send("https://x", "t", m, reply(503)), "retry");
  assert.equal(await send("https://x", "t", m, reply(429)), "retry");
  assert.equal(await send("https://x", "t", m, reply(400)), "failed");
  assert.equal(await send("https://x", "t", m, reply(302)), "failed");
  const down = async () => {
    throw Error("offline");
  };
  assert.equal(await send("https://x", "t", m, down), "retry");
  assert.ok(newer("sent", "read"));
  assert.ok(!newer("read", "delivered"));
  assert.ok(!newer("read", "failed"));
  assert.ok(!newer("sent", "nonsense" as "sent"));
});

test("People expecting an answer come first, then calls by risk", () => {
  const row = (id: string, needs: string, since: number, extra = {}) => ({
    ...summary(setup(at("10:00")).c),
    id,
    needs: needs as "reply",
    since,
    ...extra,
  });
  const rows = [
    row("cheap", "silent", 1, { attempt: 1, value: 200 }),
    row("dear", "silent", 9, { attempt: 1, value: 1600 }),
    row("second", "silent", 9, { attempt: 2, value: 200 }),
    row("late", "reply", 5),
    row("early", "handoff", 2),
  ];
  assert.deepEqual(
    answerOrder(rows).map((r) => r.id),
    ["early", "late"],
  );
  assert.deepEqual(
    callOrder(rows).map((r) => r.id),
    ["second", "dear", "cheap"],
  );
});

test("Chats saved before the call list existed still reach the right group", () => {
  const old = { phase: "human", at: 1 } as const;
  assert.equal(
    need({ ...old, outcome: "no_reply", answered: false }),
    "silent",
  );
  assert.equal(
    need({ ...old, outcome: "no_reply", answered: true }),
    "handoff",
  );
  assert.equal(need({ ...old, outcome: "no_promise" }), "handoff");
  assert.equal(need({ ...old, outcome: "no_reply", needs: null }), null);
  assert.equal(need({ phase: "collecting", at: 1 }), null);
});
