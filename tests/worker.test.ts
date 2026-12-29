import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { mockTms } from "../scripts/mock-tms";
import { events } from "../src/tms";

/* Runs the real Worker and Durable Object in workerd, the runtime wrangler
   ships with. Every outside call lands in this file, so nothing leaves the
   machine. */
const wrangler = createRequire(
  createRequire(import.meta.url).resolve("wrangler"),
);
const { Miniflare } = wrangler("miniflare");
const { build } = wrangler("esbuild");
let script = "";
before(async () => {
  // The test entry adds one route that fires the alarm without waiting for it.
  const entry = `
    import worker, { Desk as Base } from "./src/worker.ts";
    export class Desk extends Base {
      async fetch(r) {
        if (new URL(r.url).pathname !== "/tick") return super.fetch(r);
        await this.alarm();
        return new Response("ok");
      }
    }
    export default { fetch: (r, env) =>
      new URL(r.url).pathname === "/tick"
        ? env.DESK.getByName("demo").fetch(r)
        : worker.fetch(r, env) };`;
  const out = await build({
    stdin: { contents: entry, resolveDir: process.cwd(), loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    external: ["cloudflare:workers", "node:*"],
  });
  script = out.outputFiles[0].text;
});

type Post = { url: string; body: any };
const running: (() => Promise<unknown>)[] = [];
after(() => Promise.all(running.map((stop) => stop())));
async function relay(settings: Record<string, string>, tmsOptions = {}) {
  const server = mockTms({ backlog: 2, arrivals: 0, ...tmsOptions });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const tms = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const posts: Post[] = [];
  const gateway = { status: 200 };
  const mf = new Miniflare({
    modules: true,
    script,
    compatibilityDate: "2026-04-01",
    compatibilityFlags: ["nodejs_compat"],
    durableObjects: { DESK: { className: "Desk", useSQLite: true } },
    bindings: {
      TMS_KEY: "k",
      VAULT_SECRET: "test-secret",
      TMS_BASE_URL: "http://tms.test",
      EVAL_ENABLED: "true",
      REMINDER_MINUTES: "30",
      HANDOFF_MINUTES: "60",
      MONTHLY_INR: "0",
      MESSAGE_INR: "0",
      ...settings,
    },
    outboundService: async (req: Request) => {
      const url = new URL(req.url);
      const body = req.method === "POST" ? await req.text() : undefined;
      if (url.hostname === "tms.test")
        return fetch(tms + url.pathname + url.search, {
          method: req.method,
          headers: Object.fromEntries(req.headers),
          body,
        });
      posts.push({ url: req.url, body: JSON.parse(body!) });
      return new Response("{}", { status: gateway.status });
    },
  });
  running.push(async () => {
    await mf.dispose();
    server.closeAllConnections();
    server.close();
  });
  const call = async (path: string, body?: object, headers = {}) => {
    const res = await mf.dispatchFetch("http://desk.test" + path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", ...headers },
      body: body && JSON.stringify(body),
    });
    const text = await res.text();
    return {
      status: res.status as number,
      cookie: (res.headers.get("set-cookie") ?? "").split(";")[0],
      body: text.startsWith("{") ? JSON.parse(text) : text,
    };
  };
  return { call, posts, tms, gateway, tick: () => call("/tick") };
}
const until = async (ready: () => boolean) => {
  for (let i = 0; i < 100 && !ready(); i++)
    await new Promise((r) => setTimeout(r, 20));
  assert.ok(ready(), "timed out");
};
const people = "Fatima=correct horse battery;Arun=another long phrase";
const enter = async (call: any, name = "Fatima") => {
  const passphrase =
    name === "Fatima" ? "correct horse battery" : "another long phrase";
  const res = await call("/api/login", { name, passphrase });
  assert.equal(res.status, 200);
  return { cookie: res.cookie as string };
};
const made = { reason: "CUSTOMER_REFUSED", lang: "en" };

test("Without settings the shared demo works as before", async () => {
  const { call } = await relay({});
  const desk = await call("/api/desk");
  assert.equal(desk.status, 200);
  assert.equal(desk.body.login, false);
  assert.deepEqual(desk.body.alerts, []);
  const c = await call("/api/start", made);
  assert.equal(c.status, 200);
  assert.ok(c.body.log.length);
  assert.equal((await call("/api/scans", { scans: [] })).status, 404);
  assert.equal((await call("/api/channel", {})).status, 404);
});

test("With sign-in on, a customer link opens one chat and nothing else", async () => {
  const { call } = await relay({ DESK_OPERATORS: people });
  assert.equal((await call("/api/desk")).status, 401);
  assert.equal((await call("/api/start", made)).status, 401);
  const wrong = { name: "Fatima", passphrase: "another long phrase" };
  assert.equal((await call("/api/login", wrong)).status, 401);
  const fatima = await enter(call);
  assert.equal((await call("/api/desk", undefined, fatima)).body.who, "Fatima");
  const { id } = (await call("/api/start", made, fatima)).body;
  const path = "/api/cases/" + id;

  const own = await call(path);
  assert.equal(own.status, 200);
  assert.deepEqual(own.body.log, []);
  assert.equal(own.body.value, undefined);
  for (const op of ["claim", "desk", "release", "reconcile"])
    assert.equal((await call(path, { op, text: "hello" })).status, 401);
  const said = await call(path, { op: "customer", text: "return it" });
  assert.equal(said.body.phase, "confirm");
  assert.deepEqual(said.body.log, []);

  // The activity timeline names who acted.
  const claimed = await call(path, { op: "claim" }, fatima);
  assert.match(claimed.body.log.at(-1).what, /Desk took over.*Fatima/);
  const arun = await enter(call, "Arun");
  assert.equal((await call(path, { op: "claim" }, arun)).status, 409);

  for (let i = 0; i < 10; i++) await call("/api/login", wrong);
  assert.equal((await call("/api/login", wrong)).status, 429);
});

test("Messages leave through the channel and STOP covers the person", async () => {
  const token = { authorization: "Bearer channel-token" };
  const { call, posts, tms, gateway, tick } = await relay(
    {
      DESK_OPERATORS: people,
      CHANNEL_URL: "https://gateway.test/send",
      CHANNEL_TOKEN: "channel-token",
    },
    { phone: "9000012345" },
  );
  const fatima = await enter(call);
  const one = (await call("/api/start", made, fatima)).body;
  const two = (await call("/api/start", made, fatima)).body;
  await until(() => posts.length === 2);
  assert.equal(posts[0].body.template, "opening.household");
  assert.ok(!JSON.stringify(posts).includes("9000012345"));

  const path = "/api/cases/" + one.id;
  const play = { op: "customer", text: "yes" };
  assert.equal((await call(path, play, fatima)).status, 403);
  assert.equal((await call("/api/channel", {})).status, 401);

  // The gateway may repeat an event, and may be down for a while.
  gateway.status = 503;
  const says = (id: string, text: string) => ({
    type: "message",
    id,
    awb: one.awb,
    text,
  });
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await call("/api/channel", says("m1", "return it"), token)).status,
      200,
    );
  const seen = (await call(path, undefined, fatima)).body;
  assert.equal(
    seen.messages.filter((m: any) => m.role === "customer").length,
    1,
  );
  const receipt = { type: "receipt", id: one.id + ".0", status: "read" };
  await call("/api/channel", receipt, token);
  assert.equal(
    (await call(path, undefined, fatima)).body.messages[0].receipt,
    "read",
  );

  // STOP drops the reply that was still waiting to go out.
  await until(() => posts.length === 3);
  gateway.status = 200;
  await call("/api/channel", says("m2", "STOP"), token);
  await until(() => posts.length === 4);
  assert.equal(posts[3].body.kind, "stop");
  const other = "/api/cases/" + two.id;
  for (let i = 0; i < 50; i++)
    if ((await call(other, undefined, fatima)).body.phase === "stopped") break;
  await tick();
  assert.equal((await call(other, undefined, fatima)).body.outcome, "opt_out");
  for (const awb of [one.awb, two.awb]) {
    const s: any = await (await fetch(tms + "/v1/shipments/" + awb)).json();
    assert.equal(s.opted_out, true);
    assert.equal(s.timeline.at(-1).event, events.opt_out);
  }
  assert.equal(posts.length, 4);
  assert.equal((await call("/api/start", made, fatima)).status, 409);
});

test("Messaging stays off while the desk is open to anyone", async () => {
  const { call, posts } = await relay({
    CHANNEL_URL: "https://gateway.test/send",
    CHANNEL_TOKEN: "channel-token",
  });
  await call("/api/start", made);
  const desk = (await call("/api/desk")).body;
  assert.equal(desk.channel, false);
  assert.equal(desk.alerts[0].kind, "setup");
  assert.equal(posts.length, 0);
});

test("Quiet hours hold first messages, and the queue waits", async () => {
  const hour = new Date(Date.now() + 19800000).getUTCHours();
  const { call, tick } = await relay(
    { QUIET_HOURS: hour + "-" + ((hour + 2) % 24) },
    { arrivals: 3 },
  );
  await call("/api/desk");
  await tick();
  await tick();
  const desk = (await call("/api/desk?q=")).body;
  assert.equal(desk.rows.length, 0);
  assert.equal(desk.queued, 3);
  assert.ok(desk.quietUntil > Date.now());
  const { awb } = desk.backlog[0];
  assert.equal((await call("/api/start", { awb })).status, 409);
  // A made-up sandbox case is always allowed.
  assert.equal((await call("/api/start", made)).status, 200);
});

test("An unreadable setting raises one alert, not a stream", async () => {
  const { call, posts, tick } = await relay({
    QUIET_HOURS: "9pm to 9am",
    ALERT_WEBHOOK: "https://chat.test/hook",
  });
  await call("/api/desk");
  await tick();
  await tick();
  assert.equal(posts.length, 1);
  assert.match(posts[0].body.text, /QUIET_HOURS/);
});

test("Final scans show the outcome for Relay and the comparison group", async () => {
  const token = { authorization: "Bearer scan-token" };
  const { call, tick } = await relay(
    { HOLDOUT_PERCENT: "50", SCAN_TOKEN: "scan-token" },
    { arrivals: 24 },
  );
  await call("/api/desk");
  // Each sweep of the first page brings three new failures.
  await tick();
  await tick();
  const first = (await call("/api/desk?q=")).body;
  const awbs = [...first.backlog, ...first.rows].map((r: any) => r.awb);
  const at = new Date(Date.now() + 1000).toISOString();
  const scans = awbs.map((awb: string) => ({ awb, result: "RETURNED", at }));
  assert.equal((await call("/api/scans", { scans })).status, 401);
  const bad = [
    { awb: "x y", result: "RETURNED", at },
    { awb: "DLV1", result: "LOST", at },
    { awb: "DLV1", result: "RETURNED", at: "soon" },
    null,
  ];
  const took = await call("/api/scans", { scans: [...scans, ...bad] }, token);
  assert.deepEqual(took.body, { accepted: scans.length, ignored: 4 });
  // An older scan never replaces a newer one.
  const old = { ...scans[0], result: "DELIVERED", at: "2026-01-01T00:00:00Z" };
  await call("/api/scans", { scans: [old] }, token);

  const desk = (await call("/api/desk?q=")).body;
  const arms = [desk.outcomes.relay, desk.outcomes.control].filter(Boolean);
  assert.ok(arms.length);
  for (const arm of arms) assert.equal(arm.returned, arm.parcels);
  const held = desk.backlog.filter((r: any) => r.held);
  assert.equal(held.length, desk.outcomes.control?.parcels ?? 0);
  for (const r of held)
    assert.equal((await call("/api/start", { awb: r.awb })).status, 409);
});
