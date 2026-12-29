import { useEffect, useRef, useState } from "react";
import { Check, Copy, CornerUpLeft, RefreshCw, Send } from "lucide-react";
import { stage } from "../src/metrics";
import type { Summary } from "../src/metrics";
import { dateLabel } from "../src/messages";
import {
  active,
  customerText,
  day,
  describe,
  ended,
  history,
  hour,
  langNames,
  langTags,
  moment,
  need,
  reasonNames,
  receiptNames,
  rupees,
  span,
  since,
  status,
  suggestions,
  tone,
  type Act,
  type Detail,
} from "./lib";

const lastStop = (c: Detail | Summary) =>
  ended(c.phase) ? status(c) : "Settled";
/* The route line: how far this parcel got, and whether it is stuck on us. */
export function Route({ c }: { c: Detail | Summary }) {
  const at = stage(c);
  const over = ended(c.phase);
  const large = "messages" in c;
  const names = ["Failed", "Contacted", "Replied", "Agreed", lastStop(c)];
  const times = large
    ? [
        c.at,
        c.start,
        c.messages.find((m) => m.role === "customer")?.at,
        c.log.findLast((l) => l.what.startsWith("Customer confirmed"))?.at,
        over ? (c.verified ?? c.log.at(-1)!.at) : undefined,
      ]
    : [];
  return (
    <ol
      className={"route" + (large ? " large " : " ") + tone(c)}
      aria-label={
        "Progress: " +
        (over ? lastStop(c) : names[at] + ", step " + (at + 1) + " of 5")
      }
    >
      {names.map((name, i) => {
        const reached = i <= at || (over && i === 4);
        return (
          <li
            key={i}
            className={
              (reached ? "on" : "") + (i === at && !over ? " here" : "")
            }
          >
            {large && (
              <>
                <b>{name}</b>
                <small>
                  {(reached && times[i] && hour(times[i]!)) || "\u00a0"}
                </small>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function Messages({ c, customer }: { c: Detail; customer?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const toEnd = () => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  };
  useEffect(toEnd, [c.id, c.messages.length]);
  // On phones the pane is hidden until a case opens, so follow its size too.
  useEffect(() => {
    const watch = new ResizeObserver(() => atEnd.current && toEnd());
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  const own = customerText[c.lang];
  const names = customer
    ? { customer: own.you, desk: own.team, bot: own.assistant }
    : { customer: "Customer", desk: "Desk", bot: "Relay" };
  const today = day(c.start) === day(Date.now());
  return (
    <div
      className="messages"
      ref={box}
      onScroll={(e) => {
        const b = e.currentTarget;
        if (b.clientHeight)
          atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40;
      }}
      role="log"
      aria-label="Conversation"
      tabIndex={0}
    >
      <p className="date">
        {today ? (customer ? own.today : "Today") : day(c.start)}
      </p>
      {c.messages.map((m, i) => {
        const mine = customer ? m.role === "customer" : m.role !== "customer";
        const first = c.messages[i - 1]?.role !== m.role;
        return (
          <div className={"message " + m.role + (mine ? " mine" : "")} key={i}>
            {first && <b>{names[m.role]}</b>}
            <p lang={langTags[c.lang]}>{m.text}</p>
            <time
              dateTime={new Date(m.at).toISOString()}
              className={m.receipt === "failed" ? "failed" : undefined}
            >
              {hour(m.at)}
              {!customer && m.receipt && ", " + receiptNames[m.receipt]}
            </time>
          </div>
        );
      })}
    </div>
  );
}

function Field({
  label,
  send,
  busy,
  focus,
  onSend,
}: {
  label: string;
  send: string;
  busy: boolean;
  focus?: boolean;
  onSend: (text: string) => Promise<boolean>;
}) {
  const [text, set] = useState("");
  return (
    <form
      className="field"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!busy && text.trim() && (await onSend(text.trim()))) set("");
      }}
    >
      <input
        value={text}
        autoFocus={focus}
        readOnly={busy}
        maxLength={1200}
        placeholder={label}
        aria-label={label}
        onChange={(e) => set(e.target.value)}
      />
      <button className="primary" disabled={busy || !text.trim()}>
        <Send />
        {send}
      </button>
    </form>
  );
}

export function CustomerReply({
  c,
  busy,
  action,
  simulated,
}: {
  c: Detail;
  busy: boolean;
  action: Act;
  simulated?: boolean;
}) {
  const own = customerText[c.lang];
  const say = (text: string) => action({ op: "customer", text });
  if (!active(c.phase) && c.phase !== "human")
    return (
      <p className="over">{c.phase === "pending" ? own.checking : own.ended}</p>
    );
  const paused = c.phase === "human" && !c.resumesOnReply;
  return (
    <div className="reply" lang={simulated ? undefined : langTags[c.lang]}>
      {paused && !simulated && (
        <p className="paused" role="status">
          {own.waiting}
          {!c.operatorActive && (
            <button
              className="link"
              disabled={busy}
              onClick={() => action({ op: "resume" })}
            >
              {own.back}
            </button>
          )}
        </p>
      )}
      {!paused && (
        <div className="suggestions">
          {suggestions(c).map((x) => (
            <button
              key={x}
              lang={langTags[c.lang]}
              disabled={busy}
              onClick={() => say(x)}
            >
              {x}
            </button>
          ))}
        </div>
      )}
      <Field
        label={simulated ? "Write as the customer" : own.placeholder}
        send={simulated ? "Send" : own.send}
        busy={busy}
        onSend={say}
      />
    </div>
  );
}

export function DeskReply({
  c,
  busy,
  action,
  sandbox,
}: {
  c: Detail;
  busy: boolean;
  action: Act;
  sandbox: boolean;
}) {
  const claimed = useRef(false);
  const [playing, play] = useState(
    () => sessionStorage.getItem("play-customer") === "yes",
  );
  const human = c.phase === "human";
  const open = active(c.phase) || human;
  const toggle = () => {
    sessionStorage.setItem("play-customer", playing ? "no" : "yes");
    play(!playing);
  };
  return (
    <div className="deskbar">
      {human && c.busyElsewhere ? (
        <p>
          Another operator has this chat. It frees up five minutes after their
          last message.
        </p>
      ) : human ? (
        <>
          <div className="between">
            <p>
              Relay is paused.{" "}
              {c.lang === "en"
                ? "Your reply goes straight to the customer."
                : "The customer writes in " + langNames[c.lang] + "."}
            </p>
            <button
              className="link"
              disabled={busy}
              onClick={() => action({ op: "release" })}
            >
              <CornerUpLeft />
              Hand back to Relay
            </button>
          </div>
          <Field
            label="Reply as the desk"
            send="Send"
            busy={busy}
            focus={claimed.current}
            onSend={(text) => action({ op: "desk", text })}
          />
        </>
      ) : open ? (
        <div className="between">
          <p>Relay is answering this customer.</p>
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              claimed.current = true;
              action({ op: "claim" });
            }}
          >
            Take over chat
          </button>
        </div>
      ) : (
        <p>
          {c.phase === "pending"
            ? "Relay is checking this change in the TMS."
            : "This conversation has ended: " + status(c).toLowerCase() + "."}
        </p>
      )}
      {open && sandbox && (
        <div className={"simulator" + (playing ? " open" : "")}>
          <button className="link" aria-expanded={playing} onClick={toggle}>
            {playing ? "Stop playing the customer" : "Play the customer"}
          </button>
          {playing && (
            <CustomerReply c={c} busy={busy} action={action} simulated />
          )}
        </div>
      )}
    </div>
  );
}

function Awb({ value }: { value: string }) {
  const [note, set] = useState("");
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => set(""), 1900);
    return () => clearTimeout(timer);
  }, [note]);
  return (
    <button
      className="link awb"
      aria-label={"Copy shipment number " + value}
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => set("Copied"),
          () => set("Copy blocked"),
        )
      }
    >
      <span aria-live="polite">{note || value}</span>
      {note === "Copied" ? <Check /> : <Copy />}
    </button>
  );
}

/* What this case is waiting for, and on whom. */
function Next({ c, busy, action }: { c: Detail; busy: boolean; action: Act }) {
  const why = need(c);
  const wait = span(Date.now() - since(c));
  if (why === "write")
    return (
      <section className="next stuck">
        <h3>Not saved in the TMS</h3>
        <p>
          {c.plan && <b>{describe(c.plan, c.city)}. </b>}
          Relay tried four times. Check whether the TMS has it now.
        </p>
        <button
          className="primary"
          disabled={busy}
          onClick={() => action({ op: "reconcile" })}
        >
          <RefreshCw />
          Check the TMS
        </button>
      </section>
    );
  if (why)
    return (
      <section className="next stuck">
        <h3>
          {
            {
              handoff: "This customer needs a person",
              silent: "No reply to two messages",
              claimed: "The desk has this chat",
              reply: "The customer wrote back",
            }[why]
          }
        </h3>
        <p>
          {
            {
              handoff:
                "Read the last message, then reply or hand back to Relay.",
              silent:
                "Call them if you can. If they write back first, Relay picks up again.",
              claimed: "Relay stays quiet until you hand it back.",
              reply: "They are waiting for the desk to answer.",
            }[why]
          }
        </p>
        <p className="wait">Waiting {wait}</p>
      </section>
    );
  if (c.phase === "confirm" && c.plan)
    return (
      <section className="next">
        <h3>Waiting for the customer’s yes</h3>
        <p>
          <b>{describe(c.plan, c.city)}</b>
        </p>
        <p>Nothing changes in the TMS until they confirm.</p>
      </section>
    );
  if (c.phase === "done")
    return (
      <section className="next settled">
        <h3>Saved in the TMS</h3>
        <p>
          <b>
            {c.outcome === "reattempt" && c.date
              ? "Delivery on " + dateLabel("en", c.date) + ", " + c.slot
              : c.outcome === "rto"
                ? "Parcel is going back to the sender"
                : "Address corrected"}
          </b>
        </p>
        {c.verified && (
          <p>Checked against the shipment at {hour(c.verified)}.</p>
        )}
      </section>
    );
  if (c.linkSent && !c.paymentVerified && !ended(c.phase))
    return (
      <section className="next">
        <h3>Payment link sent, not paid yet</h3>
        <p>No delivery can be booked until the TMS shows the payment.</p>
      </section>
    );
  return null;
}

export function Facts({
  c,
  busy,
  action,
}: {
  c: Detail;
  busy: boolean;
  action: Act;
}) {
  const pin = c.log.findLast((l) => l.what.startsWith("Pincode"));
  return (
    <aside className="facts" aria-label="Shipment details">
      <Next c={c} busy={busy} action={action} />
      <section>
        <h3>Shipment</h3>
        <dl>
          <dt>Number</dt>
          <dd>
            <Awb key={c.awb} value={c.awb} />
          </dd>
          <dt>Problem</dt>
          <dd>{reasonNames[c.reason]}</dd>
          <dt>City</dt>
          <dd>{c.city}</dd>
          <dt>Attempts so far</dt>
          <dd>{c.attempt}</dd>
          {c.value && (
            <>
              <dt>Cash to collect</dt>
              <dd>{rupees(c.value)}</dd>
            </>
          )}
          <dt>Language</dt>
          <dd>{langNames[c.lang]}</dd>
          <dt>Failed</dt>
          <dd>{moment(c.at)}</dd>
          {pin && (
            <>
              <dt>PIN check</dt>
              <dd>
                {pin.what.includes("verified")
                  ? "We deliver there"
                  : pin.what.includes("format")
                    ? "Not a valid PIN"
                    : "Outside our area"}
              </dd>
            </>
          )}
        </dl>
      </section>
      <section>
        <h3>Activity timeline</h3>
        <ol className="history">
          {c.log
            .slice()
            .reverse()
            .map((x, i) => (
              <li key={c.log.length - i}>
                {history(x.what)}
                <time dateTime={new Date(x.at).toISOString()}>
                  {moment(x.at)}
                </time>
              </li>
            ))}
        </ol>
      </section>
    </aside>
  );
}
