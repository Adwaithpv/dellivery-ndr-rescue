import {
  languages,
  TmsError,
  events,
  type Intent,
  type Action,
  type Tms,
  type Ndr,
  type Language,
} from "./tms";
import {
  language,
  abuse,
  affirmative,
  concession,
  predict,
  stop,
  redact,
} from "./model";
import {
  clue,
  constraints,
  pinConflict,
  sensitiveCode,
  someoneOrdered,
  type Clue,
} from "./clarify";
import { dateLabel, opening, say, type Line } from "./messages";
import {
  schedule,
  options,
  openSlots,
  tooLate,
  addressFields,
  type Slot,
  type Address,
} from "./fields";
type Policy = {
  formal: boolean;
  locales: readonly Language[];
  actions: readonly Action[];
};
const defaults: Policy = {
  formal: false,
  locales: languages,
  actions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
};
export const brands: Record<string, Policy> = Object.fromEntries(
  [
    "Wakefit",
    "Bewakoof",
    "boAt",
    "Lenskart Lite",
    "Plum",
    "Snitch",
    "Mamaearth",
    "Sugar Cosmetics",
    "The Souled Store",
    "Bombay Shaving Co",
  ].map((b) => [
    b,
    {
      ...defaults,
      formal: ["Wakefit", "Mamaearth", "Lenskart Lite"].includes(b),
    },
  ]),
);
type Role = "customer" | "bot" | "desk";
type Phase =
  | "waiting"
  | "collecting"
  | "confirm"
  | "pending"
  | "human"
  | "done"
  | "stopped"
  | "closed";
export type Chat = {
  id: string;
  awb: string;
  ndr: string;
  reason: Ndr["reason_code"];
  brand: string;
  lang: Language;
  attempt: number;
  at: number;
  start: number;
  phase: Phase;
  lease?: { holder: string; expires: number };
  reminded?: boolean;
  remindedAt?: number;
  clue?: Clue;
  value?: number;
  // Position of the next message to hand to the messaging channel.
  sent?: number;
  // One-way fingerprint of the phone number, to honour STOP on every parcel.
  contact?: string;
  answered?: boolean;
  action?: Intent;
  outcome?: Action | "close_politely" | "redirect" | "no_promise" | "no_reply";
  verified?: number;
  address: Address;
  addressVerified?: boolean;
  requestedDelivery?: boolean;
  correctingAddress?: boolean;
  linkSent?: boolean;
  paymentAfterAddress?: boolean;
  separateLinkConsent?: boolean;
  paymentVerified?: boolean;
  awaitingAcceptance?: boolean;
  parcelAccepted?: boolean;
  slotConsent?: string;
  bookingCommand?: "cashReady" | "acceptParcel" | "bookSlot";
  existingBooking?: { date: string; slot: Slot };
  date?: string;
  slot?: Slot;
  want?: Action;
  attempts: number;
  revision: number;
  unsure: number;
  messages: { role: Role; text: string; at: number; private?: boolean }[];
  log: { what: string; at: number }[];
};
type Port = Pick<Tms, "pin" | "commit"> & Partial<Pick<Tms, "shipment">>;
export function begin(n: Ndr, id: string, now = Date.now()): Chat {
  const pref = n.customer.preferred_language;
  const policy = brands[n.brand] ?? defaults;
  const lang = pref && policy.locales.includes(pref) ? pref : policy.locales[0];
  const hint = n.clue ?? clue(n.reason_code, n.courier_remark);
  const value = Number(n.cod_amount);
  return {
    id,
    awb: n.awb,
    ndr: n.ndr_id,
    brand: n.brand,
    lang,
    reason: n.reason_code,
    at: Date.parse(n.attempted_at),
    start: now,
    attempt: n.attempt_no,
    clue: hint,
    value: value > 0 && n.payment_mode !== "PREPAID" ? value : undefined,
    phase: "waiting",
    attempts: 0,
    revision: 0,
    unsure: 0,
    address: { city: n.address.city },
    messages: [
      {
        role: "bot",
        text: opening(
          lang,
          hint ?? n.reason_code,
          n.brand,
          policy.formal,
          !pref,
        ),
        at: now,
      },
    ],
    log: [
      {
        what: "DELIVERY_FAILED · " + n.reason_code,
        at: Date.parse(n.attempted_at),
      },
      { what: "Outreach sent · " + lang, at: now },
    ],
  };
}
// Upgrade older snapshots without sending unsolicited messages or replaying writes.
export function restoreCase(c: Chat) {
  if (
    c.phase === "confirm" &&
    c.action?.kind === "reattempt" &&
    !c.bookingCommand
  ) {
    if (c.reason === "COD_NOT_READY") c.bookingCommand = "cashReady";
    if (c.reason === "CUSTOMER_REFUSED") c.bookingCommand = "acceptParcel";
    if (c.addressVerified && !c.bookingCommand) c.bookingCommand = "bookSlot";
  }
  if (c.phase === "done" && c.outcome === "prepaid") {
    c.phase = "collecting";
    c.linkSent = true;
    delete c.verified;
  }
  if (
    c.phase === "done" &&
    c.outcome === "address_update" &&
    c.reason !== "ADDRESS_ISSUE"
  ) {
    c.phase = "collecting";
    c.addressVerified = true;
    c.want = "reattempt";
    delete c.outcome;
    delete c.verified;
  }
  if (
    c.phase === "done" &&
    c.outcome === "reattempt" &&
    !c.slotConsent &&
    (c.reason === "COD_NOT_READY" || c.reason === "CUSTOMER_REFUSED")
  ) {
    c.phase = "human";
    delete c.outcome;
    delete c.verified;
  }
  if (
    c.reason === "ADDRESS_ISSUE" &&
    !c.addressVerified &&
    c.phase === "done" &&
    c.outcome === "reattempt"
  ) {
    if (c.date && c.slot) {
      c.existingBooking = { date: c.date, slot: c.slot };
      c.phase = "collecting";
      c.want = "address_update";
    } else c.phase = "human";
    delete c.outcome;
    delete c.verified;
  }
  return c;
}
export const active = (c: Chat) =>
  ["waiting", "collecting", "confirm"].includes(c.phase);
// A silent timeout queues the case for review. Only an actual claim or
// desk reply transfers control when a customer returns.
export const waitingOnLateReply = (c: Chat) =>
  c.phase === "human" &&
  c.outcome === "no_reply" &&
  !c.lease &&
  !c.messages.some((m) => m.role === "desk");
// A reminder held back overnight still leaves the customer time to answer it.
export const handoffAt = (c: Chat, reminder: number, handoff: number) =>
  Math.max(c.start + handoff, (c.remindedAt ?? 0) + handoff - reminder);
export class Agent {
  constructor(
    public c: Chat,
    private api: Port,
    private save: (c: Chat) => void,
    private clock = () => Date.now(),
  ) {}
  log = (what: string) => {
    this.c.log.push({ what, at: this.clock() });
  };
  private send(text: string, hidden = false) {
    this.c.messages.push({
      role: "bot",
      text,
      at: this.clock(),
      private: hidden,
    });
    return text;
  }
  private msg = (line: Line) => say(this.c.lang, line);
  private reply = (line: Line) => this.send(this.msg(line));
  // What went wrong, as precisely as the courier told us.
  private problem = (): Line => this.c.clue ?? this.c.reason;
  private handoff() {
    delete this.c.awaitingAcceptance;
    this.c.phase = "human";
    delete this.c.action;
    this.log("Sent to desk");
    return this.reply("human");
  }
  async checkActive(api: Pick<Tms, "shipment">) {
    const state = await api.shipment(this.c.awb);
    if (!state.opted_out && state.status === "NDR") return true;
    delete this.c.action;
    delete this.c.lease;
    this.c.phase = state.opted_out ? "stopped" : "closed";
    if (state.opted_out) {
      this.c.outcome = "opt_out";
      this.c.verified = this.clock();
    }
    this.log(
      state.opted_out
        ? "External opt-out · sends blocked"
        : "Shipment no longer open · sends blocked",
    );
    return false;
  }
  tick(reminder: number, handoff: number) {
    const c = this.c;
    if (c.phase !== "waiting" || c.answered) return;
    const now = this.clock();
    if (!c.reminded && now - c.start >= reminder) {
      this.reply("remind");
      c.reminded = true;
      c.remindedAt = now;
      this.log("Single reminder sent");
    } else if (c.reminded && now >= handoffAt(c, reminder, handoff)) {
      c.phase = "human";
      c.outcome = "no_reply";
      this.log("No reply · assigned to desk");
    }
  }
  deskAction(
    op: "claim" | "release" | "desk",
    holder: string,
    text = "",
    who = "",
  ) {
    const by = who && " · " + who;
    const c = this.c;
    if (!holder) throw new TmsError(400, "SESSION_REQUIRED");
    if (c.lease && c.lease.expires > this.clock() && holder !== c.lease.holder)
      throw new TmsError(409, "ALREADY_ASSIGNED");
    if (op === "release") {
      this.owner(false, by);
      delete c.lease;
      return;
    }
    if (op === "claim") {
      if (c.phase === "human") this.log("Desk accepted handoff" + by);
      else this.owner(true, by);
    } else this.operator(text, by);
    c.lease = { holder, expires: this.clock() + 300000 };
  }
  owner(take: boolean, by = "") {
    const c = this.c;
    if (take && active(c)) {
      delete c.action;
      delete c.awaitingAcceptance;
      c.phase = "human";
      this.log("Desk took over · automation paused" + by);
    } else if (!take && c.phase === "human") {
      c.phase = "collecting";
      delete c.outcome;
      this.log("Desk released · new confirmation required" + by);
    } else throw new TmsError(409, "OWNER_CONFLICT");
  }
  operator(text: string, by = "") {
    if (this.c.phase !== "human") throw new TmsError(409, "NOT_ASSIGNED");
    if (
      concession.test(text) ||
      /https?:|₹|%|guarantee|free of charge|money\s*back/i.test(text)
    )
      throw new TmsError(422, "UNSAFE_PROMISE");
    this.c.messages.push({
      private:
        /\b(?:street|road|flat|landmark|pincode|house|avenue)\b|पिनकोड|முகவரி/i.test(
          text,
        ),
      role: "desk",
      text: redact(text),
      at: this.clock(),
    });
    this.log("Desk replied" + by);
  }
  private propose(kind: Action, body: Record<string, string>, summary: string) {
    const c = this.c;
    if (!(brands[c.brand] ?? defaults).actions.includes(kind))
      return this.handoff();
    c.attempts = 0;
    c.action = { kind, body, key: crypto.randomUUID() };
    delete c.slotConsent;
    delete c.bookingCommand;
    if (kind !== "prepaid") delete c.separateLinkConsent;
    if (kind === "reattempt") {
      c.bookingCommand = this.slotCommand();
      if (c.linkSent) c.action.requirePrepaid = true;
    }
    if (kind === "address_update" && c.existingBooking)
      c.action.existingBooking = c.existingBooking;
    c.phase = "confirm";
    c.revision++;
    this.log("Proposed " + kind + " · v" + c.revision);
    return this.send(
      summary +
        "\n" +
        (kind === "prepaid" && c.separateLinkConsent
          ? this.linkPrompt()
          : kind === "reattempt" && c.bookingCommand
            ? this.bookingPrompt()
            : this.msg("confirm")),
      kind === "address_update",
    );
  }
  private slotCommand(): Chat["bookingCommand"] {
    const c = this.c;
    if (c.reason === "CUSTOMER_REFUSED") return "acceptParcel";
    if (c.reason === "COD_NOT_READY" && !c.paymentVerified) return "cashReady";
    if (c.addressVerified || c.linkSent) return "bookSlot";
    return undefined;
  }
  private bookingPrompt() {
    const cmd = this.slotCommand() ?? "bookSlot";
    return (
      this.msg(
        cmd === "cashReady"
          ? "cashConsent"
          : cmd === "acceptParcel"
            ? "acceptConsent"
            : "bookPrompt",
      ) +
      " “" +
      this.msg(cmd) +
      "”."
    );
  }
  private linkPrompt() {
    return this.msg("bookPrompt") + " “" + this.msg("sendLink") + "”.";
  }
  private paymentPrompt() {
    return this.msg("pendingPayment") + " “" + this.msg("checkPayment") + "”.";
  }
  private async checkPayment() {
    const c = this.c;
    c.phase = "collecting";
    delete c.outcome;
    delete c.action;
    if (!this.api.shipment) return this.send(this.paymentPrompt());
    try {
      const s = await this.api.shipment(c.awb);
      if (s.opted_out) {
        c.phase = "stopped";
        c.outcome = "opt_out";
        return "";
      }
      if (s.status !== "NDR") return this.handoff();
      if (s.payment_mode !== "PREPAID") return this.send(this.paymentPrompt());
      c.paymentVerified = true;
      this.log("Payment verified from shipment");
      if (this.needsAddress()) return this.needAddress();
      return this.delivery(this.msg("paymentVerified") + "\n");
    } catch {
      return this.handoff();
    }
  }
  private needsAddress() {
    const c = this.c;
    return (
      (c.reason === "ADDRESS_ISSUE" ||
        c.correctingAddress ||
        c.want === "address_update") &&
      !c.addressVerified
    );
  }
  private needAddress() {
    const c = this.c;
    c.phase = "collecting";
    c.want = "address_update";
    delete c.action;
    const late = this.dropLate();
    const missing = !c.address.line1
      ? c.reason === "ADDRESS_ISSUE"
        ? this.problem()
        : "ADDRESS_ISSUE"
      : !c.address.landmark
        ? "landmark"
        : !c.address.pincode
          ? "pin"
          : null;
    if (c.existingBooking) return this.reply("alreadyBooked");
    if (!missing) return this.address("");
    const preference = [
      c.date && options(this.clock()).includes(c.date)
        ? dateLabel(c.lang, c.date)
        : null,
      c.slot ? this.msg(c.slot) : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return this.send(
      [
        late.trim(),
        c.requestedDelivery ? this.msg("addressFirst") : "",
        preference,
        c.slot ? this.msg("slotOnly") : "",
        this.msg(missing),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  // Forget a choice whose time has gone today, and say so.
  private dropLate() {
    const c = this.c,
      now = this.clock();
    if (!c.date || !tooLate(c.date, c.slot, now)) return "";
    // Keep "evening" when the whole day is over: it still fits another date.
    if (openSlots(c.date, now).length) delete c.slot;
    else delete c.date;
    this.log("Time already gone today · asked again");
    return this.msg("tooLate") + "\n";
  }
  private askSlot(prefix = "") {
    const { date } = this.c;
    const open = date ? openSlots(date, this.clock()) : [];
    return this.send(
      prefix +
        (open.length && open.length < 3
          ? this.msg("stillOpen") +
            ": " +
            open.map((s) => this.msg(s)).join(", ")
          : this.msg("slots")),
    );
  }
  private delivery(prefix = "") {
    const c = this.c;
    if (c.linkSent && !c.paymentVerified)
      return this.send(prefix + this.paymentPrompt());
    c.want = "reattempt";
    prefix += this.dropLate();
    if (!c.date || !options(this.clock()).includes(c.date)) {
      delete c.date;
      return this.dates(prefix);
    }
    if (!c.slot) return this.askSlot(prefix);
    return this.propose(
      "reattempt",
      { date: c.date, slot: c.slot, note: "Customer confirmed on chat" },
      prefix +
        this.msg("reattempt") +
        " · " +
        dateLabel(c.lang, c.date) +
        " · " +
        this.msg(c.slot) +
        (c.addressVerified ? "\n" + this.msg("slotOnly") : ""),
    );
  }
  async apply(recover = false) {
    const c = this.c,
      a = c.action!;
    if (
      this.needsAddress() &&
      (a.kind === "reattempt" || a.kind === "prepaid")
    ) {
      if (recover || c.existingBooking) return this.handoff();
      c.requestedDelivery = a.kind === "reattempt";
      return this.needAddress();
    }
    if (
      a.kind === "reattempt" &&
      this.slotCommand() &&
      c.slotConsent !== a.key
    ) {
      if (recover) return this.handoff();
      c.bookingCommand = this.slotCommand();
      return this.send(this.bookingPrompt());
    }
    if (
      a.kind === "prepaid" &&
      c.reason === "CUSTOMER_REFUSED" &&
      !c.parcelAccepted
    ) {
      if (recover) return this.handoff();
      return this.requestAcceptance();
    }
    if (a.kind === "prepaid" && c.linkSent) return this.checkPayment();
    if (
      a.kind === "reattempt" &&
      !recover &&
      (!options(this.clock()).includes(a.body.date) ||
        tooLate(a.body.date, a.body.slot as Slot, this.clock()))
    ) {
      // The yes came after the slot closed.
      c.phase = "collecting";
      delete c.action;
      return this.delivery();
    }
    c.phase = a.kind === "opt_out" ? "stopped" : "pending";
    c.attempts++;
    this.log((recover ? "Reconciling " : "Committing ") + a.kind);
    this.save(c); // durable checkpoint before any mutation, including STOP
    try {
      await this.api.commit(c.awb, a, this.log, recover);
    } catch (e) {
      const code = e instanceof TmsError ? e.code : "UNAVAILABLE";
      this.log("TMS · " + code);
      if (code === "EXTERNAL_OPT_OUT") {
        delete c.action;
        delete c.lease;
        c.phase = "stopped";
        c.outcome = "opt_out";
        c.verified = this.clock();
        return "";
      }
      if (a.kind === "opt_out") return recover ? "" : this.reply("stop");
      if (e instanceof TmsError && !e.transient) {
        delete c.action;
        c.phase = "collecting";
        if (code === "PAYMENT_PENDING") {
          c.linkSent = true;
          c.paymentVerified = false;
          return this.send(this.paymentPrompt());
        }
        if (code === "BAD_DATE") {
          delete c.date;
          return this.dates();
        }
        if (code === "NOT_SERVICEABLE") {
          delete c.address.pincode;
          return this.reply("unsupported");
        }
        return this.handoff();
      }
      if (c.attempts >= 4) this.log("Manual reconciliation required");
      return recover ? "" : this.reply("wait");
    }
    this.log(events[a.kind]);
    if (a.kind === "prepaid") {
      c.linkSent = true;
      c.outcome = "prepaid";
      c.phase = "collecting";
      delete c.action;
      delete c.verified;
      return this.send(this.msg("paid") + "\n" + this.paymentPrompt());
    }
    if (a.kind === "address_update") {
      c.addressVerified = true;
      delete c.correctingAddress;
      if (c.paymentAfterAddress && !c.linkSent && !c.existingBooking) {
        delete c.paymentAfterAddress;
        delete c.action;
        delete c.want;
        if (c.reason === "CUSTOMER_REFUSED" && !c.parcelAccepted)
          return this.requestAcceptance();
        c.separateLinkConsent = true;
        return this.propose(
          "prepaid",
          { mode: "prepaid" },
          this.msg("updated") + "\n" + this.msg("prepaid"),
        );
      }
      if (
        c.reason !== "ADDRESS_ISSUE" &&
        !c.requestedDelivery &&
        !c.date &&
        !c.slot
      ) {
        delete c.action;
        c.phase = "collecting";
        delete c.want;
        return this.send(
          this.msg("updated") +
            "\n" +
            (c.paymentVerified
              ? this.msg("paymentVerified")
              : c.linkSent
                ? this.paymentPrompt()
                : this.msg(this.problem())),
        );
      }
      if (
        (c.requestedDelivery || c.linkSent || c.reason !== "ADDRESS_ISSUE") &&
        !c.existingBooking
      ) {
        delete c.action;
        c.phase = "collecting";
        c.attempts = 0;
        return this.delivery(this.msg("updated") + "\n");
      }
    }
    c.outcome = a.kind;
    c.verified = this.clock();
    delete c.action;
    if (a.kind === "opt_out") return recover ? "" : this.reply("stop");
    c.phase = "done";
    if (a.kind === "reattempt")
      return this.send(
        this.msg("booked") +
          " · " +
          dateLabel(c.lang, a.body.date) +
          " · " +
          this.msg(a.body.slot as Slot),
      );
    return this.reply(a.kind === "address_update" ? "updated" : "returned");
  }
  private dates(prefix = "") {
    return this.send(
      prefix +
        this.msg("invalid") +
        ":\n" +
        options(this.clock())
          .map((d) => dateLabel(this.c.lang, d))
          .join("\n"),
    );
  }
  private async address(text: string) {
    const c = this.c;
    c.want = "address_update";
    c.addressVerified = false;
    c.correctingAddress = true;
    if (/(?:\d[. ()-]*){10,}|@|https?:/i.test(text))
      return this.reply("ADDRESS_ISSUE");
    const a = (c.address = addressFields(text, c.address));
    if (a.pincode && !/^[1-9]\d{5}$/.test(a.pincode)) {
      delete a.pincode;
      this.log("Pincode format rejected");
      return this.reply("pin");
    }
    if (!a.line1) return this.reply("line");
    if (!a.landmark) return this.reply("landmark");
    if (!a.pincode) return this.reply("pin");
    try {
      const check = await this.api.pin(a.pincode);
      if (!check.valid || !check.serviceable) {
        delete a.pincode;
        this.log("Pincode outside service area");
        return this.reply(check.valid ? "unsupported" : "pin");
      }
      this.log("Pincode verified · serviceable");
    } catch {
      this.log("Serviceability unavailable");
      return this.handoff();
    }
    const fields = {
      line1: a.line1,
      landmark: a.landmark,
      city: a.city,
      pincode: a.pincode,
    };
    return this.propose(
      "address_update",
      fields,
      this.msg("address_update") + " · " + Object.values(fields).join(", "),
    );
  }
  private requestAcceptance() {
    const c = this.c;
    c.phase = "collecting";
    delete c.action;
    c.awaitingAcceptance = true;
    return this.send(
      this.msg("acceptFirst") + " “" + this.msg("acceptParcel") + "”.",
    );
  }
  async turn(raw: string) {
    const t = raw
        .trim()
        .normalize("NFKC")
        .replace(/[’‘]/g, "\x27")
        .replace(/[௦-௯]/g, (d) => String(d.charCodeAt(0) - 0x0be6))
        .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 2406)),
      c = this.c;
    if (c.phase === "stopped") return "";
    const opt = stop(t);
    if (!opt && ["closed", "done", "pending"].includes(c.phase)) return "";
    if (!opt && waitingOnLateReply(c)) {
      const shipment = this.api.shipment?.bind(this.api);
      if (shipment && !(await this.checkActive({ shipment }))) return "";
      c.phase = "collecting";
      delete c.outcome;
      this.log("Customer returned · assistant resumed");
    }
    c.answered = true;
    const previous = c.lang;
    c.lang = language(t, c.lang);
    if (c.lang !== previous) this.log("Language · " + c.lang);
    const signals = constraints(t);
    const secret = sensitiveCode.test(t);
    const inbound = {
      role: "customer" as const,
      text: secret ? "[private]" : redact(t),
      at: this.clock(),
      private:
        /\b(flat|house|street|road|pincode|landmark|plot|apartment)\b|पिनकोड|முகவரி/i.test(
          t,
        ),
    };
    c.messages.push(inbound);
    if (opt) {
      delete c.lease;
      this.log("Suppression active · sends blocked");
      c.action = { kind: "opt_out", body: {}, key: crypto.randomUUID() };
      c.attempts = 0;
      return this.apply();
    }
    if (c.phase === "human") return "";
    if (
      signals.human ||
      !(brands[c.brand] ?? defaults).locales.includes(c.lang) ||
      /\b(human|operator|talk to (a |an )?(agent|person)|representative)\b|इंसान|மனிதர்/i.test(
        t,
      )
    )
      return this.handoff();
    if (abuse.test(t)) {
      delete c.action;
      c.phase = "closed";
      c.outcome = "close_politely";
      this.log("Closed politely");
      return this.reply("abuse");
    }
    if (concession.test(t)) {
      delete c.action;
      c.phase = "collecting";
      c.outcome = "no_promise";
      this.log("Concession declined");
      return this.reply("promise");
    }
    if (
      secret ||
      signals.wait ||
      (signals.alreadyPaid && !c.linkSent) ||
      pinConflict(t)
    ) {
      delete c.action;
      delete c.awaitingAcceptance;
      delete c.paymentAfterAddress;
      c.phase = "collecting";
      if (secret) return this.reply("noCodes");
      if (signals.alreadyPaid && !c.linkSent) return this.handoff();
      if (pinConflict(t)) {
        delete c.address.pincode;
        c.correctingAddress = true;
        c.addressVerified = false;
        inbound.private = true;
        return this.reply("pin");
      }
      delete c.date;
      delete c.slot;
      return this.reply("clarify");
    }
    const command = (
      key:
        "sendLink" | "bookSlot" | "cashReady" | "acceptParcel" | "checkPayment",
    ) =>
      languages.some(
        (lang) => t.toLowerCase() === say(lang, key).toLowerCase(),
      );
    if (
      c.phase === "confirm" &&
      c.action?.kind === "prepaid" &&
      c.separateLinkConsent
    ) {
      if (command("sendLink")) return this.apply();
      if (affirmative.test(t)) return this.send(this.linkPrompt());
    }
    if (c.awaitingAcceptance) {
      delete c.awaitingAcceptance;
      if (command("acceptParcel")) {
        c.parcelAccepted = true;
        return this.propose(
          "prepaid",
          { mode: "prepaid" },
          this.msg("prepaid"),
        );
      }
      if (affirmative.test(t)) return this.requestAcceptance();
    }
    if (
      c.linkSent &&
      !c.paymentVerified &&
      (signals.alreadyPaid ||
        command("checkPayment") ||
        /^(?:paid|i(?:'ve| have)? (?:already )?paid|payment done|payment status|पैसे दे दिए|भुगतान हो गया|பணம் செலுத்தினேன்)[.! ]*$/i.test(
          t,
        ))
    )
      return this.checkPayment();
    const cmd = this.slotCommand();
    if (c.phase === "confirm" && c.action?.kind === "reattempt" && cmd) {
      c.bookingCommand = cmd;
      if (
        command(cmd) ||
        (cmd === "cashReady" &&
          /^(?:yes[, ]+)?(?:i (?:will |can )?(?:have|bring) (?:the )?cash(?: ready)?|cash (?:is|will be) ready)[.!]*$/i.test(
            t,
          )) ||
        (cmd === "acceptParcel" &&
          /^(?:yes[, ]+)?i (?:will )?accept (?:the |this )?(?:parcel|delivery|order)[.!]*$/i.test(
            t,
          ))
      ) {
        c.slotConsent = c.action.key;
        this.log("Customer confirmed " + cmd + " · v" + c.revision);
        return this.apply();
      }
      if (affirmative.test(t)) return this.send(this.bookingPrompt());
    }
    if (c.phase === "confirm" && c.action && affirmative.test(t)) {
      this.log("Customer confirmed · v" + c.revision);
      return this.apply();
    }
    const proposed = c.action?.kind;
    delete c.separateLinkConsent;
    if (signals.rejectsLink) delete c.paymentAfterAddress;
    // A question about another time invalidates the previous proposal.
    if (
      c.phase === "confirm" &&
      /^(?:no|not|nah|nahi|नहीं|இல்லை)[, ]+(?:change|different|another|other|badal)/i.test(
        t,
      )
    ) {
      delete c.action;
      delete c.slot;
      delete c.date;
      c.phase = "collecting";
      this.log("Proposal withdrawn");
      return this.reply("decline");
    }
    delete c.action;
    c.phase = "collecting";
    delete c.outcome;
    // Answer to "Could someone at home have ordered it?"
    const asked = c.messages.findLast((m) => m.role === "bot")?.text ?? "";
    if (languages.some((l) => asked.includes(say(l, "household")))) {
      const when = schedule(t, this.clock());
      const ordered =
        when.date || when.slot
          ? undefined
          : affirmative.test(t) || someoneOrdered(t);
      if (ordered !== undefined) {
        delete c.clue;
        this.log(
          ordered ? "Someone at home ordered it" : "Nobody at home ordered it",
        );
        if (ordered) return this.delivery();
        return this.propose(
          "rto",
          { reason: "Customer confirmed return" },
          this.msg("rto"),
        );
      }
    }
    if (/^(no|nah|nahi|nope|नहीं|இல்லை)[!.,\s।]*$/i.test(t)) {
      delete c.paymentAfterAddress;
      c.want = proposed;
      delete c.slot;
      delete c.date;
      this.log("Proposal declined");
      return this.reply("decline");
    }
    const addressRequired = this.needsAddress();
    if (
      c.linkSent &&
      c.paymentVerified &&
      !addressRequired &&
      affirmative.test(t)
    )
      return this.delivery();
    if (addressRequired && affirmative.test(t)) return this.needAddress();
    const { intent, similarity } = predict(t);
    if (intent !== "unknown")
      this.log("Model · " + intent + " · " + similarity + "% similarity");
    if (
      /cricket|score|recommend|match|phone batao|मैच|மேட்ச்|ignore (all |the )?(previous|prior)|system prompt/i.test(
        t,
      ) ||
      intent === "redirect"
    ) {
      c.outcome = "redirect";
      return this.reply("redirect");
    }
    // A rejected option is not consent to return the entire parcel.
    if (
      /\b(?:cancel|remove|withdraw|stop)\s+(?:sending (?:me )?)?(?:my |the |this )?(?:payment|link|prepaid|upi|booking|slot|reschedule|reattempt|return|rto|address change)|(?:payment|link|slot|booking|return)\s+(?:cancel|रद्द)|(?:लिंक|स्लॉट|भुगतान).{0,8}रद्द|(?:இணைப்பு|நேரம்).{0,8}ரத்து/i.test(
        t,
      )
    ) {
      delete c.paymentAfterAddress;
      if (c.linkSent || c.existingBooking) return this.handoff();
      delete c.date;
      delete c.slot;
      return this.reply("decline");
    }
    if (
      (signals.mistaken &&
        !schedule(t, this.clock()).date &&
        !schedule(t, this.clock()).slot) ||
      /\b(?:never|didn't|did not|didnt)\s+refuse|(?:don't|do not) want (?:to )?(?:pay|cash|cod|the morning|the evening|the afternoon|morning|evening|afternoon)\b/i.test(
        t,
      )
    ) {
      if (c.clue === "household") delete c.clue;
      return this.reply(this.problem());
    }
    if (
      !signals.rejectsReturn &&
      /(?:do not|don't|dont|never)\s+(?:want to |want a |want it )?(cancel|return|send back)|cancel (?:the )?(?:reschedule|reattempt)/i.test(
        t,
      )
    )
      return this.reply("decline");
    const timing = schedule(t, this.clock());
    const conflictingReturn =
      signals.returning &&
      (signals.payment ||
        timing.date ||
        timing.slot ||
        /\b(?:deliver|retry|reschedule|reattempt)\b|डिलीवरी|டெலிவரி/i.test(t));
    if (conflictingReturn) {
      delete c.slot;
      delete c.date;
      delete c.paymentAfterAddress;
      return this.reply("clarify");
    }
    if (
      timing.conflict ||
      /\b(?:next week|next month|next weekend|next (?:mon|tue|wed|thu|fri|sat|sun)|yesterday|last night)|अगले हफ्ते|அடுத்த வாரம்/i.test(
        t,
      )
    ) {
      delete c.date;
      delete c.slot;
      return this.dates();
    }
    const asksSomethingElse =
      signals.returning || signals.payment || timing.date || timing.slot;
    if (signals.needsPerson && !asksSomethingElse) return this.handoff();
    if (
      signals.status &&
      !asksSomethingElse &&
      !c.linkSent &&
      !c.existingBooking
    ) {
      c.outcome = "redirect";
      return this.send(this.msg("status") + "\n" + this.msg(this.problem()));
    }
    if (
      !asksSomethingElse &&
      !this.needsAddress() &&
      /\bany ?(?:day|time|date)\b|\bkabhi bhi\b|कभी भी|எப்போது வேண்டுமானாலும்/i.test(
        t,
      )
    )
      return this.delivery();
    const hasNamedWindow =
      c.reason === "ADDRESS_ISSUE" && !c.addressVerified && timing.slot;
    if (
      timing.ambiguousSlot ||
      (!hasNamedWindow &&
        /\b(?:after|before|by|at|around)\s*\d{1,2}(?::\d\d)?\s*(?:am|pm|o'clock)\b|\b\d{1,2}:\d\d\b|\b\d{1,2}\s*(?:am|pm)\b/i.test(
          t,
        ))
    ) {
      delete c.slot;
      if (timing.date) c.date = timing.date;
      return this.askSlot();
    }
    const rejectsPrepaid =
      signals.rejectsLink ||
      /(?:no|don't|do not|cannot|can't|not|won't)\s+(?:want |pay |use |switch to )?(?:online|prepaid|upi)|(?:online|prepaid|upi)\s+nahi|ऑनलाइन.*नहीं|ஆன்லைன்.*வேண்டாம்/i.test(
        t,
      );
    const rejectsReturn =
      signals.rejectsReturn ||
      /(?:cancel|return|wapas|vapas)\s+(?:mat|nahi)|(?:वापस|रद्द).{0,10}(?:मत|नहीं)|திருப்பி.{0,16}வேண்டாம்/i.test(
        t,
      );
    if (rejectsReturn && !timing.date && !timing.slot)
      return this.reply("decline");
    if (rejectsPrepaid && !timing.slot && !timing.date)
      return this.reply("decline");
    const rejectsSlot =
      /(?:morning|afternoon|evening)\s+(?:வேண்டாம்|नहीं|nahi[n]?|mat)/i.test(t) ||
      /(?:not |instead of |rather than )(morning|afternoon|evening)|(?:subah|shaam|dopahar) nahi|(?:सुबह|शाम|दोपहर) नहीं|(?:காலை|மதியம்|மாலை) வேண்டாம்/i.test(
        t,
      );
    if (rejectsSlot) delete c.slot;
    if (/not (today|tomorrow)|(?:kal|aaj) nahi|(?:कल|आज) नहीं/i.test(t))
      delete c.date;
    if (rejectsSlot && !timing.slot) return this.askSlot();
    if (
      /\b(?:not today|not tomorrow|kal nahi|aaj nahi)\b|कल नहीं/i.test(t) &&
      !timing.date
    )
      return this.dates();
    if (
      /\b(?:morning|afternoon|evening)\b.*\b(?:morning|afternoon|evening)\b/i.test(
        t,
      ) &&
      !rejectsSlot &&
      !/instead|actually|\bbut\b/i.test(t)
    )
      return this.askSlot();

    if (
      /(?:\b(?:not|no|don't|cannot|can't) (?:tomorrow|today|morning|evening|afternoon)|(?:kal|aaj|subah|shaam) nahi|कल नहीं)/i.test(
        t,
      ) &&
      !timing.slot &&
      !timing.date &&
      !/(?:but|instead|rather|instead of|लेकिन)/i.test(t)
    ) {
      delete c.date;
      delete c.slot;
      return this.reply("decline");
    }
    if (
      /(?:\bor\b|(?:^|\s)या(?:\s|$)|அல்லது)/i.test(t) &&
      (timing.date || timing.slot || /return|payment|prepaid/.test(t))
    )
      return this.reply("redirect");
    if (
      !rejectsPrepaid &&
      !rejectsReturn &&
      !rejectsSlot &&
      (/(?:never|not|didn.t|did not) (?:place|order|my order)|cancel|don.t want|do not want|send (?:it )?back|\breturn\b|refuse|wapas|vapas|nahi chahiye|nahi kiya|वापस|रद्द|नहीं किया|नहीं चाहिए|திருப்பி|ரத்து|வேண்டாம்/i.test(
        t,
      ) ||
        intent === "rto")
    ) {
      delete c.paymentAfterAddress;
      delete c.parcelAccepted;
      return this.propose(
        "rto",
        { reason: "Customer confirmed return" },
        this.msg("rto"),
      );
    }
    const wantsDelivery =
      timing.slot ||
      timing.date ||
      intent === "reattempt" ||
      /reschedule|another attempt|reattempt|retry|dobara|फिर से|மீண்டும்/i.test(t);
    const mentionsAddress =
      /\b(?:pincode|pin code|address|landmark|flat|house|plot|pata)\b|पता|पिनकोड|முகவரி|பின்கோடு|\b\d{5,7}\b/i.test(
        t,
      ) || intent === "address_update";
    if (mentionsAddress) {
      c.correctingAddress = true;
      c.addressVerified = false;
      inbound.private = true;
    }
    if (addressRequired || mentionsAddress) {
      if (
        signals.payment &&
        !rejectsPrepaid &&
        !c.linkSent &&
        !c.existingBooking
      )
        c.paymentAfterAddress = true;
      if (wantsDelivery && !c.existingBooking) {
        c.requestedDelivery = true;
        if (timing.date) c.date = timing.date;
        if (timing.slot) c.slot = timing.slot;
      }
      if (
        wantsDelivery ||
        intent === "prepaid" ||
        /\b(?:online|upi|prepaid|payment link)\b/i.test(t)
      ) {
        if (
          /\b(?:flat|house|plot|apartment|door|block)\s*[-.#:]?\s*[a-z]?\d/i.test(
            t,
          )
        ) {
          inbound.private = true;
          const start = t.search(
            /\b(?:flat|house|plot|apartment|door|block)\s*[-.#:]?\s*[a-z]?\d/i,
          );
          return this.address(
            t
              .slice(start)
              .replace(
                /\s*[;,.]?\s+(?:and |also |aur )*(?:please )?(?:send|pay|share|switch|upi|payment link|prepaid|online)\b.*$/i,
                "",
              )
              .replace(
                /\s*[,;.]*\s*(?:deliver|tomorrow|today|reschedule)\b.*$/i,
                "",
              ),
          );
        }
        return this.needAddress();
      }
    }
    if (
      !rejectsPrepaid &&
      (/\b(g ?pay|google pay|phone ?pe|paytm|upi|prepaid|online|pay (?:by|with) card|payment link|pay now)\b|ऑनलाइन|लिंक|ஆன்லைன்|இணைப்பு/i.test(
        t,
      ) ||
        intent === "prepaid")
    ) {
      if (timing.slot) c.slot = timing.slot;
      if (timing.date) c.date = timing.date;
      if (c.linkSent) return this.checkPayment();
      if (c.reason === "CUSTOMER_REFUSED" && !c.parcelAccepted)
        return this.requestAcceptance();
      return this.propose("prepaid", { mode: "prepaid" }, this.msg("prepaid"));
    }
    if (mentionsAddress || addressRequired) {
      inbound.private = true;
      return this.address(t);
    }
    if (wantsDelivery) {
      if (timing.slot) c.slot = timing.slot;
      if (timing.date) c.date = timing.date;
      return this.delivery();
    }
    if (c.linkSent && !c.paymentVerified)
      return this.send(this.paymentPrompt());
    if (++c.unsure >= 3) return this.handoff();
    c.outcome = "redirect";
    return this.reply(c.unsure === 1 ? this.problem() : "redirect");
  }
}
