import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Inbox,
  Copy,
  Check,
  Search,
  ArrowUpRight,
  ChevronRight,
  PackageCheck,
  Headset,
  Send,
  Plus,
  MessagesSquare,
  RefreshCw,
  Timer,
  CheckCheck,
  Activity,
  ListFilter,
  ChartNoAxesCombined,
  Hand,
  ShieldCheck,
  CornerUpLeft,
  Boxes,
  X,
  PackageOpen,
  ArrowLeft,
  IndianRupee,
  ArrowRight,
  CalendarDays,
  CircleCheck,
  PhoneMissed,
  WalletCards,
  Undo2,
  AlertCircle,
  MapPin,
} from "lucide-react";
import { say } from "../src/messages";
import type { Chat } from "../src/agent";
import type { Summary, metrics } from "../src/metrics";
import { languages, reasons, type Language, type Reason } from "../src/tms";
import "@fontsource-variable/plus-jakarta-sans/index.css";
import "./style.css";
import "./postal.css";
type Detail = Omit<Chat, "address" | "action" | "ndr"> & {
  busyElsewhere?: boolean;
  operatorActive?: boolean;
  resumesOnReply?: boolean;
  city: string;
  proposal?: string;
};
type Row = Pick<Summary, "awb" | "reason" | "brand" | "lang" | "city" | "at">;
type Data = {
  rows: Summary[];
  backlog: Row[];
  pilotStart: number;
  queued: number;
  size: number;
  metrics: ReturnType<typeof metrics>;
  problem?: string;
  feed?: { at: number; page: number; total: number };
};
const names = {
  CUSTOMER_NOT_REACHABLE: "Unreachable",
  FUTURE_DELIVERY_REQUESTED: "Later delivery",
  ADDRESS_ISSUE: "Address issue",
  COD_NOT_READY: "Cash unavailable",
  CUSTOMER_REFUSED: "Refused delivery",
};
const icons = {
  CUSTOMER_NOT_REACHABLE: PhoneMissed,
  FUTURE_DELIVERY_REQUESTED: CalendarDays,
  ADDRESS_ISSUE: MapPin,
  COD_NOT_READY: WalletCards,
  CUSTOMER_REFUSED: Undo2,
};
const langs = { en: "English", hi: "Hindi", ta: "Tamil", hinglish: "Hinglish" };
const states = {
  waiting: "Awaiting reply",
  collecting: "In conversation",
  confirm: "Confirming",
  pending: "Verifying",
  human: "Needs desk",
  done: "Resolved",
  stopped: "Opted out",
  closed: "Closed",
};
const outcomes: Record<string, string> = {
  reattempt: "Rescheduled",
  rto: "Returned",
  address_update: "Address updated",
  prepaid: "Link sent",
  opt_out: "Opted out",
};
const views = ["Inbox", "NDR feed", "Performance"];
const zone = "Asia/Kolkata";
const hour = (t: number) =>
  new Date(t).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
  });
const day = (t: number) =>
  new Date(t).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: zone,
  });
const stamp = (t: number) => (day(t) === day(Date.now()) ? hour(t) : day(t));
const dur = (t: number | null) =>
  t == null
    ? "—"
    : t < 60000
      ? "<1 min"
      : t >= 3600000
        ? Math.floor(t / 3600000) + "h " + Math.floor((t / 60000) % 60) + "m"
        : Math.floor(t / 60000) + " min";
const pct = (v: number | null) =>
  v == null ? "—" : Number(v.toFixed(1)) + "%";
const active = (s: string) => ["waiting", "confirm", "collecting"].includes(s);
const chatId = new URLSearchParams(location.search).get("chat");
const route = chatId && /^[a-f0-9-]{36}$/.test(chatId) ? chatId : null;
const status = (r: Detail | Summary) =>
  r.phase === "collecting" &&
  ("paymentPending" in r ? r.paymentPending : r.linkSent && !r.paymentVerified)
    ? "Payment pending"
    : outcomes[r.outcome || ""] || states[r.phase];
const fmt = (t: string) =>
  t
    .replace(/_/g, " ")
    .replace(/\b[A-Z ]{4,}\b/g, (x) => x[0] + x.slice(1).toLowerCase());
const session = sessionStorage.getItem("desk-session") || crypto.randomUUID();
sessionStorage.setItem("desk-session", session);
async function api(path: string, body?: object) {
  const response = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "X-Desk-Session": session,
          },
          body: JSON.stringify(body),
        }
      : { headers: { "X-Desk-Session": session } },
  );
  const data: any = await response.json();
  if (!response.ok)
    throw Error(
      (
        {
          ALREADY_ASSIGNED: "Another operator is handling this chat.",
          RATE_LIMIT: "TMS limit reached. Retry in a minute.",
          UNSAFE_PROMISE: "Avoid incentives, guarantees and payment links.",
          INACTIVE_SHIPMENT: "This shipment is closed or opted out.",
        } as Record<string, string>
      )[data.error] || fmt(data.error || "Request failed"),
    );
  return data;
}
function Logo() {
  return (
    <div className="logo">
      <img src="/mark.svg" alt="" />
      Relay
    </div>
  );
}
function Badge({ r }: { r: Detail | Summary }) {
  return (
    <span className={"badge " + r.phase + " " + r.outcome}>{status(r)}</span>
  );
}
function Face({ name }: { name: string }) {
  return (
    <span className={"face c" + ((name.charCodeAt(0) + name.length) % 6)}>
      {name
        .split(" ")
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()}
    </span>
  );
}
function Cards({ m }: { m: Data["metrics"] }) {
  return (
    <div className="cards">
      {[
        { label: "Contacted", n: m.contacted, icon: MessagesSquare },
        { label: "Resolved", n: m.resolved, icon: PackageCheck },
        { label: "Rescue rate", n: pct(m.rate), icon: Activity },
        { label: "Median resolution", n: dur(m.median), icon: Timer },
      ].map(({ label, n, icon: I }) => (
        <div key={label}>
          <i>
            <I size={20} />
          </i>
          <div>
            <small>{label}</small>
            <strong>{n}</strong>
          </div>
        </div>
      ))}
    </div>
  );
}
function Stats({ data }: { data: Data }) {
  const m = data.metrics;
  const recent = data.rows.filter((r) => r.at >= data.pilotStart);
  const onTime = recent.filter((r) => r.start - r.at <= 1800000).length;
  const eligible = recent.length + data.queued;
  const progress = eligible ? (100 * onTime) / eligible : null;
  return (
    <div className="reports">
      <article className="panel">
        <h2>
          <Activity /> Pilot objectives
        </h2>
        <p>
          Contact SLA covers newly detected failures since{" "}
          {day(data.pilotStart)} at {hour(data.pilotStart)} IST. Other metrics
          include historical cases.
        </p>
        {[
          [
            "Contact within 30 min",
            pct(progress),
            "100% target",
            onTime +
              " of " +
              eligible +
              " on time · " +
              data.queued +
              " queued · " +
              (m.contacted - recent.length) +
              " earlier contacts excluded",
          ],
          [
            "Return to origin",
            "—",
            "Below 24%",
            "31% baseline · awaiting final returns",
          ],
          [
            "Successful reattempts",
            "—",
            "Above 70%",
            "Awaiting final courier delivery scans",
          ],
          [
            "Median resolution",
            dur(m.median),
            "Under 2 hours",
            "Failed attempt to verified change or return",
          ],
        ].map(([l, v, g, n]) => (
          <div className="goal" key={l}>
            <div>
              <b>{l}</b>
              <small>{n}</small>
            </div>
            <div>
              <strong>{v}</strong>
              <small>{g}</small>
            </div>
          </div>
        ))}
        <div className="note">
          <ShieldCheck />
          Final delivery and return rates require downstream courier scans. A
          booking alone cannot establish delivery.
        </div>
      </article>
      <article className="panel">
        <h2>
          <Boxes /> Failure mix
        </h2>
        <p>Conversations by originating NDR reason</p>
        {reasons.map((k) => {
          const n = data.rows.filter((x) => x.reason === k).length;
          return (
            <div className="bar" key={k}>
              <div>
                {names[k]}
                <b>{n}</b>
              </div>
              <progress max={m.contacted || 1} value={n} />
            </div>
          );
        })}
        <div className="note">
          <Headset />
          {m.handoffs} with operators · {m.replied} replies · {m.optouts}{" "}
          opt-outs
        </div>
      </article>
      <article className="panel">
        <h2>
          <IndianRupee /> Cost per rescue
        </h2>
        <strong className="number">
          {m.perRescue == null ? "—" : "₹" + m.perRescue.toFixed(2)}
        </strong>
        <p>
          ₹{m.cost.toFixed(2)} estimated spend across {m.rescues} rescues.
          Finance review above ₹10. Includes configured chat fees and prorated
          hosting. Local inference carries no token fees. Excludes staff time.
        </p>
      </article>
      <article className="panel">
        <h2>
          <PackageCheck /> What counts
        </h2>
        <p>
          {m.rescues} verified reattempts or corrected addresses ÷ {m.contacted}{" "}
          contacts = {pct(m.rate)} rescue proxy. Resolved adds {m.returns}{" "}
          confirmed returns. {m.links} payment{" "}
          {m.links === 1 ? "link awaits" : "links await"} settlement. No final
          delivery is assumed.
        </p>
      </article>
    </div>
  );
}
function Messages({ c }: { c: Detail }) {
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = bottom.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [c.id, c.messages.length]);
  return (
    <div className="messages" ref={bottom}>
      <div className="date">
        {day(c.start) === day(Date.now()) ? "Today" : day(c.start)} · IST
      </div>
      {c.messages.map((m, i) => (
        <div className={"bubble " + m.role} key={i}>
          <div className="sender">
            {m.role === "customer"
              ? "Customer"
              : m.role === "desk"
                ? "Desk operator"
                : "Relay assistant"}
          </div>
          <span>{m.text}</span>
          <div className="time">
            {hour(m.at)} {m.role !== "customer" && <CheckCheck size={14} />}
          </div>
        </div>
      ))}
    </div>
  );
}
function Composer({
  c,
  customer,
  busy,
  action,
}: {
  c: Detail;
  customer: boolean;
  busy: boolean;
  action: (body: object) => Promise<boolean>;
}) {
  const [text, set] = useState("");
  const human = c.phase === "human";
  const desk = human && !customer;
  const paused = customer && human && !c.resumesOnReply;
  const sent = c.messages.at(-1)?.role === "customer";
  const choices = {
    en: ["Yes, correct", "No"],
    hi: ["हाँ, सही है", "नहीं"],
    ta: ["ஆம், சரி", "இல்லை"],
    hinglish: ["Haan sahi hai", "Nahi"],
  };
  const [morning, evening, ret, pay, near] = {
    hi: ["कल सुबह", "परसों शाम", "वापस भेजिए", "ऑनलाइन भुगतान", "के पास"],
    ta: [
      "நாளை காலை",
      "நாளை மறுநாள் மாலை",
      "திருப்பி அனுப்பவும்",
      "ஆன்லைன் கட்டணம்",
      "அருகில்",
    ],
    en: [
      "Tomorrow morning",
      "Day after tomorrow evening",
      "Return it",
      "Send a payment link",
      "",
    ],
    hinglish: [
      "Kal subah",
      "Parso shaam",
      "Wapas bhejo",
      "UPI link bhejo",
      "ke paas",
    ],
  }[c.lang];
  const pin = (
    {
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
    } as Record<string, string>
  )[c.city];
  const hint =
    c.phase === "confirm"
      ? c.proposal === "prepaid" && c.separateLinkConsent
        ? [say(c.lang, "sendLink"), choices[c.lang][1]]
        : c.proposal === "reattempt" && c.bookingCommand
          ? [say(c.lang, c.bookingCommand), choices[c.lang][1]]
          : choices[c.lang]
      : c.awaitingAcceptance
        ? [say(c.lang, "acceptParcel"), ret]
        : (c.reason === "ADDRESS_ISSUE" || c.correctingAddress) &&
            !c.addressVerified
          ? [
              "Flat 7, Garden Road, " +
                (near ? "Metro " + near : "near Metro") +
                ", " +
                (pin || ""),
            ]
          : c.linkSent && !c.paymentVerified
            ? [say(c.lang, "checkPayment"), say(c.lang, "operatorHelp")]
            : c.reason === "COD_NOT_READY" && !c.paymentVerified
              ? [pay, morning]
              : c.reason === "CUSTOMER_REFUSED"
                ? [ret, morning]
                : [morning, evening];
  const send = async (t: string) => {
    if (
      !busy &&
      t.trim() &&
      (await action({ op: desk ? "desk" : "customer", text: t.trim() }))
    )
      set("");
  };
  if (desk && c.busyElsewhere)
    return (
      <div className="ended">
        Another operator is handling this chat. Their claim expires after five
        minutes of inactivity.
      </div>
    );
  if (!active(c.phase) && !human)
    return (
      <div className="ended">
        <CircleCheck />
        {status(c)} ·{" "}
        {c.phase === "pending"
          ? "Checking the transport system"
          : "Conversation ended"}
      </div>
    );
  return (
    <div className="composer">
      {c.existingBooking && !c.addressVerified && (
        <small className="address-warning" role="status">
          {say(c.lang, "alreadyBooked")}
        </small>
      )}
      <div className="quick">
        {desk ? (
          <>
            <Headset size={15} /> Operator reply · automation paused
          </>
        ) : paused ? (
          <div className="handoff" role="status">
            <span>
              <Headset size={15} /> {sent ? "Message sent to the desk. " : ""}
              {c.operatorActive
                ? "An operator is handling this chat."
                : "Waiting for an operator."}{" "}
              Automatic replies are paused.
            </span>
            {c.operatorActive ? (
              <small>
                To resume automatic replies, the operator can choose “Return to
                assistant” in the inbox.
              </small>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => action({ op: "resume" })}
              >
                Return to assistant
              </button>
            )}
          </div>
        ) : (
          <>
            {c.resumesOnReply && (
              <small className="resume">
                Send a message to continue with Relay.
              </small>
            )}
            {hint.map((x) => (
              <button disabled={busy} key={x} onClick={() => send(x)}>
                {x}
              </button>
            ))}
          </>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          value={text}
          readOnly={busy}
          onChange={(e) => set(e.target.value)}
          placeholder={
            desk
              ? "Reply as operator…"
              : paused
                ? "Message the operator…"
                : customer
                  ? "Type a message…"
                  : "Reply as customer…"
          }
          aria-label="Message"
          maxLength={1200}
        />
        <button
          className="primary"
          disabled={busy || !text.trim()}
          aria-label="Send"
        >
          {busy ? <RefreshCw size={17} /> : <Send size={17} />}
        </button>
      </form>
    </div>
  );
}
function ShipmentNumber({ value }: { value: string }) {
  const [feedback, set] = useState("");
  useEffect(() => {
    if (feedback) {
      const timer = setTimeout(() => set(""), 1900);
      return () => clearTimeout(timer);
    }
  }, [feedback]);
  return (
    <button
      className="copy"
      title="Copy shipment number"
      aria-label={"Copy shipment number " + value}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
        } catch {
          set("Select to copy");
        }
      }}
    >
      <span aria-live="polite">{feedback || value}</span>
      {feedback === "Copied" ? <Check /> : <Copy />}
    </button>
  );
}
function Details({
  c,
  busy,
  action,
  back,
}: {
  c: Detail;
  busy: boolean;
  back: () => void;
  action: (body: object) => Promise<boolean>;
}) {
  const I = icons[c.reason];
  return (
    <section className="detail panel">
      <div className="meta">
        <h3>
          <button
            aria-label="Back to chat"
            className="detailbtn"
            onClick={back}
          >
            <ArrowLeft />
          </button>
          Shipment details
        </h3>
        <div className="reason">
          <I size={16} />
          {names[c.reason]}
        </div>
        {c.reason === "ADDRESS_ISSUE" && (
          <div className="pin">
            <ShieldCheck size={15} />
            {c.log
              .slice()
              .reverse()
              .find((l) => l.what.startsWith("Pincode"))?.what ||
              "Serviceability pending"}
          </div>
        )}
        {[
          ["AWB", c.awb],
          ["Destination", c.city],
          ["Attempt", String(c.attempt)],
          ["Language", langs[c.lang]],
          ["Failed at", day(c.at) + " · " + hour(c.at)],
        ].map(([key, v]) => (
          <div className="pair" key={key}>
            <span>{key}</span>
            {key === "AWB" ? <ShipmentNumber key={v} value={v} /> : <b>{v}</b>}
          </div>
        ))}
        {(active(c.phase) || (c.phase === "human" && !c.busyElsewhere)) && (
          <button
            disabled={busy}
            className="outline claim"
            onClick={() =>
              action({ op: c.phase === "human" ? "release" : "claim" })
            }
          >
            {c.phase === "human" ? (
              <>
                <CornerUpLeft />
                Return to assistant
              </>
            ) : (
              <>
                <Hand />
                Take over chat
              </>
            )}
          </button>
        )}
        {c.proposal && ["pending", "stopped"].includes(c.phase) && (
          <button
            className="outline claim"
            disabled={busy}
            onClick={() => action({ op: "reconcile" })}
          >
            <RefreshCw />
            Check write
          </button>
        )}
      </div>
      <div className="trail">
        <h3>Activity timeline</h3>
        {c.log
          .slice()
          .reverse()
          .map((x, i) => (
            <div className="step" key={i}>
              <b>{fmt(x.what)}</b>
              <small>
                {day(x.at)} · {hour(x.at)}
              </small>
            </div>
          ))}
      </div>
    </section>
  );
}
function NewCase({
  close,
  onCreate,
  busy,
}: {
  close: () => void;
  onCreate: (body: object) => void;
  busy: boolean;
}) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector("select")?.focus();
    return () => previous?.focus();
  }, []);
  const [lang, L] = useState<Language>("en"),
    [reason, R] = useState<Reason>(reasons[0]);
  return (
    <div className="overlay" onClick={close}>
      <article
        className="dialog panel"
        role="dialog"
        aria-modal="true"
        ref={dialog}
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          const controls = dialog.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled),select:not(:disabled)",
          );
          if (!controls?.length) return;
          const first = controls[0],
            last = controls[controls.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
          if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }}
        aria-label="Start a case"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="between">
          <h2>New sandbox case</h2>
          <button onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        <p>
          Create a synthetic shipment in the TMS and open a customer chat. Use
          sample details only.
        </p>
        <label>
          Failure reason
          <select value={reason} onChange={(e) => R(e.target.value as Reason)}>
            {reasons.map((r) => (
              <option key={r} value={r}>
                {names[r]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Customer language
          <select value={lang} onChange={(e) => L(e.target.value as Language)}>
            {languages.map((l) => (
              <option key={l} value={l}>
                {langs[l]}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={busy}
          className="primary"
          onClick={() => onCreate({ reason, lang })}
        >
          {busy ? "Opening…" : "Start conversation"}
          <ArrowRight />
        </button>
      </article>
    </div>
  );
}

function App() {
  const [data, D] = useState<Data>(),
    [tab, T] = useState(0),
    [id, select] = useState(route || ""),
    [current, C] = useState<Detail>(),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    [modal, M] = useState(false);
  const [filter, F] = useState("All"),
    [search, S] = useState(""),
    [show, H] = useState(false),
    [mobile, U] = useState("list"),
    [reason, R] = useState(""),
    [locale, L] = useState(""),
    [brand, Brand] = useState(""),
    [phase, P] = useState("");
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (modal) M(false);
        else {
          H(false);
          S("");
        }
      }
      if (
        !modal &&
        e.key === "/" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !(e.target as HTMLElement).matches("input,select,textarea")
      ) {
        const input = document.querySelector<HTMLInputElement>(".search input");
        if (input?.offsetWidth) {
          e.preventDefault();
          input.focus();
        }
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [modal]);
  const [refreshing, spin] = useState(false);
  const request = useRef(0);
  const feed = tab === 1;
  const [page, setPage] = useState(1);
  const refresh = async () => {
    const n = ++request.current;
    try {
      const [d, c] = await Promise.all([
        route
          ? undefined
          : api(
              feed
                ? "desk?q=" + encodeURIComponent(search) + "&page=" + page
                : "desk",
            ),
        id ? api("cases/" + id) : undefined,
      ]);
      if (request.current !== n) return;
      if (d) {
        D(d);
        if (!id && d.rows.length) select(d.rows[0].id);
      }
      if (c) C(c);
    } catch (e) {
      E((e as Error).message);
    }
  };
  useEffect(() => {
    refresh();
    const timer = setInterval(
      () => {
        if (!document.hidden && !busy) refresh();
      },
      feed ? 60000 : 8000,
    );
    return () => clearInterval(timer);
  }, [id, feed, feed ? search : "", page, busy]);
  const mutate = async (body: object, create = false) => {
    B(true);
    E("");
    request.current++;
    try {
      const c = await api(create ? "start" : "cases/" + id, body);
      request.current++;
      C(c);
      select(c.id);
      if (create) {
        M(false);
        S("");
        T(0);
        F("All");
        P("");
        R("");
        L("");
        Brand("");
        U("chat");
      }
      return true;
    } catch (e) {
      E((e as Error).message);
      return false;
    } finally {
      B(false);
    }
  };
  const open = (key: string) => {
    if (busy) return;
    select(key);
    U("chat");
    E("");
  };
  const c = current?.id === id ? current : undefined;
  const alert = error && (
    <div role="alert" className="alert">
      <AlertCircle size={17} />
      {error}
      <button onClick={() => E("")}>
        <X size={15} />
      </button>
    </div>
  );
  if (route)
    return (
      <div className="phone">
        {alert}
        <section className="panel thread">
          <header>
            <Logo />
            <div className="grow">
              <b>{c?.brand || "Customer chat"}</b>
              <small>{c?.awb || "Connecting…"}</small>
            </div>
            <ShieldCheck />
          </header>
          {c && (
            <>
              <Messages c={c} />
              <Composer c={c} key={c.id} customer busy={busy} action={mutate} />
            </>
          )}
          <small className="notice">
            Sandbox chat · use synthetic details only
          </small>
        </section>
      </div>
    );
  const rows = data?.rows || [],
    f =
      filter === "All"
        ? rows
        : rows.filter((r) =>
            filter === "Open"
              ? active(r.phase)
              : filter === "Desk"
                ? r.phase === "human"
                : ["done", "stopped", "closed"].includes(r.phase),
          );
  const list = f.filter(
    (r) =>
      (!phase || r.phase === phase) &&
      (!locale || r.lang === locale) &&
      (!brand || r.brand === brand) &&
      (!reason || r.reason === reason) &&
      [r.awb, r.brand, names[r.reason], r.city, langs[r.lang], status(r)]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const start = (body: object) => mutate(body, true);
  const mainTab = (i: number) => {
    setPage(1);
    T(i);
    S("");
    U("list");
  };
  return (
    <>
      {alert}
      <div className="top">
        <div className="nav">
          <Logo />
          <nav>
            {views.map((s, i) => {
              const Icon = [Inbox, Boxes, ChartNoAxesCombined][i];
              return (
                <button
                  aria-current={tab === i ? "page" : undefined}
                  className={tab === i ? "chosen" : ""}
                  onClick={() => mainTab(i)}
                  key={s}
                >
                  <Icon />
                  {s}
                </button>
              );
            })}
          </nav>
          <div className="sync">
            <span className={data?.problem ? "orange" : ""} />
            {data?.problem || "TMS sandbox"}
          </div>
          <div className="op">OP</div>
        </div>
      </div>
      <main className={"app view-" + mobile}>
        <div className="title">
          <div className="heading">
            <h1>{["Rescue inbox", "NDR feed", "Performance"][tab]}</h1>
            <small className="synced">
              {data?.feed
                ? "Synced " + hour(data.feed.at) + " IST"
                : "Connecting to TMS…"}
            </small>
          </div>
          <div className="grow" />
          <button
            className={"outline " + (refreshing ? "rotating" : "")}
            disabled={refreshing}
            onClick={async () => {
              spin(true);
              try {
                await Promise.all([
                  refresh(),
                  new Promise((r) => setTimeout(r, 600)),
                ]);
              } finally {
                spin(false);
              }
            }}
            aria-label="Refresh"
            title="Refresh"
          >
            <RefreshCw />
          </button>
          <button className="primary" onClick={() => M(true)}>
            <Plus />
            New case
          </button>
        </div>
        {!data ? (
          <div className="empty">Connecting to the desk…</div>
        ) : (
          <>
            {!feed && <Cards m={data.metrics} />}
            {tab === 2 ? (
              <Stats data={data} />
            ) : feed ? (
              <section className="panel feed">
                <div className="between">
                  <div>
                    <h2>{data.size.toLocaleString()} uncontacted</h2>
                    <p>
                      Page {page} of {Math.max(1, Math.ceil(data.size / 50))} ·
                      50 per page. Open a record to check its status and start
                      outreach.
                    </p>
                  </div>
                  <div className="search">
                    <Search />
                    <input
                      placeholder="Search feed"
                      aria-label="Search feed"
                      value={search}
                      onChange={(e) => {
                        setPage(1);
                        S(e.target.value);
                      }}
                    />
                  </div>
                </div>
                <div className="between" style={{ marginBottom: 12 }}>
                  <button
                    className="outline"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </button>
                  <small>{data.queued} awaiting outreach</small>
                  <button
                    className="outline"
                    disabled={page * 50 >= data.size}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </button>
                </div>
                <div className="table">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Brand",
                          "Shipment",
                          "Reason",
                          "City",
                          "Language",
                          "Failed at (IST)",
                          "",
                        ].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.backlog.map((r) => (
                        <tr key={r.awb}>
                          <td>
                            <b>{r.brand}</b>
                          </td>
                          <td>{r.awb}</td>
                          <td>{names[r.reason]}</td>
                          <td>{r.city}</td>
                          <td>{langs[r.lang] || "Detect"}</td>
                          <td>
                            {day(r.at)} · {hour(r.at)}
                          </td>
                          <td>
                            <button
                              disabled={busy}
                              onClick={() => start({ awb: r.awb })}
                            >
                              Contact <ChevronRight size={15} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!data.backlog.length && (
                  <div className="empty">
                    {data.feed
                      ? "No matching cases."
                      : "Waiting for the first page…"}
                  </div>
                )}
              </section>
            ) : (
              <div className="workspace">
                <section className="panel queue">
                  <div className="tools">
                    <div className="between">
                      <h2>
                        Conversations <span>{list.length}</span>
                      </h2>
                      <button
                        title="Filters"
                        aria-expanded={show}
                        aria-label="Filters"
                        className={
                          show || reason || brand || locale || phase
                            ? "applied"
                            : ""
                        }
                        onClick={() => H(!show)}
                      >
                        <ListFilter />
                      </button>
                    </div>
                    <div className="search">
                      <Search />
                      <input
                        placeholder="Search AWB, brand or city"
                        aria-label="Search conversations"
                        value={search}
                        onChange={(e) => S(e.target.value)}
                      />
                      {!search && <kbd>/</kbd>}
                      {search && (
                        <button aria-label="Clear search" onClick={() => S("")}>
                          <X />
                        </button>
                      )}
                    </div>
                    {show && (
                      <div className="filters">
                        <select
                          value={reason}
                          onChange={(e) => R(e.target.value)}
                        >
                          <option value="">All reasons</option>
                          {reasons.map((x) => (
                            <option value={x} key={x}>
                              {names[x]}
                            </option>
                          ))}
                        </select>
                        <select
                          value={brand}
                          onChange={(e) => Brand(e.target.value)}
                        >
                          <option value="">All brands</option>
                          {[...new Set(rows.map((r) => r.brand))].map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                        <select
                          value={locale}
                          onChange={(e) => L(e.target.value)}
                        >
                          <option value="">All languages</option>
                          {languages.map((x) => (
                            <option key={x} value={x}>
                              {langs[x]}
                            </option>
                          ))}
                        </select>
                        <select
                          value={phase}
                          onChange={(e) => P(e.target.value)}
                        >
                          <option value="">All states</option>
                          {Object.entries(states).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="tabs">
                      {["All", "Open", "Desk", "Closed"].map((k) => (
                        <button
                          key={k}
                          aria-pressed={filter === k}
                          className={filter === k ? "on" : ""}
                          onClick={() => F(k)}
                        >
                          {k}
                          {k === "Desk" && data.metrics.handoffs > 0
                            ? " " + data.metrics.handoffs
                            : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="scroller">
                    {list.map((r) => (
                      <button
                        className={"case " + (r.id === id ? "selected" : "")}
                        key={r.id}
                        onClick={() => open(r.id)}
                      >
                        <Face name={r.brand} />
                        <div className="grow">
                          <div className="between">
                            <b>{r.brand}</b>
                            <small>{stamp(r.updated)}</small>
                          </div>
                          <div className="sub">
                            {names[r.reason]} · {r.city}
                          </div>
                          <div className="casefoot">
                            <Badge r={r} />
                            <small>{langs[r.lang]}</small>
                          </div>
                        </div>
                      </button>
                    ))}
                    {!list.length && (
                      <div className="empty">
                        <Inbox />
                        No matching conversations
                        <button
                          onClick={() => {
                            F("All");
                            S("");
                            R("");
                            L("");
                            Brand("");
                            P("");
                            H(false);
                          }}
                        >
                          Clear filters
                        </button>
                        <button onClick={() => mainTab(1)}>
                          Browse the feed
                        </button>
                      </div>
                    )}
                  </div>
                </section>
                {c ? (
                  <>
                    <section className="thread panel">
                      <header>
                        <button
                          aria-label="Back to inbox"
                          className="mobile"
                          onClick={() => U("list")}
                        >
                          <ArrowLeft />
                        </button>
                        <Face name={c.brand} />
                        <div className="grow">
                          <b>{c.brand}</b>
                          <small>
                            {c.awb} · {langs[c.lang]}
                          </small>
                        </div>
                        <a
                          className="outline customer"
                          target="_blank"
                          rel="noopener"
                          href={"?chat=" + c.id}
                        >
                          Customer view
                          <ArrowUpRight />
                        </a>
                        <button
                          aria-label="Shipment details"
                          className="detailbtn"
                          onClick={() => U(mobile === "info" ? "chat" : "info")}
                        >
                          <ListFilter />
                        </button>
                      </header>
                      <Messages c={c} />
                      <Composer
                        c={c}
                        key={c.id + c.phase}
                        customer={false}
                        busy={busy}
                        action={mutate}
                      />
                    </section>
                    <Details
                      c={c}
                      busy={busy}
                      action={mutate}
                      back={() => U("chat")}
                    />
                  </>
                ) : (
                  <div className="empty panel welcome">
                    <PackageOpen />
                    <h2>{id ? "Opening case…" : "Start a rescue"}</h2>
                    <p>
                      Choose an existing shipment or create a synthetic one.
                    </p>
                    <button onClick={() => mainTab(1)} className="primary">
                      Browse NDR feed
                      <ArrowRight />
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
        <footer>
          <ShieldCheck size={14} /> Synthetic sandbox · Use sample details only{" "}
          <span>Relay / Dellivery operations</span>
        </footer>
      </main>
      {modal && <NewCase close={() => M(false)} onCreate={start} busy={busy} />}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
