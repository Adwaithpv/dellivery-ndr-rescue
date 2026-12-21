import { DurableObject } from "cloudflare:workers";
import {
  createHash,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import {
  Agent,
  begin,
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
import { summary, metrics, type Summary } from "./metrics";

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
}
const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const bad = (error: string, status = 400) => json({ error }, status);
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const hook = "/api/eval/conversations";
const msgRoute =
  /^\/api\/eval\/conversations\/([0-9a-f]{64}\.[\da-f-]{36})\/messages$/;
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
      });
    if (!env.VAULT_SECRET) return bad("MISSING_VAULT_SECRET", 503);
    const evaluation = p.startsWith("/api/eval/");
    if (evaluation && (env.EVAL_ENABLED !== "true" || req.method !== "POST"))
      return bad("NOT_FOUND", 404);
    if (!evaluation && !env.TMS_KEY) return bad("MISSING_DEMO_TENANT", 503);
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
      if (Number(req.headers.get("content-length")) > 8192)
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
    } catch {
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
    const publicRow = summary(c);
    const next =
      c.action && ["pending", "stopped"].includes(c.phase) && c.attempts < 4
        ? Date.now() + 60000 * c.attempts
        : c.phase === "waiting"
          ? c.start +
            60000 *
              Number(
                c.reminded
                  ? this.env.HANDOFF_MINUTES
                  : this.env.REMINDER_MINUTES,
              )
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
      this.save(c);
      return c;
    });
  }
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
        // Only checkpoint fields required by begin(). Never persist the raw feed.
        const n = {
          awb,
          ndr_id,
          attempted_at,
          attempt_no: row.attempt_no,
          brand,
          reason_code,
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
  private desk(url: URL) {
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
      .slice(0, 50)
      .replace(/[%]/g, "");
    const where =
      " FROM feed f WHERE NOT EXISTS (SELECT 1 FROM cases c WHERE f.ndr=c.ndr) AND f.item LIKE ?";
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
            "SELECT item" + where + " ORDER BY ts DESC,ndr LIMIT 50 OFFSET ?",
            "%" + q + "%",
            offset,
          )
          .toArray()
          .map((r) => JSON.parse(String(r.item)))
      : [];
    const size = show
      ? this.db.exec("SELECT COUNT(*) AS count" + where, "%" + q + "%").one()
          .count
      : 0;
    return json({
      rows,
      backlog,
      size,
      pilotStart,
      queued: this.db.exec("SELECT count(*) AS n FROM outreach").one().n,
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
    const { action, address, ndr, lease, slotConsent, ...info } = c;
    return {
      ...info,
      resumesOnReply: waitingOnLateReply(c),
      operatorActive: !!lease && lease.expires > Date.now(),
      busyElsewhere:
        !!lease && lease.expires > Date.now() && lease.holder !== holder,
      city: address.city,
      messages: c.messages.map((m) =>
        m.private
          ? {
              ...m,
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
            }
          : m,
      ),
      proposal: action?.kind,
    };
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
      if (demo && p === "/api/desk" && !post) return this.desk(url);
      if (demo && p === "/api/start" && post) {
        if (b.awb && !validAWB(b.awb)) return bad("INVALID_AWB");
        if (
          !b.awb &&
          (!languages.includes(b.lang) || !reasons.includes(b.reason))
        )
          return bad("INVALID_SCENARIO");
        const n = b.awb
          ? await tms.lookup(b.awb)
          : await tms.create(b.reason, b.lang);
        try {
          return json(this.view(await this.launch(tms, n, space, !b.awb)));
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
        const holder =
          session && /^[a-f0-9-]{36}$/.test(session) ? digest(session) : "";
        if (!post)
          return demo ? json(this.view(c, holder)) : bad("NOT_FOUND", 404);
        const agent = new Agent(c, tms, this.save);
        let reply = "";
        if (demo && b.op === "resume") {
          if (c.phase !== "human") return bad("OWNER_CONFLICT", 409);
          if (c.lease && c.lease.expires > Date.now())
            return bad("ALREADY_ASSIGNED", 409);
          if (await agent.checkActive(tms)) agent.deskAction("release", holder);
        } else if (demo && ["claim", "release"].includes(b.op))
          agent.deskAction(b.op, holder);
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
            agent.deskAction("desk", holder, b.text);
          } else reply = await agent.turn(b.text);
        }
        this.save(c);
        return demo
          ? json(this.view(c, holder))
          : json({ messages: reply ? [{ text: reply }] : [] });
      });
    } catch (e) {
      return e instanceof TmsError
        ? bad(e.code, e.status)
        : bad("UNAVAILABLE", 503);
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
      });
    }
    if (demo) await this.drain(tms);
    if (demo && Date.now() >= Number(this.get("next") || 0)) {
      try {
        await this.feed(tms);
        this.set("problem", null);
      } catch {
        this.set("problem", "Sync paused · retrying");
      }
    }
  }
}
