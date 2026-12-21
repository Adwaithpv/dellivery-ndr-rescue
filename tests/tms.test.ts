import { test } from "node:test";
import assert from "node:assert/strict";
import { Limiter, Tms, TmsError, type Intent } from "../src/tms";
import { begin, Agent, type Chat } from "../src/agent";
const noWait = async () => {};
function fake(handler: (path: string, init: any) => Promise<Response>) {
  const budget = new Limiter({ times: [], until: 0 }, () => {});
  return new Tms(
    "https://tms.invalid",
    "fake",
    budget,
    handler as typeof fetch,
    noWait,
  );
}
const op: Intent = {
  kind: "reattempt",
  key: "unique",
  body: { date: "2026-12-22", slot: "morning", note: "confirmed" },
};
const result = {
  next_attempt: { date: "2026-12-22", slot: "morning" },
  status: "REATTEMPT_SCHEDULED",
};
test("Write commits but reply disappears. Read-back avoids a second POST.", async () => {
  const methods: string[] = [];
  const api = fake(async (path, init) => {
    methods.push(init.method);
    if (init.method === "POST") throw Error("timeout after commit");
    return Response.json(methods.length === 1 ? { status: "NDR" } : result);
  });
  await api.commit("case", op, () => {});
  assert.deepEqual(methods, ["GET", "POST", "GET"]);
});
test("Two failures before success use the same body and key", async () => {
  const seen: string[] = [];
  const api = fake(async (_, i) => {
    if (i.method === "GET") return Response.json({ status: "NDR" });
    seen.push(i.headers["Idempotency-Key"] + i.body);
    return seen.length < 3
      ? Response.json({ error: { code: "INTERNAL" } }, { status: 500 })
      : Response.json(result);
  });
  await api.commit("case", op, () => {});
  assert.equal(seen.length, 3);
  assert.equal(new Set(seen).size, 1);
});
test("Restart reconciles a saved checkpoint against the TMS", async () => {
  let saved: Chat | undefined;
  const c = begin(
    {
      awb: "case",
      ndr_id: "n",
      reason_code: "FUTURE_DELIVERY_REQUESTED",
      customer: { preferred_language: "en" },
      address: { city: "Pune" },
      attempt_no: 1,
      attempted_at: "2026-12-21",
      brand: "Plum",
    },
    "chat",
  );
  const agent = new Agent(
    c,
    fake(async () => {
      throw Error("unavailable");
    }),
    (x) => (saved = structuredClone(x)),
    () => Date.parse("2026-12-21T10:00:00+05:30"),
  );
  await agent.turn("tomorrow morning");
  await agent.turn("yes");
  assert.equal(c.phase, "pending");
  assert(saved);
  const next = new Agent(
    saved,
    fake(async (_, i) => {
      assert.equal(i.method, "GET");
      return Response.json(result);
    }),
    () => {},
  );
  await next.apply(true);
  assert.equal(next.c.phase, "done");
  assert.equal(
    next.c.log.filter((l) => l.what === "REATTEMPT_SCHEDULED").length,
    1,
  );
});
test("Per-key 28/minute budget and 429 pause survive fresh clients", async () => {
  let t = 1000;
  const state = { times: [] as number[], until: 0 },
    advance = async (ms: number) => {
      t += ms;
    };
  const b = new Limiter(
    state,
    () => {},
    () => t,
    advance,
  );
  for (let i = 0; i < 28; i++) await b.take();
  await assert.rejects(b.take(), /RATE_LIMIT/);
  t += 60001;
  let tries = 0;
  const client = new Tms(
    "https://tms.invalid",
    "key",
    b,
    (async () =>
      ++tries === 1
        ? Response.json({}, { status: 429, headers: { "Retry-After": "5" } })
        : Response.json({ serviceable: true })) as typeof fetch,
    noWait,
  );
  await client.pin("400021");
  assert.equal(t, 66001);
  assert.equal(tries, 2);
});
test("Validation failure is permanent and never exposes upstream message", async () => {
  let tries = 0;
  const api = fake(async () => {
    tries++;
    return Response.json(
      { error: { code: "BAD_DATE", message: "sensitive text" } },
      { status: 422 },
    );
  });
  await assert.rejects(
    api.commit("case", op, () => {}),
    (e: TmsError) => e.message === "BAD_DATE",
  );
  assert.equal(tries, 1);
});
test("Pagination follows next_page, including overlapping data", async () => {
  const api = fake(async (path) => {
    const n = Number(new URL(path).searchParams.get("page"));
    return Response.json({
      data: [{ ndr_id: n }, { ndr_id: n + 1 }],
      next_page: n === 3 ? null : n + 1,
    });
  });
  const seen = new Set();
  let p: number | null = 1;
  while (p) {
    const page = await api.page(p);
    page.data.forEach((x) => seen.add(x.ndr_id));
    p = page.next_page;
  }
  assert.equal(seen.size, 4);
});
test("Empty 200 lookup is a missing AWB", async () => {
  await assert.rejects(
    fake(async () => Response.json({ data: [] })).lookup("missing"),
    /UNKNOWN_AWB/,
  );
});
test("Changed shipment blocks a conflicting retry", async () => {
  const api = fake(async () => Response.json({ status: "RTO_CONFIRMED" }));
  await assert.rejects(
    api.commit("case", op, () => {}, true),
    /STATE_CONFLICT/,
  );
});
test("Final POST commits despite losing the last response", async () => {
  let posts = 0;
  const api = fake(async (_, i) => {
    if (i.method === "GET")
      return Response.json(posts === 3 ? result : { status: "NDR" });
    posts++;
    throw Error("timeout");
  });
  const receipt = await api.commit("case", op, () => {});
  assert.equal(receipt.status, result.status);
  assert.equal(posts, 3);
});

for (const state of [
  { status: "DELIVERED" },
  { status: "RTO_CONFIRMED" },
  result,
  { status: "NDR", opted_out: true },
]) {
  test(
    "First submission checks external state before any POST · " +
      JSON.stringify(state),
    async () => {
      const calls: string[] = [];
      const api = fake(async (_, i) => {
        calls.push(i.method);
        return Response.json(state);
      });
      await assert.rejects(
        api.commit("case", op, () => {}),
        /STATE_CONFLICT|EXTERNAL_OPT_OUT/,
      );
      assert.deepEqual(calls, ["GET"]);
    },
  );
}
test("100 simultaneous requests share one persistent rolling budget", async () => {
  let t = 1000;
  const state = { times: [] as number[], until: 0 };
  const burst = async () => {
    const limiter = new Limiter(
      state,
      () => {},
      () => t,
    );
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, () => limiter.take()),
    );
    for (const r of results)
      if (r.status === "rejected") assert.equal(r.reason.code, "RATE_LIMIT");
    return results.filter((r) => r.status === "fulfilled").length;
  };
  assert.equal(await burst(), 28);
  assert.equal(await burst(), 0);
  t += 60010;
  assert.equal(await burst(), 28);
});

test("Legacy repair permits only the original booked slot and only an address change", async () => {
  const body = {
    line1: "Flat 12, Garden Lane",
    landmark: "Metro",
    city: "Mumbai",
    pincode: "400021",
  };
  const action: Intent = {
    kind: "address_update",
    body,
    key: "repair",
    existingBooking: result.next_attempt,
  };
  const posts: string[] = [];
  const api = fake(async (path, i) => {
    if (i.method === "GET") return Response.json(result);
    posts.push(path);
    assert.deepEqual(JSON.parse(i.body), body);
    return Response.json({ ...result, address: body });
  });
  await api.commit("case", action, () => {});
  await assert.rejects(
    api.commit(
      "case",
      {
        ...action,
        existingBooking: { ...result.next_attempt, slot: "evening" },
      },
      () => {},
    ),
    /STATE_CONFLICT/,
  );
  assert.equal(posts.length, 1);
  assert.match(posts[0], /\/address$/);
});

test("Do not write a booking if a live preflight shows unsettled payment", async () => {
  for (const payment_mode of ["PREPAID_PENDING", "COD"]) {
    let posts = 0;
    const api = fake(async (_, i) => {
      if (i.method === "POST") posts++;
      return Response.json({ status: "NDR", payment_mode });
    });
    await assert.rejects(
      api.commit(
        "case",
        { ...op, requirePrepaid: payment_mode === "COD" },
        () => {},
      ),
      /PAYMENT_PENDING/,
    );
    assert.equal(posts, 0);
  }
});
