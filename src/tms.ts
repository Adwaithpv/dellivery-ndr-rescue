import type { Clue } from "./clarify";
export const reasons = [
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
] as const;
export type Reason = (typeof reasons)[number];
export const languages = ["en", "hinglish", "hi", "ta"] as const;
export type Language = (typeof languages)[number];
export type Ndr = {
  awb: string;
  ndr_id: string;
  attempted_at: string;
  reason_code: Reason;
  brand: string;
  attempt_no: number;
  customer: { preferred_language: Language | null; phone?: string };
  address: { city: string };
  status?: string;
  courier_remark?: string;
  // Set when the remark was already reduced to a known meaning.
  clue?: Clue;
  contact?: string;
  payment_mode?: string;
  cod_amount?: number;
};
export type Page = { data: Ndr[]; next_page: number | null; total: number };
export type Shipment = {
  status: string;
  address: Record<string, string>;
  payment_mode: string;
  opted_out: boolean;
  next_attempt?: { date: string; slot: string };
  timeline?: { event: string; at: string }[];
};
export type Action =
  "reattempt" | "address_update" | "prepaid" | "rto" | "opt_out";
export type Intent = {
  kind: Action;
  body: Record<string, string>;
  key: string;
  // Local precondition only. Never included in the POST body.
  requirePrepaid?: boolean;
  existingBooking?: { date: string; slot: string };
};
const routes = {
  reattempt: "reattempt",
  address_update: "address",
  prepaid: "payment-mode",
  rto: "rto",
  opt_out: "opt-out",
};
export const events = {
  reattempt: "REATTEMPT_SCHEDULED",
  address_update: "ADDRESS_UPDATED",
  prepaid: "PAYMENT_LINK_SENT",
  rto: "RTO_CONFIRMED",
  opt_out: "CUSTOMER_OPTED_OUT",
};
export function matches(x: Shipment, a: Intent) {
  switch (a.kind) {
    case "reattempt":
      return (
        x.status === events.reattempt &&
        x.next_attempt?.date === a.body.date &&
        x.next_attempt?.slot === a.body.slot
      );
    case "address_update":
      return Object.entries(a.body).every(([k, v]) => x.address?.[k] === v);
    case "prepaid":
      return ["PREPAID_PENDING", "PREPAID"].includes(x.payment_mode);
    case "rto":
      return x.status === events.rto;
    case "opt_out":
      return x.opted_out === true;
  }
}
export class TmsError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
  get transient() {
    return this.status === 429 || this.status >= 500;
  }
}
type Trace = (event: string) => void;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
// One durable object per key. Store the rolling window even when an isolate sleeps.
export type Budget = { times: number[]; until: number };
export class Limiter {
  constructor(
    public state: Budget,
    private save: (b: Budget) => void,
    private now = () => Date.now(),
    private wait = sleep,
  ) {}
  async take() {
    const end = this.now() + 16000;
    for (;;) {
      const t = this.now(),
        b = this.state;
      b.times = b.times.filter((x) => x > t - 60000);
      const delay =
        Math.max(b.until, b.times.length >= 28 ? b.times[0] + 60010 : 0) - t;
      if (delay <= 0) {
        b.times.push(t);
        this.save(b);
        return;
      }
      if (t + delay > end) throw new TmsError(429, "RATE_LIMIT");
      await this.wait(delay);
    }
  }
  pause(seconds: number) {
    this.state.until = Math.max(this.state.until, this.now() + 1000 * seconds);
    this.save(this.state);
  }
}
export class Tms {
  constructor(
    private url: string,
    private token: string,
    private budget: Limiter,
    private http: typeof fetch = fetch.bind(globalThis),
    private wait = sleep,
  ) {}
  private async once<T>(path: string, body?: object, key?: string): Promise<T> {
    await this.budget.take();
    let res: Response, data: any;
    try {
      res = await this.http(this.url + "/v1/" + path, {
        method: body ? "POST" : "GET",
        redirect: "manual",
        headers: {
          Authorization: "Bearer " + this.token,
          "Content-Type": "application/json",
          ...(key ? { "Idempotency-Key": key } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(4800),
      });
      if (res.status === 429) {
        const h = res.headers.get("retry-after") || "2";
        this.budget.pause(
          Math.max(1, Number(h) || (Date.parse(h) - Date.now()) / 1000 || 2),
        );
      }
      data = await res.json().catch(() => null);
    } catch {
      throw new TmsError(503, "NO_RESPONSE");
    }
    if (res.status >= 300 && res.status < 400)
      throw new TmsError(502, "TMS_REDIRECT");
    if (!res.ok) {
      const code = data?.error?.code;
      throw new TmsError(
        res.status,
        /^[A-Z_]{2,32}$/.test(code || "") ? code : "HTTP_" + res.status,
      );
    }
    if (!data) throw new TmsError(502, "EMPTY_RESPONSE");
    return data as T;
  }
  private async retry<T>(fn: () => Promise<T>, trace: Trace = () => {}) {
    for (let n = 0; ; n++) {
      try {
        return await fn();
      } catch (e) {
        if (
          !(e instanceof TmsError) ||
          !e.transient ||
          n >= 2 ||
          e.code === "RATE_LIMIT"
        )
          throw e;
        trace("Retry " + (n + 1) + " · " + e.code);
        await this.wait(300 * 2 ** n + Math.floor(Math.random() * 180));
      }
    }
  }
  page(p: number) {
    return this.retry(() =>
      this.once<Page>("ndr?status=open&page=" + p + "&per_page=50"),
    );
  }
  async lookup(awb: string) {
    const page = await this.retry(() =>
      this.once<Page>("ndr?awb=" + encodeURIComponent(awb)),
    );
    const item = page.data.find((r) => r.awb === awb);
    if (!item) throw new TmsError(404, "UNKNOWN_AWB");
    return item;
  }
  shipment(awb: string) {
    return this.retry(() =>
      this.once<Shipment>("shipments/" + encodeURIComponent(awb)),
    );
  }
  pin(code: string) {
    return this.retry(() =>
      this.once<{ valid: boolean; serviceable: boolean }>(
        "pincodes/" + encodeURIComponent(code),
      ),
    );
  }
  create(reason_code: Reason, language: Language) {
    const id = crypto.randomUUID();
    return this.retry(() =>
      this.once<Ndr>(
        "sandbox/ndr",
        { reason_code, language, customer_name: "Demo Customer" },
        id,
      ),
    );
  }
  async commit(awb: string, a: Intent, trace: Trace, recover = false) {
    const path = "shipments/" + encodeURIComponent(awb);
    let check = recover || a.kind !== "opt_out";
    let attempted = recover;
    const suppressed = (s: Shipment) => {
      if (a.kind !== "opt_out" && s.opted_out)
        throw new TmsError(409, "EXTERNAL_OPT_OUT");
    };
    return this.retry(async () => {
      if (check) {
        const existing = await this.once<Shipment>(path);
        suppressed(existing);
        const booked = a.existingBooking;
        if (
          booked &&
          (a.kind !== "address_update" ||
            existing.status !== events.reattempt ||
            existing.next_attempt?.date !== booked.date ||
            existing.next_attempt?.slot !== booked.slot)
        )
          throw new TmsError(409, "STATE_CONFLICT");
        if (attempted && matches(existing, a)) {
          trace("Verified from shipment after uncertain response");
          return existing;
        }
        if (
          a.kind !== "opt_out" &&
          ((!booked && existing.status !== "NDR") || matches(existing, a))
        )
          throw new TmsError(409, "STATE_CONFLICT");
        if (
          a.kind === "reattempt" &&
          (existing.payment_mode === "PREPAID_PENDING" ||
            (a.requirePrepaid && existing.payment_mode !== "PREPAID"))
        )
          throw new TmsError(409, "PAYMENT_PENDING");
      }
      check = true;
      attempted = true;
      const res = await this.once<Shipment>(
        path + "/" + routes[a.kind],
        a.body,
        a.key,
      );
      suppressed(res);
      if (!matches(res, a)) throw new TmsError(502, "UNVERIFIED");
      return res;
    }, trace).catch(async (error) => {
      // The last permitted POST can lose its response as well. Do one final
      // read before the caller puts the intent on the durable retry queue.
      if (attempted && error instanceof TmsError && error.status >= 500) {
        const receipt = await this.once<Shipment>(path);
        suppressed(receipt);
        if (matches(receipt, a)) {
          trace("Verified on final shipment read");
          return receipt;
        }
      }
      throw error;
    });
  }
}
