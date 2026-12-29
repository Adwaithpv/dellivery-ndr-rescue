import { DurableObject } from "cloudflare:workers";
import {
  createHash,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import {
  Agent,
  active,
  begin,
  handoffAt,
  restoreCase,
  waitingOnLateReply,
  type Chat,
} from "./agent";
import {
  Limiter,
  languages,
  reasons,
  Tms,
  TmsError,
  type Budget,
  type Ndr,
} from "./tms";
import { say } from "./messages";
import { attention, summary, metrics, type Summary } from "./metrics";
import { clue } from "./clarify";
import {
  alerts,
  armOf,
  contact,
  contactDue,
  holdoutShare,
  parseQuiet,
  quietEnd,
  type Arm,
  type Quiet,
} from "./policy";
import {
  bearer,
  cookie,
  locked,
  operatorOf,
  operators,
  signIn,
} from "./access";
import {
  MAX_TRIES,
  newer,
  send,
  unsent,
  type Outgoing,
  type Receipt,
} from "./channel";

interface Env {
  DESK: DurableObjectNamespace<Desk>;
  TMS_KEY: string;
  VAULT_SECRET: string;
  TMS_BASE_URL: string;
  EVAL_ENABLED: string;
  REMINDER_MINUTES: string;
  HANDOFF_MINUTES: string;
  MONTHLY_INR: string;
  MESSAGE_INR: string;
  // Client settings. Each one is off while it is empty.
  QUIET_HOURS?: string;
  HOLDOUT_PERCENT?: string;
  DESK_OPERATORS?: string;
  ALERT_WEBHOOK?: string;
  SCAN_TOKEN?: string;
  CHANNEL_URL?: string;
  CHANNEL_TOKEN?: string;
}
const json = (body: unknown, status = 200, extra = {}) =>
  Response.json(body, {
    status,
    headers: {
      ...extra,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const bad = (error: string, status = 400) => json({ error }, status);
// Log the class and stack frames of a failure. The message is left out because
// it can quote request bodies, which may contain an address.
const report = (where: string, e: unknown) =>
  console.error(
    where,
    e instanceof Error
      ? [
          e.name,
          ...(e.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)),
        ]
          .slice(0, 6)
          .join("\n")
      : typeof e,
  );
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const hook = "/api/eval/conversations";
const msgRoute =
  /^\/api\/eval\/conversations\/([0-9a-f]{64}\.[\da-f-]{36})\/messages$/;
// Other systems call these with their own token. No token set means no route.
const machines: Record<string, "SCAN_TOKEN" | "CHANNEL_TOKEN"> = {
  "/api/scans": "SCAN_TOKEN",
  "/api/channel": "CHANNEL_TOKEN",
};
const validAWB = (s: string) =>
  typeof s === "string" && /^[a-zA-Z0-9_-]{1,96}$/.test(s);
export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url),
      p = url.pathname;
    if (p === "/api/health")
      return json({
        ok: !!env.VAULT_SECRET,
        demo: !!env.TMS_KEY,
        evaluation: env.EVAL_ENABLED === "true",
        login: locked(env.DESK_OPERATORS),
      });
    if (!env.VAULT_SECRET) return bad("MISSING_VAULT_SECRET", 503);
    const evaluation = p.startsWith("/api/eval/");
    if (evaluation && (env.EVAL_ENABLED !== "true" || req.method !== "POST"))
      return bad("NOT_FOUND", 404);
    if (!evaluation && !env.TMS_KEY) return bad("MISSING_DEMO_TENANT", 503);
    const token = machines[p];
    if (token && (!env[token] || req.method !== "POST"))
      return bad("NOT_FOUND", 404);
    if (token && !bearer(req, env[token])) return bad("BAD_TOKEN", 401);
    if (req.method === "POST") {
      if (
        !req.headers
          .get("content-type")
          ?.toLowerCase()
          .includes("application/json")
      )
        return bad("JSON_REQUIRED", 415);
      if (req.headers.get("origin") && req.headers.get("origin") !== url.origin)
        return bad("ORIGIN", 403);
      if (
        Number(req.headers.get("content-length")) >
        (p === "/api/scans" ? 262144 : 8192)
      )
        return bad("TOO_LARGE", 413);
    }
    let space = "demo";
    if (evaluation) {
      if (p === hook) {
        const body: any = await req
          .clone()
          .json()
          .catch(() => null);
        const token = body?.tms_api_key;
        if (
          typeof token !== "string" ||
          !token.trim() ||
          token.length > 512 ||
          !validAWB(body?.awb)
        )
          return bad("INVALID_INPUT");
        space = digest(env.VAULT_SECRET + "|" + token);
      } else {
        const match = p.match(msgRoute);
        if (!match) return bad("NOT_FOUND", 404);
        space = match[1].split(".")[0];
      }
    }
    // Never trust a caller-supplied routing header.
    const forwarded = new Request(req);
    forwarded.headers.set("X-Workspace", space);
    try {
      return await env.DESK.getByName(space).fetch(forwarded);
    } catch (e) {
      report("desk", e);
      return bad("DESK_UNAVAILABLE", 503);
    }
  },
};
export class Desk extends DurableObject<Env> {
  private db: SqlStorage;
  private vault: Buffer;
  private budget: Limiter;
  private locks = new Map<string, Promise<unknown>>();
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.vault = Buffer.from(digest(env.VAULT_SECRET), "hex");
    const db = (this.db = ctx.storage.sql);
    db.exec("CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY,v TEXT)");
    db.exec(
      "CREATE TABLE IF NOT EXISTS cases (id TEXT PRIMARY KEY,ndr TEXT UNIQUE,awb TEXT,updated INTEGER,due INTEGER,summary TEXT,payload TEXT)",
    );
    db.exec("CREATE INDEX IF NOT EXISTS due_idx ON cases(due)");
    db.exec(
      "CREATE TABLE IF NOT EXISTS feed (ndr TEXT PRIMARY KEY,awb TEXT,ts INTEGER,item TEXT)",
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS outreach (ndr TEXT PRIMARY KEY, attempted INTEGER, retry INTEGER, data TEXT)",
    );
    db.exec("CREATE INDEX IF NOT EXISTS outreach_due ON outreach(retry)");
    // Which group a new failure belongs to, and how each parcel ended.
    db.exec(
      "CREATE TABLE IF NOT EXISTS cohort (awb TEXT PRIMARY KEY, arm TEXT, ts INTEGER)",
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS scans (awb TEXT PRIMARY KEY, result TEXT, at INTEGER)",
    );
    // Messages handed to the channel, provider events seen, and STOP by person.
    db.exec(
      "CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, chat TEXT, seq INTEGER, kind TEXT, status TEXT, tries INTEGER, next INTEGER, payload TEXT)",
    );
    db.exec("CREATE INDEX IF NOT EXISTS outbox_chat ON outbox(chat, seq)");
    db.exec(
      "CREATE TABLE IF NOT EXISTS inbound (id TEXT PRIMARY KEY, at INTEGER)",
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS contacts (id TEXT PRIMARY KEY, contact TEXT)",
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS suppressed (contact TEXT PRIMARY KEY, at INTEGER)",
    );
    if (!this.get("pilotStart")) this.set("pilotStart", Date.now());
    this.budget = new Limiter(
      this.get<Budget>("budget") ?? { times: [], until: 0 },
      (b) => this.set("budget", b),
    );
  }
  private get<T>(k: string): T | undefined {
    const v = this.db
      .exec("SELECT v FROM settings WHERE k=?", k)
      .toArray()[0]?.v;
    return v ? JSON.parse(String(v)) : undefined;
  }
  private set(k: string, v: unknown) {
    this.db.exec(
      "INSERT OR REPLACE INTO settings VALUES(?,?)",
      k,
      JSON.stringify(v),
    );
  }
  // The client's settings apply to the desk, never to an evaluator's session.
  private get quiet(): Quiet {
    return this.get("demo") ? parseQuiet(this.env.QUIET_HOURS) : null;
  }
  // Real customers may only be messaged once the desk itself is locked.
  private get channel() {
    const { CHANNEL_URL: url, CHANNEL_TOKEN: token, DESK_OPERATORS } = this.env;
    return this.get("demo") &&
      url?.startsWith("https://") &&
      token &&
      locked(DESK_OPERATORS)
      ? { url, token }
      : null;
  }
  private setupProblems() {
    const e = this.env,
      list: string[] = [];
    if (parseQuiet(e.QUIET_HOURS) === "bad")
      list.push(
        "QUIET_HOURS is not in the form 21-9. First messages are on hold.",
      );
    if (locked(e.DESK_OPERATORS) && !operators(e.DESK_OPERATORS).size)
      list.push("DESK_OPERATORS has no usable sign-in.");
    if (e.CHANNEL_URL && !this.channel)
      list.push(
        "Messaging is off. It needs an https CHANNEL_URL, CHANNEL_TOKEN and desk sign-in.",
      );
    return list;
  }
  private fingerprint(phone: unknown) {
    const digits = String(phone ?? "").replace(/\D/g, "");
    return digits.length >= 10
      ? digest(this.env.VAULT_SECRET + "|contact|" + digits.slice(-10))
      : undefined;
  }
  private count(sql: string, ...values: (string | number)[]) {
    return Number(this.db.exec(sql, ...values).one().n);
  }
  private isStopped = (contact?: string) =>
    !!contact &&
    this.count(
      "SELECT count(*) AS n FROM suppressed WHERE contact=?",
      contact,
    ) > 0;
  private seal(value: unknown) {
    const iv = randomBytes(12),
      enc = createCipheriv("aes-256-gcm", this.vault, iv);
    const data = Buffer.concat([
      enc.update(JSON.stringify(value), "utf8"),
      enc.final(),
    ]);
    return Buffer.concat([iv, enc.getAuthTag(), data]).toString("base64");
  }
  private open<T>(value: unknown): T {
    const data = Buffer.from(String(value), "base64"),
      dec = createDecipheriv("aes-256-gcm", this.vault, data.subarray(0, 12));
    dec.setAuthTag(data.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([dec.update(data.subarray(28)), dec.final()]).toString(
        "utf8",
      ),
    );
  }
  private load(id: string) {
    const row = this.db
      .exec("SELECT payload FROM cases WHERE id=?", id)
      .toArray()[0];
    return row ? restoreCase(this.open<Chat>(row.payload)) : null;
  }
  private save = (c: Chat) => {
    this.enqueue(c);
    const publicRow = summary(c);
    const reminder = 60000 * Number(this.env.REMINDER_MINUTES),
      handoff = 60000 * Number(this.env.HANDOFF_MINUTES);
    const next =
      c.action && ["pending", "stopped"].includes(c.phase) && c.attempts < 4
        ? Date.now() + 60000 * c.attempts
        : c.phase === "waiting"
          ? c.reminded
            ? handoffAt(c, reminder, handoff)
            : quietEnd(c.start + reminder, this.quiet)
          : null;
    this.db.exec(
      "INSERT INTO cases VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,due=excluded.due,summary=excluded.summary,payload=excluded.payload",
      c.id,
      c.ndr,
      c.awb,
      publicRow.updated,
      next,
      JSON.stringify({
        ...publicRow,
        preview:
          publicRow.preview && c.messages.at(-1)?.role !== "bot"
            ? "New message"
            : publicRow.preview,
      }),
      this.seal(c),
    );
  };
  // Queue what the customer has not been sent, in the same write as the case.
  private enqueue(c: Chat) {
    if (c.phase === "stopped") {
      this.db.exec("DELETE FROM outbox WHERE chat=? AND status='queued'", c.id);
      if (c.contact)
        this.db.exec(
          "INSERT OR IGNORE INTO suppressed VALUES(?,?)",
          c.contact,
          Date.now(),
        );
    }
    for (const { seq, ...m } of unsent(c)) {
      // After STOP the one confirmation goes out and nothing else.
      if (c.phase === "stopped" && m.kind !== "stop") continue;
      this.db.exec(
        "INSERT OR IGNORE INTO outbox VALUES(?,?,?,?,?,?,?,?)",
        m.id,
        c.id,
        seq,
        m.kind,
        "queued",
        0,
        0,
        this.seal(m),
      );
    }
    if (c.sent !== undefined) c.sent = c.messages.length;
  }
  // Hand queued messages to the channel, in order within each chat.
  private deliver() {
    return this.exclusive("outbox", async () => {
      for (let n = 0; n < 40; n++) {
        const channel = this.channel;
        const row =
          channel &&
          this.db
            .exec(
              "SELECT id,chat,kind,tries,payload FROM outbox o WHERE status='queued' AND next<=? AND NOT EXISTS (SELECT 1 FROM outbox e WHERE e.chat=o.chat AND e.seq<o.seq AND e.status='queued') ORDER BY next,rowid LIMIT 1",
              Date.now(),
            )
            .toArray()[0];
        if (!row) return;
        const id = String(row.id),
          tries = Number(row.tries) + 1;
        const set = (status: Receipt, next = 0) =>
          this.db.exec(
            "UPDATE outbox SET status=?,tries=?,next=?,payload=CASE WHEN ?='queued' THEN payload ELSE NULL END WHERE id=? AND status='queued'",
            status,
            tries,
            next,
            status,
            id,
          );
        const owner = this.db
          .exec("SELECT contact FROM contacts WHERE id=?", String(row.chat))
          .toArray()[0];
        if (
          row.kind !== "stop" &&
          this.isStopped(String(owner?.contact ?? ""))
        ) {
          this.db.exec("DELETE FROM outbox WHERE id=?", id);
          continue;
        }
        if (row.kind === "opening" || row.kind === "reminder") {
          const open = quietEnd(Date.now(), this.quiet);
          if (open > Date.now()) {
            this.db.exec("UPDATE outbox SET next=? WHERE id=?", open, id);
            continue;
          }
        }
        const result = await send(
          channel!.url,
          channel!.token,
          this.open<Outgoing>(row.payload),
        );
        if (result !== "retry") set(result, Date.now());
        else if (tries >= MAX_TRIES) set("failed", Date.now());
        else {
          set("queued", Date.now() + 15000 * 2 ** tries);
          return; // The gateway is struggling. Try again on the next alarm.
        }
      }
    });
  }
  // STOP on one parcel covers every open parcel of the same person.
  private async silence(c: Chat) {
    if (c.phase !== "stopped" || !c.contact) return;
    const others = this.db
      .exec(
        "SELECT id FROM contacts WHERE contact=? AND id<>?",
        c.contact,
        c.id,
      )
      .toArray();
    for (const row of others)
      await this.exclusive(String(row.id), async () => {
        const other = this.load(String(row.id));
        if (!other || (!active(other) && other.phase !== "human")) return;
        delete other.lease;
        other.phase = "stopped";
        other.attempts = 0;
        // The alarm records the opt-out in the TMS for this shipment too.
        other.action = { kind: "opt_out", body: {}, key: crypto.randomUUID() };
        other.log.push({
          what: "Customer opted out on another shipment · sends blocked",
          at: Date.now(),
        });
        this.save(other);
      });
  }
  // Serialise competing turns across awaits. Persisted state handles process restarts.
  private async exclusive<T>(key: string, fn: () => Promise<T>) {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(fn);
    this.locks.set(key, current);
    try {
      return await current;
    } finally {
      if (this.locks.get(key) === current) this.locks.delete(key);
    }
  }
  private client(key: string) {
    return new Tms(this.env.TMS_BASE_URL, key, this.budget);
  }
  private async launch(tms: Tms, n: Ndr, space: string, knownFresh = false) {
    return this.exclusive("start:" + n.ndr_id, async () => {
      const row = this.db
        .exec("SELECT id FROM cases WHERE ndr=?", n.ndr_id)
        .toArray()[0];
      if (row) return this.load(String(row.id))!;
      const channel = space === "demo" && this.channel;
      const person = channel
        ? (n.contact ?? this.fingerprint(n.customer.phone))
        : undefined;
      if (this.isStopped(person)) throw new TmsError(409, "INACTIVE_SHIPMENT");
      if (!knownFresh) {
        const current = await tms.shipment(n.awb);
        if (
          current.opted_out ||
          n.status === "closed" ||
          current.status !== "NDR"
        )
          throw new TmsError(409, "INACTIVE_SHIPMENT");
        n.address.city = current.address.city;
      }
      const c = begin(
        n,
        (space === "demo" ? "" : space + ".") + crypto.randomUUID(),
      );
      if (channel) c.sent = 0;
      if (person) {
        c.contact = person;
        this.db.exec("INSERT INTO contacts VALUES(?,?)", c.id, person);
      }
      this.save(c);
      return c;
    });
  }
  private isHeld = (awb: string) =>
    this.count(
      "SELECT count(*) AS n FROM cohort WHERE awb=? AND arm='control'",
      awb,
    ) > 0;
  private async feed(tms: Tms) {
    const page = this.get<number>("page") ?? 1;
    const result = await tms.page(page);
    const pilotStart = this.get<number>("pilotStart")!;
    for (const row of result.data) {
      const {
        ndr_id,
        awb,
        reason_code,
        brand,
        address,
        customer,
        attempted_at,
      } = row;
      const item = {
        awb,
        reason: reason_code,
        brand,
        city: address.city,
        lang: customer.preferred_language,
        at: Date.parse(attempted_at),
      };
      this.db.exec(
        "INSERT OR IGNORE INTO feed VALUES (?,?,?,?)",
        ndr_id,
        awb,
        item.at,
        JSON.stringify(item),
      );
      if (
        item.at >= pilotStart &&
        !this.db.exec("SELECT id FROM cases WHERE ndr=?", ndr_id).toArray()
          .length
      ) {
        this.db.exec(
          "INSERT OR IGNORE INTO cohort VALUES (?,?,?)",
          awb,
          armOf(
            digest(this.env.VAULT_SECRET + "|arm|" + awb),
            holdoutShare(this.env.HOLDOUT_PERCENT),
          ),
          item.at,
        );
        if (this.isHeld(awb)) continue;
        // Only checkpoint fields required by begin(). Never persist the raw feed.
        // The remark is free text, so keep only its known meaning.
        const n = {
          awb,
          ndr_id,
          attempted_at,
          attempt_no: row.attempt_no,
          brand,
          reason_code,
          clue: clue(reason_code, row.courier_remark),
          cod_amount: row.cod_amount,
          payment_mode: row.payment_mode,
          contact: this.channel ? this.fingerprint(customer.phone) : undefined,
          address: { city: address.city },
          customer: { preferred_language: customer.preferred_language },
        };
        this.db.exec(
          "INSERT OR IGNORE INTO outreach VALUES (?,?,?,?)",
          ndr_id,
          item.at,
          0,
          JSON.stringify(n),
        );
      }
    }
    this.set("feedInfo", {
      page,
      total: result.total,
      at: Date.now(),
      complete: !result.next_page,
    });
    this.set("page", result.next_page ?? 1);
    this.set("next", Date.now() + (result.next_page ? 12000 : 60000));
  }
  private async drain(tms: Tms) {
    if (quietEnd(Date.now(), this.quiet) > Date.now()) return;
    const jobs = this.db
      .exec(
        "SELECT data FROM outreach WHERE retry<=? ORDER BY attempted LIMIT 3",
        Date.now(),
      )
      .toArray();
    for (const job of jobs) {
      const n = JSON.parse(String(job.data)) as Ndr;
      try {
        await this.launch(tms, n, "demo");
      } catch (e) {
        if (!(e instanceof TmsError && e.code === "INACTIVE_SHIPMENT")) {
          this.db.exec(
            "UPDATE outreach SET retry=? WHERE ndr=?",
            Date.now() + 60000,
            n.ndr_id,
          );
          continue;
        }
        this.db.exec("DELETE FROM feed WHERE ndr=?", n.ndr_id);
      }
      this.db.exec("DELETE FROM outreach WHERE ndr=?", n.ndr_id);
    }
  }
  private outcomes() {
    const arms: Partial<Record<"relay" | "control", Arm>> = {};
    for (const r of this.db
      .exec(
        "SELECT arm, count(*) AS parcels, coalesce(sum(s.result='DELIVERED'),0) AS delivered, coalesce(sum(s.result='RETURNED'),0) AS returned FROM cohort c LEFT JOIN scans s ON s.awb=c.awb AND s.at>=c.ts GROUP BY arm",
      )
      .toArray())
      arms[r.arm as "relay"] = {
        parcels: Number(r.parcels),
        delivered: Number(r.delivered),
        returned: Number(r.returned),
      };
    // A booked second attempt counts only once the courier has scanned it.
    const booked = this.db
      .exec(
        "SELECT count(*) AS parcels, coalesce(sum(s.result='DELIVERED'),0) AS delivered, coalesce(sum(s.result='RETURNED'),0) AS returned FROM cases c LEFT JOIN scans s ON s.awb=c.awb AND s.at>=json_extract(c.summary,'$.verified') WHERE json_extract(c.summary,'$.outcome')='reattempt' AND json_extract(c.summary,'$.verified') IS NOT NULL",
      )
      .one();
    return {
      ...arms,
      retries: {
        parcels: Number(booked.parcels),
        delivered: Number(booked.delivered),
        returned: Number(booked.returned),
      },
    };
  }
  private alerts() {
    const now = Date.now(),
      q = this.quiet;
    const since = this.get<number>("problemSince");
    return alerts({
      late:
        quietEnd(now, q) > now
          ? 0
          : this.db
              .exec("SELECT attempted FROM outreach")
              .toArray()
              .filter((r) => contactDue(Number(r.attempted), q) < now).length,
      tmsDownFor: since ? now - since : 0,
      unsaved: this.count(
        "SELECT count(*) AS n FROM cases WHERE json_extract(summary,'$.needs')='write'",
      ),
      unsent: this.count(
        "SELECT count(*) AS n FROM outbox WHERE status='failed' AND next>?",
        now - 86400000,
      ),
      setup: this.setupProblems(),
    });
  }
  // Tell a chat room once when something starts, and again if it comes back.
  private async notify() {
    const url = this.env.ALERT_WEBHOOK;
    const open = this.alerts();
    const told = (this.get<string[]>("told") ?? []).filter((k) =>
      open.some((a) => a.kind === k),
    );
    const fresh = open.filter((a) => !told.includes(a.kind));
    if (fresh.length && url?.startsWith("https://")) {
      // Counts only. No shipment number or customer detail leaves the desk.
      const res = await fetch(url, {
        method: "POST",
        redirect: "manual",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Relay desk\n" + fresh.map((a) => a.text).join("\n"),
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) told.push(...fresh.map((a) => a.kind));
    }
    this.set("told", told);
  }
  private takeScans(list: unknown) {
    if (!Array.isArray(list) || list.length > 1000) return bad("INVALID_INPUT");
    let accepted = 0;
    for (const s of list) {
      const at = typeof s?.at === "string" ? Date.parse(s.at) : NaN;
      if (
        !validAWB(s?.awb) ||
        !["DELIVERED", "RETURNED"].includes(s.result) ||
        !(at <= Date.now() + 300000)
      )
        continue;
      this.db.exec(
        "INSERT INTO scans VALUES(?,?,?) ON CONFLICT(awb) DO UPDATE SET result=excluded.result,at=excluded.at WHERE excluded.at>=scans.at",
        s.awb,
        s.result,
        at,
      );
      accepted++;
    }
    return json({ accepted, ignored: list.length - accepted });
  }
  // Customer messages and delivery receipts from the messaging provider.
  private async fromChannel(b: any, tms: Tms) {
    if (typeof b.id !== "string" || !b.id || b.id.length > 200)
      return bad("INVALID_INPUT");
    if (b.type === "receipt") {
      const row = this.db
        .exec("SELECT status FROM outbox WHERE id=?", b.id)
        .toArray()[0];
      if (row && newer(row.status as Receipt, b.status))
        this.db.exec(
          "UPDATE outbox SET status=?,next=?,payload=NULL WHERE id=?",
          b.status,
          Date.now(),
          b.id,
        );
      return json({ ok: true });
    }
    if (
      b.type !== "message" ||
      !validAWB(b.awb) ||
      typeof b.text !== "string" ||
      !b.text.trim()
    )
      return bad("INVALID_INPUT");
    const row = this.db
      .exec("SELECT id FROM cases WHERE awb=? ORDER BY updated DESC", b.awb)
      .toArray()[0];
    if (!row) return bad("UNKNOWN_AWB", 404);
    const id = String(row.id);
    const c = await this.exclusive(id, async () => {
      // Providers repeat events until they get an answer. Handle each once.
      const seen = digest("in|" + b.id);
      if (this.count("SELECT count(*) AS n FROM inbound WHERE id=?", seen))
        return null;
      const chat = this.load(id)!;
      await new Agent(chat, tms, this.save).turn(b.text.slice(0, 1200));
      this.db.exec(
        "INSERT OR IGNORE INTO inbound VALUES(?,?)",
        seen,
        Date.now(),
      );
      this.save(chat);
      return chat;
    });
    if (c) this.after(c);
    return json({ ok: true });
  }
  private after(c: Chat) {
    this.ctx.waitUntil(
      this.silence(c)
        .then(() => this.deliver())
        .catch((e) => report("deliver", e)),
    );
  }
  private desk(url: URL, who: string) {
    const rows = this.db
      .exec("SELECT summary FROM cases ORDER BY updated DESC")
      .toArray()
      .map((r) => {
        const row = JSON.parse(String(r.summary)) as Summary;
        if (
          row.phase === "done" &&
          (row.outcome === "prepaid" ||
            (row.outcome === "address_update" &&
              row.reason !== "ADDRESS_ISSUE") ||
            (row.outcome === "reattempt" &&
              ((row.reason === "ADDRESS_ISSUE" && !row.addressVerified) ||
                (["CUSTOMER_REFUSED", "COD_NOT_READY"].includes(row.reason) &&
                  !row.slotConfirmed))))
        ) {
          const chat = this.load(row.id);
          if (chat) return summary(chat);
        }
        return row;
      });
    const q = (url.searchParams.get("q") || "")
      .trim()
      .slice(0, 50)
      .replace(/[\\%_]/g, "\\$&");
    // Search what the operator can see, not the JSON keys around it.
    const where =
      " FROM feed f WHERE NOT EXISTS (SELECT 1 FROM cases c WHERE f.ndr=c.ndr) AND (f.awb || ' ' || json_extract(f.item,'$.brand') || ' ' || json_extract(f.item,'$.city') || ' ' || replace(json_extract(f.item,'$.reason'),'_',' ')) LIKE ? ESCAPE '\\'";
    const show = url.searchParams.has("q");
    const pilotStart = this.get<number>("pilotStart")!;
    const offset =
      Math.max(
        0,
        Math.min(
          100000,
          (Number.parseInt(url.searchParams.get("page") || "1") || 1) - 1,
        ),
      ) * 50;
    const backlog = show
      ? this.db
          .exec(
            "SELECT item, EXISTS (SELECT 1 FROM cohort h WHERE h.awb=f.awb AND h.arm='control') AS held" +
              where +
              " ORDER BY ts DESC,ndr LIMIT 50 OFFSET ?",
            "%" + q + "%",
            offset,
          )
          .toArray()
          .map((r) => ({ ...JSON.parse(String(r.item)), held: !!r.held }))
      : [];
    const size = show
      ? this.db.exec("SELECT COUNT(*) AS count" + where, "%" + q + "%").one()
          .count
      : 0;
    const queued = this.count("SELECT count(*) AS n FROM outreach");
    const now = Date.now(),
      open = quietEnd(now, this.quiet);
    return json({
      rows,
      backlog,
      size,
      pilotStart,
      queued,
      who,
      login: locked(this.env.DESK_OPERATORS),
      channel: !!this.channel,
      quietUntil: open > now ? open : undefined,
      holdout: holdoutShare(this.env.HOLDOUT_PERCENT),
      contact: contact(rows, queued, pilotStart, this.quiet),
      outcomes: this.outcomes(),
      alerts: this.alerts(),
      metrics: metrics(
        rows,
        Number(this.env.MONTHLY_INR),
        Number(this.env.MESSAGE_INR),
      ),
      feed: this.get("feedInfo"),
      problem: this.get("problem"),
    });
  }
  private view(c: Chat, holder = "") {
    const { action, address, ndr, lease, slotConsent, contact, sent, ...info } =
      c;
    const receipts = new Map(
      this.db
        .exec("SELECT seq,status FROM outbox WHERE chat=?", c.id)
        .toArray()
        .map((r) => [Number(r.seq), String(r.status)]),
    );
    return {
      ...info,
      resumesOnReply: waitingOnLateReply(c),
      operatorActive: !!lease && lease.expires > Date.now(),
      busyElsewhere:
        !!lease && lease.expires > Date.now() && lease.holder !== holder,
      city: address.city,
      messages: c.messages.map((m, i) => ({
        ...m,
        receipt: receipts.get(i),
        ...(m.private && {
          text:
            m.role !== "bot"
              ? "Address details · private"
              : say(c.lang, "address_update") +
                " · " +
                address.city +
                " · ••••" +
                (address.pincode || "").slice(-2) +
                "\n" +
                say(c.lang, "confirm"),
        }),
      })),
      proposal: action?.kind,
      // The exact change on the table. Address lines stay masked.
      plan: action && {
        kind: action.kind,
        date: action.body.date,
        slot: action.body.slot,
        pin: action.body.pincode && "••••" + action.body.pincode.slice(-2),
      },
      ...attention(c),
    };
  }
  // What a customer's own link may show: the chat, not the desk's notes.
  private customerView(c: Chat) {
    const { log, value, attempt, at, needs, since, busyElsewhere, ...own } =
      this.view(c);
    return { ...own, log: [] };
  }
  private login(req: Request, b: any) {
    const now = Date.now();
    const from = digest(
      this.env.VAULT_SECRET + "|ip|" + req.headers.get("CF-Connecting-IP"),
    ).slice(0, 16);
    const tries = Object.fromEntries(
      Object.entries(this.get<Record<string, number[]>>("signins") ?? {})
        .map(([k, v]) => [k, v.filter((t) => t > now - 900000)] as const)
        .filter(([, v]) => v.length),
    );
    if ((tries[from]?.length ?? 0) >= 10) return bad("TOO_MANY_TRIES", 429);
    const ok = signIn(
      this.env.DESK_OPERATORS,
      this.env.VAULT_SECRET,
      b.name,
      b.passphrase,
    );
    if (ok) delete tries[from];
    else (tries[from] ??= []).push(now);
    this.set("signins", tries);
    if (!ok) return bad("WRONG_SIGN_IN", 401);
    return json({ name: ok.name }, 200, {
      "Set-Cookie": cookie(ok.token, req.url.startsWith("https:")),
    });
  }
  async fetch(req: Request) {
    const url = new URL(req.url),
      p = url.pathname,
      space = req.headers.get("X-Workspace")!;
    const demo = space === "demo",
      post = req.method === "POST";
    const b: any = post ? await req.json().catch(() => null) : {};
    if (!b) return bad("INVALID_INPUT");
    try {
      if (demo && !this.get("demo")) {
        this.set("demo", true);
        await this.ctx.storage.setAlarm(Date.now() + 1000);
      }
      if (!demo && p === hook) {
        const tms = this.client(b.tms_api_key);
        const n = await tms.lookup(b.awb);
        this.set("credential", this.seal(b.tms_api_key));
        this.set("expires", Date.now() + 86400000);
        if (!(await this.ctx.storage.getAlarm()))
          await this.ctx.storage.setAlarm(Date.now() + 60000);
        const c = await this.launch(tms, n, space);
        return json({
          conversation_id: c.id,
          messages: c.phase === "stopped" ? [] : [{ text: c.messages[0].text }],
        });
      }
      const sealed = this.get<string>("credential");
      if (!demo && (!sealed || Date.now() > Number(this.get("expires"))))
        return bad("EXPIRED", 404);
      const tms = this.client(
        demo ? this.env.TMS_KEY : this.open<string>(sealed),
      );
      if (demo && p === "/api/login" && post) return this.login(req, b);
      if (demo && p === "/api/logout" && post)
        return json({ ok: true }, 200, {
          "Set-Cookie": cookie("", req.url.startsWith("https:")),
        });
      if (demo && p === "/api/scans") return this.takeScans(b.scans);
      if (demo && p === "/api/channel")
        return this.channel
          ? await this.fromChannel(b, tms)
          : bad("NOT_FOUND", 404);
      const guarded = demo && locked(this.env.DESK_OPERATORS);
      const who = guarded
        ? operatorOf(
            req.headers.get("cookie"),
            this.env.DESK_OPERATORS,
            this.env.VAULT_SECRET,
          )
        : "";
      const staff = demo && (!guarded || !!who);
      if (demo && !staff && ["/api/desk", "/api/start"].includes(p))
        return bad("SIGN_IN", 401);
      if (demo && p === "/api/desk" && !post) return this.desk(url, who);
      if (demo && p === "/api/start" && post) {
        if (b.awb && !validAWB(b.awb)) return bad("INVALID_AWB");
        if (
          !b.awb &&
          (!languages.includes(b.lang) || !reasons.includes(b.reason))
        )
          return bad("INVALID_SCENARIO");
        const known =
          b.awb &&
          this.count("SELECT count(*) AS n FROM cases WHERE awb=?", b.awb) > 0;
        if (b.awb && !known) {
          if (this.isHeld(b.awb)) return bad("COMPARISON_GROUP", 409);
          if (quietEnd(Date.now(), this.quiet) > Date.now())
            return bad("QUIET_HOURS", 409);
        }
        const n = b.awb
          ? await tms.lookup(b.awb)
          : await tms.create(b.reason, b.lang);
        try {
          const c = await this.launch(tms, n, space, !b.awb);
          this.after(c);
          return json(this.view(c));
        } catch (e) {
          if (e instanceof TmsError && e.code === "INACTIVE_SHIPMENT")
            this.db.exec("DELETE FROM feed WHERE ndr=?", n.ndr_id);
          throw e;
        }
      }
      const id = demo
        ? p.match(/^\/api\/cases\/([\da-f-]{36})$/)?.[1]
        : p.match(msgRoute)?.[1];
      if (!id) return bad("NOT_FOUND", 404);
      return await this.exclusive(id, async () => {
        const c = this.load(id);
        if (!c) return bad("NOT_FOUND", 404);
        const session = req.headers.get("X-Desk-Session");
        const holder = who
          ? digest("operator|" + who)
          : session && /^[a-f0-9-]{36}$/.test(session)
            ? digest(session)
            : "";
        const show = () =>
          json(staff ? this.view(c, holder) : this.customerView(c));
        if (!post) return demo ? show() : bad("NOT_FOUND", 404);
        if (demo && !staff && ![undefined, "customer", "resume"].includes(b.op))
          return bad("SIGN_IN", 401);
        const played = !!who && [undefined, "customer"].includes(b.op);
        // Nobody at the desk may answer in a real customer's name.
        if (played && this.channel) return bad("SANDBOX_ONLY", 403);
        const agent = new Agent(c, tms, this.save);
        let reply = "";
        if (demo && b.op === "resume") {
          if (c.phase !== "human") return bad("OWNER_CONFLICT", 409);
          if (c.lease && c.lease.expires > Date.now())
            return bad("ALREADY_ASSIGNED", 409);
          if (await agent.checkActive(tms)) agent.deskAction("release", holder);
        } else if (demo && ["claim", "release"].includes(b.op))
          agent.deskAction(b.op, holder, "", who);
        else if (
          demo &&
          b.op === "reconcile" &&
          c.action &&
          ["pending", "stopped"].includes(c.phase)
        )
          reply = await agent.apply(true);
        else {
          if (
            typeof b.text !== "string" ||
            !b.text.trim() ||
            b.text.length > 1200
          )
            return bad("INVALID_MESSAGE");
          if (demo && b.op === "desk") {
            if (c.phase !== "human") return bad("NOT_ASSIGNED", 409);
            if (
              c.lease &&
              c.lease.expires > Date.now() &&
              c.lease.holder !== holder
            )
              return bad("ALREADY_ASSIGNED", 409);
            if (!(await agent.checkActive(tms))) {
              this.save(c);
              return bad("INACTIVE_SHIPMENT", 409);
            }
            agent.deskAction("desk", holder, b.text, who);
          } else {
            if (played) agent.log("Customer reply typed by the desk · " + who);
            reply = await agent.turn(b.text);
          }
        }
        this.save(c);
        if (demo) this.after(c);
        return demo
          ? show()
          : json({ messages: reply ? [{ text: reply }] : [] });
      });
    } catch (e) {
      if (e instanceof TmsError) return bad(e.code, e.status);
      report("request", e);
      return bad("UNAVAILABLE", 503);
    }
  }
  async alarm() {
    const demo = this.get<boolean>("demo");
    const sealed = this.get<string>("credential");
    if (!demo && (!sealed || Date.now() > Number(this.get("expires")))) {
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.ctx.storage.setAlarm(Date.now() + (demo ? 12000 : 60000));
    const tms = this.client(
      demo ? this.env.TMS_KEY : this.open<string>(sealed),
    );
    for (const row of this.db
      .exec(
        "SELECT id FROM cases WHERE due<=? ORDER BY due LIMIT 20",
        Date.now(),
      )
      .toArray()) {
      const id = String(row.id);
      await this.exclusive(id, async () => {
        const c = this.load(id);
        if (!c) return;
        const agent = new Agent(c, tms, this.save);
        if (c.action && ["pending", "stopped"].includes(c.phase))
          await agent.apply(true);
        else {
          if (!c.reminded) {
            // A chat that came due before the settings changed still waits.
            const open = quietEnd(Date.now(), this.quiet);
            if (open > Date.now()) {
              this.db.exec("UPDATE cases SET due=? WHERE id=?", open, id);
              return;
            }
            try {
              if (!(await agent.checkActive(tms))) {
                this.save(c);
                return;
              }
            } catch {
              this.db.exec(
                "UPDATE cases SET due=? WHERE id=?",
                Date.now() + 60000,
                id,
              );
              return;
            }
          }
          agent.tick(
            Number(this.env.REMINDER_MINUTES) * 60000,
            Number(this.env.HANDOFF_MINUTES) * 60000,
          );
        }
        this.save(c);
        if (demo && c.phase === "stopped") this.after(c);
      }).catch((e) => {
        // One unreadable case must not hold up everyone else's reminders.
        report("alarm case", e);
        this.db.exec(
          "UPDATE cases SET due=? WHERE id=?",
          Date.now() + 600000,
          id,
        );
      });
    }
    if (demo) await this.drain(tms).catch((e) => report("outreach", e));
    if (demo && Date.now() >= Number(this.get("next") || 0)) {
      try {
        await this.feed(tms);
        this.set("problem", null);
        this.set("problemSince", null);
      } catch (e) {
        report("feed", e);
        if (!this.get("problemSince")) this.set("problemSince", Date.now());
        this.set("problem", "Sync paused, retrying");
      }
    }
    if (demo) {
      await this.deliver().catch((e) => report("deliver", e));
      await this.notify().catch((e) => report("alert", e));
      this.db.exec("DELETE FROM inbound WHERE at<?", Date.now() - 604800000);
    }
  }
}
