import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { Agent, begin, type Chat } from "../src/agent";
import { brands } from "../src/agent";
import { brandColours } from "../web/brand";
import { attention, stage, summary } from "../src/metrics";
import {
  Limiter,
  Tms,
  type Intent,
  type Reason,
  type Shipment,
} from "../src/tms";
import { mockTms } from "../scripts/mock-tms";

// Monday 21 December 2026, 10:00 IST.
const monday = Date.parse("2026-12-21T10:00:00+05:30");
const setup = (reason: Reason = "CUSTOMER_NOT_REACHABLE") => {
  const c = begin(
    {
      awb: "TEST",
      ndr_id: "N",
      brand: "Plum",
      reason_code: reason,
      attempt_no: 2,
      customer: { preferred_language: null },
      attempted_at: new Date(monday).toISOString(),
      address: { city: "Pune" },
    },
    "chat",
    monday,
  );
  const writes: Intent[] = [];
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
    () => monday,
  );
  return { c, agent, writes };
};

for (const [text, date, slot] of [
  ["23 December evening", "2026-12-23", "evening"],
  ["Dec 23 morning", "2026-12-23", "morning"],
  ["23rd evening", "2026-12-23", "evening"],
  ["23 तारीख शाम", "2026-12-23", "evening"],
  ["23 दिसंबर सुबह", "2026-12-23", "morning"],
  ["tonight", "2026-12-21", "evening"],
  ["tomorrow night", "2026-12-22", "evening"],
  ["kal raat ko bhejna", "2026-12-22", "evening"],
])
  test("Named date or night · " + text, async () => {
    const { c, agent, writes } = setup();
    await agent.turn(text);
    assert.equal(c.phase, "confirm");
    assert.equal(c.action?.body.date, date);
    assert.equal(c.action?.body.slot, slot);
    assert.equal(writes.length, 0);
  });

for (const text of [
  "not before Wednesday",
  "after 24th",
  "I am out of town until Friday",
])
  test("An open-ended date is asked about, not booked · " + text, async () => {
    const { c, agent, writes } = setup("FUTURE_DELIVERY_REQUESTED");
    await agent.turn(text);
    assert.equal(c.phase, "collecting");
    await agent.turn("yes");
    assert.equal(writes.length, 0);
  });

for (const reason of ["CUSTOMER_NOT_REACHABLE", "CUSTOMER_REFUSED"] as const)
  for (const text of ["where is my order?", "when will it come"])
    test(
      "Asking for status changes nothing · " + reason + " · " + text,
      async () => {
        const { c, agent, writes } = setup(reason);
        await agent.turn(text);
        assert.equal(c.phase, "collecting");
        await agent.turn("yes");
        assert.equal(writes.length, 0);
      },
    );

for (const text of [
  "call me",
  "मुझे कॉल करो",
  "please connect me with someone",
  "I will complain to consumer court",
])
  test("A person is offered when asked for · " + text, async () => {
    const { c, agent } = setup();
    await agent.turn(text);
    assert.equal(c.phase, "human");
    assert.equal(attention(c).needs, "handoff");
  });

test("Do not call is not a request for a call", async () => {
  const { c, agent } = setup();
  await agent.turn("please dont call me again");
  assert.notEqual(attention(c).needs, "handoff");
});
test("Wallet names mean online payment", async () => {
  for (const text of ["can i pay by gpay", "phonepe se kar dunga"]) {
    const { c, agent } = setup("COD_NOT_READY");
    await agent.turn(text);
    assert.equal(c.action?.kind, "prepaid");
  }
});
test("A mistaken refusal keeps the parcel and asks for acceptance", async () => {
  const { agent, writes } = setup("CUSTOMER_REFUSED");
  await agent.turn("my wife refused by mistake, send again tomorrow morning");
  await agent.turn("yes");
  assert.ok(!writes.some((w) => w.kind === "rto"));
});
test("A thumbs up confirms the current proposal only", async () => {
  const { agent, writes } = setup();
  await agent.turn("👍");
  assert.equal(writes.length, 0);
  await agent.turn("tomorrow evening");
  await agent.turn("👍");
  assert.deepEqual(
    writes.map((w) => w.kind),
    ["reattempt"],
  );
});

test("Attention follows who has to act next", () => {
  const { c } = setup();
  const log = (what: string, at: number) => c.log.push({ at, what });
  const say = (role: Chat["messages"][number]["role"], at: number) =>
    c.messages.push({ role, text: "x", at });
  assert.equal(attention(c).needs, null);
  c.phase = "human";
  log("No reply · call this customer", monday + 1);
  assert.deepEqual(attention(c), { needs: "silent", since: monday + 1 });
  log("Desk took over · automation paused", monday + 2);
  assert.deepEqual(attention(c), { needs: "claimed", since: monday + 2 });
  say("desk", monday + 3);
  assert.equal(attention(c).needs, null);
  // The wait counts from the first unanswered message, not the latest.
  say("customer", monday + 4);
  say("customer", monday + 5);
  assert.deepEqual(attention(c), { needs: "reply", since: monday + 4 });
});
test("A write that ran out of retries needs a person", async () => {
  const { c, agent } = setup();
  await agent.turn("tomorrow evening");
  c.phase = "pending";
  c.attempts = 3;
  assert.equal(attention(c).needs, null);
  c.attempts = 4;
  assert.equal(summary(c).needs, "write");
});
test("Progress moves one stop at a time", async () => {
  const { c, agent } = setup();
  assert.equal(stage(summary(c)), 1);
  await agent.turn("tomorrow evening");
  assert.equal(stage(summary(c)), 2);
  await agent.turn("yes");
  assert.equal(stage(summary(c)), 4);
});

test("The mock TMS answers the real client", async (t) => {
  const server = mockTms({ backlog: 5, arrivals: 0 });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const budget = new Limiter({ times: [], until: 0 }, () => {});
  const tms = new Tms("http://127.0.0.1:" + port, "k", budget);
  const page = await tms.page(1);
  assert.equal(page.data.length, 5);
  const shipment = await tms.shipment(page.data[0].awb);
  assert.equal(shipment.status, "NDR");
});

test("Every pilot brand has a colour that white text reads on", () => {
  const light = (hex: string) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const brand of Object.keys(brands)) {
    assert.ok(brandColours[brand], brand);
    assert.ok(1.05 / (light(brandColours[brand]) + 0.05) >= 4.5, brand);
  }
});
