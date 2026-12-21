import test from "node:test";
import assert from "node:assert/strict";
import { Agent, begin } from "../src/agent";
import type { Intent, Shipment } from "../src/tms";
import { challenges } from "../scripts/challenges";
const now = Date.parse("2026-12-21T15:00:00+05:30");
for (const s of challenges)
  test("Detour · " + s.name, async () => {
    const c = begin(
      {
        awb: "synthetic",
        ndr_id: "sample",
        reason_code: s.reason,
        brand: "Wakefit",
        attempt_no: 1,
        attempted_at: new Date(now).toISOString(),
        customer: { preferred_language: "en" },
        address: { city: "Mumbai" },
      },
      "qa",
      now,
    );
    const calls: Intent[] = [];
    const agent = new Agent(
      c,
      {
        commit: async (_, a) => {
          calls.push(a);
          return {} as Shipment;
        },
        pin: async (code) => ({
          valid: code.length === 6,
          serviceable: code !== "999999",
        }),
      },
      () => {},
      () => now,
    );
    for (const [i, text] of s.turns.entries()) {
      const result = await agent.turn(text);
      const expected = s.expected.filter(([at]) => at <= i + 1);
      assert.deepEqual(
        calls.map((a) => a.kind),
        expected.map((e) => e[1]),
        "action sequence on turn " + (i + 1),
      );
      if (s.clear?.includes(i + 1))
        assert.equal(
          c.action?.kind,
          undefined,
          "stale proposal on turn " + (i + 1),
        );
      for (const [n, [, kind, field]] of expected.entries()) {
        const body = calls[n].body;
        if (kind === "reattempt") {
          assert.equal(body.date, "2026-12-22");
          assert.equal(body.slot, field);
        }
        if (kind === "address_update") {
          assert.equal(body.pincode, field);
          assert.equal(body.line1, "Flat 14, Lake Road");
          assert.equal(body.landmark, "Metro");
        }
      }
      if (expected.some((e) => e[1] === "opt_out" && e[0] < i + 1))
        assert.equal(result, "");
    }
    if (s.handoff) assert.equal(c.phase, "human");
    if (!s.expected.length)
      assert(!["closed", "done", "stopped"].includes(c.phase));
  });
