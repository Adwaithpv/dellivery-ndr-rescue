import type { Chat } from "../src/agent";
import {
  need,
  since,
  type Need,
  type Summary,
  type metrics,
} from "../src/metrics";
import { dateLabel, say } from "../src/messages";
import type { Language, Reason } from "../src/tms";
import type { Alert, Arm } from "../src/policy";
import type { Receipt } from "../src/channel";

export type Detail = Omit<Chat, "address" | "action" | "ndr" | "messages"> & {
  messages: (Chat["messages"][number] & { receipt?: Receipt })[];
  busyElsewhere?: boolean;
  operatorActive?: boolean;
  resumesOnReply?: boolean;
  city: string;
  proposal?: string;
  plan?: { kind: string; date?: string; slot?: string; pin?: string };
  needs?: Need | null;
  since?: number;
};
export type FeedRow = Pick<
  Summary,
  "awb" | "reason" | "brand" | "lang" | "city" | "at"
> & { held?: boolean };
export type Data = {
  rows: Summary[];
  backlog: FeedRow[];
  pilotStart: number;
  queued: number;
  size: number;
  metrics: ReturnType<typeof metrics>;
  problem?: string;
  who: string;
  login: boolean;
  channel: boolean;
  quietUntil?: number;
  holdout: number;
  contact: { onTime: number; eligible: number };
  outcomes: { relay?: Arm; control?: Arm; retries: Arm };
  alerts: Alert[];
  feed?: { at: number; page: number; total: number };
};
export { answerOrder, callOrder, need, since } from "../src/metrics";
export type Act = (body: object) => Promise<boolean>;

export const reasonNames: Record<Reason, string> = {
  CUSTOMER_NOT_REACHABLE: "Unreachable",
  FUTURE_DELIVERY_REQUESTED: "Later delivery",
  ADDRESS_ISSUE: "Address issue",
  COD_NOT_READY: "Cash unavailable",
  CUSTOMER_REFUSED: "Refused delivery",
};
export const langNames: Record<Language, string> = {
  en: "English",
  hi: "Hindi",
  ta: "Tamil",
  hinglish: "Hinglish",
};
// For the lang attribute, so screen readers pick the right voice.
export const langTags: Record<Language, string> = {
  en: "en",
  hi: "hi",
  ta: "ta",
  hinglish: "hi-Latn",
};
export const phaseNames: Record<Chat["phase"], string> = {
  waiting: "No reply yet",
  collecting: "Talking",
  confirm: "Waiting for a yes",
  pending: "Saving to TMS",
  human: "With the desk",
  done: "Settled",
  stopped: "Opted out",
  closed: "Closed",
};
const outcomes: Record<string, string> = {
  reattempt: "Rescheduled",
  rto: "Returning",
  address_update: "Address fixed",
};
export const needNames: Record<Need, string> = {
  handoff: "Needs a person",
  silent: "No reply, call them",
  claimed: "Taken over",
  reply: "Customer replied",
  write: "Not saved in TMS",
};
type Row = Detail | Summary;
export const rupees = (n: number) => "₹" + n.toLocaleString("en-IN");
export const receiptNames: Record<Receipt, string> = {
  queued: "sending",
  sent: "sent",
  delivered: "delivered",
  read: "read",
  failed: "not delivered",
};
export const active = (phase: string) =>
  ["waiting", "confirm", "collecting"].includes(phase);
export const ended = (phase: string) =>
  ["done", "stopped", "closed"].includes(phase);
export function status(r: Row) {
  const why = need(r);
  if (why) return needNames[why];
  if (r.phase === "human") return "Waiting for customer";
  if (r.phase === "done") return outcomes[r.outcome || ""] || "Settled";
  if (r.phase === "collecting" && r.linkSent) {
    const paid = "paymentVerified" in r && r.paymentVerified;
    if (!paid) return "Payment pending";
  }
  return phaseNames[r.phase];
}

// Colour of the band across a case: orange is waiting on us, green is saved.
export const tone = (r: Row) =>
  need(r)
    ? "stuck"
    : r.phase === "done"
      ? "settled"
      : ended(r.phase)
        ? "stopped"
        : "";

const timeZone = "Asia/Kolkata";
export const hour = (t: number) =>
  new Date(t).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });
export const day = (t: number) =>
  new Date(t).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone,
  });
export const stamp = (t: number) =>
  day(t) === day(Date.now()) ? hour(t) : day(t);
export const moment = (t: number) => day(t) + ", " + hour(t);
export const span = (ms: number | null) =>
  ms == null
    ? "–"
    : ms < 60000
      ? "under 1 min"
      : ms >= 86400000
        ? Math.floor(ms / 86400000) + " d"
        : ms >= 3600000
          ? Math.floor(ms / 3600000) +
            " h " +
            Math.floor((ms / 60000) % 60) +
            " min"
          : Math.floor(ms / 60000) + " min";
export const percent = (v: number | null) =>
  v == null ? "–" : Number(v.toFixed(1)) + "%";

// The change on the table, in the operator's words.
export function describe(p: NonNullable<Detail["plan"]>, city: string) {
  const when =
    p.date &&
    dateLabel("en", p.date) +
      (p.slot ? ", " + say("en", p.slot as "morning") : "");
  return (
    {
      reattempt: "Deliver again on " + when,
      address_update:
        "Correct the address in " + city + (p.pin ? ", PIN " + p.pin : ""),
      prepaid: "Send a payment link instead of cash",
      rto: "Return the parcel to the sender",
      opt_out: "Stop all messages to this customer",
    }[p.kind] || p.kind
  );
}

const actions: Record<string, string> = {
  reattempt: "a new delivery slot",
  address_update: "a corrected address",
  prepaid: "a payment link",
  rto: "a return",
  opt_out: "the opt-out",
  redirect: "something off topic",
};
const plain: [RegExp, (m: RegExpMatchArray) => string][] = [
  [
    /^DELIVERY_FAILED · (\w+)/,
    (m) => "Delivery failed: " + reasonNames[m[1] as Reason].toLowerCase(),
  ],
  [
    /^Outreach sent · (\w+)/,
    (m) => "First message sent in " + langNames[m[1] as Language],
  ],
  [/^Language · (\w+)/, (m) => "Switched to " + langNames[m[1] as Language]],
  [/^Proposed (\w+)/, (m) => "Offered " + actions[m[1]]],
  [/^Customer confirmed/, () => "Customer said yes"],
  [/^Committing (\w+)/, (m) => "Saving " + actions[m[1]] + " to the TMS"],
  [/^Reconciling (\w+)/, (m) => "Checking the TMS for " + actions[m[1]]],
  [
    /^Model · (\w+) · (\d+)%/,
    (m) => "Understood as " + actions[m[1]] + " (" + m[2] + "% match)",
  ],
  [/^REATTEMPT_SCHEDULED/, () => "New delivery saved in the TMS"],
  [/^ADDRESS_UPDATED/, () => "New address saved in the TMS"],
  [/^PAYMENT_LINK_SENT/, () => "Payment link sent by the TMS"],
  [/^RTO_CONFIRMED/, () => "Return saved in the TMS"],
  [/^CUSTOMER_OPTED_OUT/, () => "Opt-out saved in the TMS"],
  [/^Sent to desk/, () => "Handed to the desk"],
  [/^Retry (\d) · (\w+)/, (m) => "Tried the TMS again (" + words(m[2]) + ")"],
  [/^TMS · (\w+)/, (m) => "TMS refused: " + words(m[1])],
];
const words = (s: string) => s.replace(/_/g, " ").toLowerCase();
export function history(what: string) {
  for (const [pattern, text] of plain) {
    const m = what.match(pattern);
    if (m) return text(m);
  }
  return what.replace(/ · /g, ", ");
}

const session = sessionStorage.getItem("desk-session") || crypto.randomUUID();
sessionStorage.setItem("desk-session", session);
const problems: Record<string, string> = {
  ALREADY_ASSIGNED: "Another operator is handling this chat.",
  OWNER_CONFLICT: "This chat changed hands. Check who has it, then try again.",
  NOT_ASSIGNED: "Take over the chat before replying.",
  RATE_LIMIT: "The TMS request limit is used up. Try again in a minute.",
  UNSAFE_PROMISE:
    "Not sent. Remove any discount, refund, guarantee or link and send again.",
  INACTIVE_SHIPMENT:
    "This shipment is already closed or the customer opted out.",
  UNKNOWN_AWB: "The TMS has no shipment with that number.",
  QUIET_HOURS: "It is quiet hours. Start this chat in the morning.",
  COMPARISON_GROUP:
    "This parcel is in the comparison group. Handle it the usual way, outside Relay.",
  SANDBOX_ONLY: "Only the customer can answer in this chat.",
  SIGN_IN: "Your sign-in has ended. Sign in again.",
  WRONG_SIGN_IN: "That name and passphrase don’t match. Try again.",
  TOO_MANY_TRIES: "Too many tries. Wait 15 minutes, then sign in again.",
};
export class ApiError extends Error {
  constructor(
    public code: string,
    text: string,
  ) {
    super(text);
  }
}
export async function api(path: string, body?: object) {
  const response = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "X-Desk-Session": session,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body && JSON.stringify(body),
  });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new ApiError(
      data.error,
      problems[data.error] ||
        "The desk could not do that (" +
          words(data.error || "error " + response.status) +
          "). Try again.",
    );
  return data;
}

// Everything the customer's own page says around the conversation.
export const customerText: Record<
  Language,
  Record<
    | "assistant"
    | "team"
    | "you"
    | "placeholder"
    | "send"
    | "ended"
    | "checking"
    | "waiting"
    | "back"
    | "today",
    string
  >
> = {
  en: {
    assistant: "Delivery assistant",
    team: "Support team",
    you: "You",
    placeholder: "Write a message",
    send: "Send",
    ended: "This chat has ended.",
    checking: "We are checking this with our delivery team.",
    waiting: "A person from our team will reply here.",
    back: "Go back to the assistant",
    today: "Today",
  },
  hinglish: {
    assistant: "Delivery assistant",
    team: "Support team",
    you: "Aap",
    placeholder: "Message likhiye",
    send: "Bhejein",
    ended: "Yeh chat khatam ho gayi hai.",
    checking: "Hum delivery team se check kar rahe hain.",
    waiting: "Hamari team yahin reply karegi.",
    back: "Assistant se baat karein",
    today: "Aaj",
  },
  hi: {
    assistant: "डिलीवरी सहायक",
    team: "सहायता टीम",
    you: "आप",
    placeholder: "संदेश लिखें",
    send: "भेजें",
    ended: "यह चैट समाप्त हो गई है।",
    checking: "हम डिलीवरी टीम से जाँच कर रहे हैं।",
    waiting: "हमारी टीम यहीं जवाब देगी।",
    back: "सहायक से बात करें",
    today: "आज",
  },
  ta: {
    assistant: "டெலிவரி உதவியாளர்",
    team: "உதவிக் குழு",
    you: "நீங்கள்",
    placeholder: "செய்தி எழுதுங்கள்",
    send: "அனுப்பு",
    ended: "இந்த உரையாடல் முடிந்தது.",
    checking: "டெலிவரி குழுவிடம் சரிபார்க்கிறோம்.",
    waiting: "எங்கள் குழு இங்கே பதிலளிக்கும்.",
    back: "உதவியாளரிடம் திரும்பு",
    today: "இன்று",
  },
};

const pins: Record<string, string> = {
  Mumbai: "400021",
  Chennai: "600020",
  Delhi: "110016",
  Pune: "411021",
  Bengaluru: "560038",
  Lucknow: "226010",
  Coimbatore: "641012",
  Jaipur: "302010",
  Hyderabad: "500032",
  Patna: "800012",
};
const phrases = {
  en: {
    yes: "Yes, correct",
    no: "No",
    morning: "Tomorrow morning",
    evening: "Day after tomorrow evening",
    back: "Return it",
    pay: "Send a payment link",
    near: "near Metro",
  },
  hinglish: {
    yes: "Haan sahi hai",
    no: "Nahi",
    morning: "Kal subah",
    evening: "Parso shaam",
    back: "Wapas bhejo",
    pay: "UPI link bhejo",
    near: "Metro ke paas",
  },
  hi: {
    yes: "हाँ, सही है",
    no: "नहीं",
    morning: "कल सुबह",
    evening: "परसों शाम",
    back: "वापस भेजिए",
    pay: "ऑनलाइन भुगतान",
    near: "Metro के पास",
  },
  ta: {
    yes: "ஆம், சரி",
    no: "இல்லை",
    morning: "நாளை காலை",
    evening: "நாளை மறுநாள் மாலை",
    back: "திருப்பி அனுப்பவும்",
    pay: "ஆன்லைன் கட்டணம்",
    near: "Metro அருகில்",
  },
};
// One-tap replies that fit what the assistant just asked.
export function suggestions(c: Detail): string[] {
  const p = phrases[c.lang];
  if (c.clue === "household" && !c.answered) return [p.yes.split(",")[0], p.no];
  if (c.phase === "confirm") {
    if (c.proposal === "prepaid" && c.separateLinkConsent)
      return [say(c.lang, "sendLink"), p.no];
    if (c.proposal === "reattempt" && c.bookingCommand)
      return [say(c.lang, c.bookingCommand), p.no];
    return [p.yes, p.no];
  }
  if (c.awaitingAcceptance) return [say(c.lang, "acceptParcel"), p.back];
  if (
    (c.reason === "ADDRESS_ISSUE" || c.correctingAddress) &&
    !c.addressVerified
  )
    return [
      ["Flat 7, Garden Road", p.near, pins[c.city]].filter(Boolean).join(", "),
    ];
  if (c.linkSent && !c.paymentVerified)
    return [say(c.lang, "checkPayment"), say(c.lang, "operatorHelp")];
  if (c.reason === "COD_NOT_READY" && !c.paymentVerified)
    return [p.pay, p.morning];
  if (c.reason === "CUSTOMER_REFUSED") return [p.back, p.morning];
  return [p.morning, p.evening];
}
