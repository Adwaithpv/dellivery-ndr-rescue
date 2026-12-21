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
import { opening, say, type Line } from "./messages";
import {
  schedule,
  options,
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
  answered?: boolean;
  action?: Intent;
  outcome?: Action | "close_politely" | "redirect" | "no_promise" | "no_reply";
  verified?: number;
  address: Address;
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
    phase: "waiting",
    attempts: 0,
    revision: 0,
    unsure: 0,
    address: { city: n.address.city },
    messages: [
      {
        role: "bot",
        text: opening(lang, n.reason_code, n.brand, policy.formal, !pref),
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
export const active = (c: Chat) =>
  ["waiting", "collecting", "confirm"].includes(c.phase);
// A silent timeout queues the case for review. Only an actual claim or
// desk reply transfers control when a customer returns.
export const waitingOnLateReply = (c: Chat) =>
  c.phase === "human" &&
  c.outcome === "no_reply" &&
  !c.lease &&
  !c.messages.some((m) => m.role === "desk");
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
  private handoff() {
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
    const age = this.clock() - c.start;
    if (!c.reminded && age >= reminder) {
      this.reply("remind");
      c.reminded = true;
      this.log("Single reminder sent");
    } else if (c.reminded && age >= handoff) {
      c.phase = "human";
      c.outcome = "no_reply";
      this.log("No reply · assigned to desk");
    }
  }
  deskAction(op: "claim" | "release" | "desk", holder: string, text = "") {
    const c = this.c;
    if (!holder) throw new TmsError(400, "SESSION_REQUIRED");
    if (c.lease && c.lease.expires > this.clock() && holder !== c.lease.holder)
      throw new TmsError(409, "ALREADY_ASSIGNED");
    if (op === "release") {
      this.owner(false);
      delete c.lease;
      return;
    }
    if (op === "claim") {
      if (c.phase === "human") this.log("Desk accepted handoff");
      else this.owner(true);
    } else this.operator(text);
    c.lease = { holder, expires: this.clock() + 300000 };
  }
  owner(take: boolean) {
    const c = this.c;
    if (take && active(c)) {
      delete c.action;
      c.phase = "human";
      this.log("Desk took over · automation paused");
    } else if (!take && c.phase === "human") {
      c.phase = "collecting";
      delete c.outcome;
      this.log("Desk released · new confirmation required");
    } else throw new TmsError(409, "OWNER_CONFLICT");
  }
  operator(text: string) {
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
    this.log("Desk replied");
  }
  private propose(kind: Action, body: Record<string, string>, summary: string) {
    const c = this.c;
    if (!(brands[c.brand] ?? defaults).actions.includes(kind))
      return this.handoff();
    c.attempts = 0;
    c.action = { kind, body, key: crypto.randomUUID() };
    c.phase = "confirm";
    c.revision++;
    this.log("Proposed " + kind + " · v" + c.revision);
    return this.send(
      summary + "\n" + this.msg("confirm"),
      kind === "address_update",
    );
  }
  async apply(recover = false) {
    const c = this.c,
      a = c.action!;
    if (
      a.kind === "reattempt" &&
      !recover &&
      !options(this.clock()).includes(a.body.date)
    ) {
      c.phase = "collecting";
      delete c.action;
      delete c.date;
      return this.dates();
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
    c.outcome = a.kind;
    c.verified = this.clock();
    delete c.action;
    if (a.kind === "opt_out") return recover ? "" : this.reply("stop");
    c.phase = "done";
    if (a.kind === "reattempt")
      return this.send(
        this.msg("booked") +
          " · " +
          a.body.date +
          " · " +
          this.msg(a.body.slot as Slot),
      );
    return this.reply(
      a.kind === "address_update"
        ? "updated"
        : a.kind === "prepaid"
          ? "paid"
          : "returned",
    );
  }
  private dates() {
    return this.send(
      this.msg("invalid") + " · " + options(this.clock()).join(", "),
    );
  }
  private async address(text: string) {
    const c = this.c;
    c.want = "address_update";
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
  async turn(raw: string) {
    const t = raw
        .trim()
        .normalize("NFKC")
        .replace(/[’‘]/g, "\x27")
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
    const inbound = {
      role: "customer" as const,
      text: redact(t),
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
    if (c.phase === "confirm" && c.action && affirmative.test(t)) {
      this.log("Customer confirmed · v" + c.revision);
      return this.apply();
    }
    const proposed = c.action?.kind;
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
    if (/^(no|nah|nahi|nope|नहीं|இல்லை)[!.,\s।]*$/i.test(t)) {
      c.want = proposed;
      delete c.slot;
      delete c.date;
      this.log("Proposal declined");
      return this.reply("decline");
    }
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
    if (
      /(?:do not|don't|dont|never)\s+(?:want to |want a |want it )?(cancel|return|send back)|cancel (?:the )?(?:reschedule|reattempt)/i.test(
        t,
      )
    )
      return this.reply("decline");
    const timing = schedule(t, this.clock());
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
    if (
      timing.ambiguousSlot ||
      /\b(?:after|before|by|at|around)\s*\d{1,2}(?::\d\d)?\s*(?:am|pm|o'clock)\b|\b\d{1,2}:\d\d\b|\b\d{1,2}\s*(?:am|pm)\b/i.test(
        t,
      )
    ) {
      delete c.slot;
      if (timing.date) c.date = timing.date;
      return this.reply("slots");
    }
    const rejectsPrepaid =
      /(?:no|don't|do not|cannot|can't|not|won't)\s+(?:want |pay |use |switch to )?(?:online|prepaid|upi)|(?:online|prepaid|upi)\s+nahi|ऑनलाइन.*नहीं|ஆன்லைன்.*வேண்டாம்/i.test(
        t,
      );
    const rejectsReturn =
      /(?:cancel|return|wapas|vapas)\s+(?:mat|nahi)|(?:वापस|रद्द).{0,10}(?:मत|नहीं)|திருப்பி.{0,16}வேண்டாம்/i.test(
        t,
      );
    if (rejectsReturn && !timing.date && !timing.slot)
      return this.reply("decline");
    if (rejectsPrepaid && !timing.slot && !timing.date)
      return this.reply("decline");
    const rejectsSlot =
      /(?:not |instead of |rather than )(morning|afternoon|evening)|(?:subah|shaam|dopahar) nahi|(?:सुबह|शाम|दोपहर) नहीं|(?:காலை|மதியம்|மாலை) வேண்டாம்/i.test(
        t,
      );
    if (rejectsSlot) delete c.slot;
    if (/not (today|tomorrow)|(?:kal|aaj) nahi|(?:कल|आज) नहीं/i.test(t))
      delete c.date;
    if (rejectsSlot && !timing.slot) return this.reply("slots");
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
      return this.reply("slots");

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
    )
      return this.propose(
        "rto",
        { reason: "Customer confirmed return" },
        this.msg("rto"),
      );
    if (
      !rejectsPrepaid &&
      (/\b(upi|prepaid|online|pay (?:by|with) card|payment link|pay now)\b|ऑनलाइन|लिंक|ஆன்லைன்|இணைப்பு/i.test(
        t,
      ) ||
        intent === "prepaid")
    )
      return this.propose("prepaid", { mode: "prepaid" }, this.msg("prepaid"));
    if (
      /pincode|pin code|address|landmark|flat |house |plot |pata |पता|पिनकोड|முகவரி|பின்கோடு|\b\d{5,7}\b/i.test(
        t,
      ) ||
      intent === "address_update" ||
      (!timing.date &&
        !timing.slot &&
        (c.want === "address_update" ||
          (c.reason === "ADDRESS_ISSUE" && !c.want)))
    ) {
      inbound.private = true;
      return this.address(t);
    }
    if (
      timing.slot ||
      timing.date ||
      intent === "reattempt" ||
      /reschedule|another attempt|reattempt|retry|dobara|फिर से|மீண்டும்/i.test(t)
    ) {
      c.want = "reattempt";
      if (timing.slot) c.slot = timing.slot;
      if (timing.date) c.date = timing.date;
      if (!c.date || !options(this.clock()).includes(c.date)) {
        delete c.date;
        return this.dates();
      }
      if (!c.slot) return this.reply("slots");
      return this.propose(
        "reattempt",
        { date: c.date, slot: c.slot, note: "Customer confirmed on chat" },
        this.msg("reattempt") + " · " + c.date + " · " + this.msg(c.slot),
      );
    }
    if (++c.unsure >= 3) return this.handoff();
    c.outcome = "redirect";
    return this.reply(c.unsure === 1 ? c.reason : "redirect");
  }
}
