import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { stage } from "../src/metrics";
import { returnRate } from "../src/policy";
import { languages, reasons, type Language, type Reason } from "../src/tms";
import {
  api,
  langNames,
  moment,
  percent,
  reasonNames,
  span,
  type Data,
} from "./lib";
import type { Arm } from "../src/policy";

const MEDIAN_TARGET = 7200000,
  // Below this many final scans in a group a difference means little.
  ENOUGH = 100;
export function Performance({ data }: { data: Data }) {
  const m = data.metrics;
  const { onTime, eligible } = data.contact;
  const { relay, control, retries } = data.outcomes;
  const returned = returnRate(relay);
  const missed = returnRate(retries);
  const scanned = (a?: Arm) => (a ? a.delivered + a.returned : 0);
  const reached = [1, 2, 3, 4].map(
    (n) => data.rows.filter((r) => stage(r) >= n).length,
  );
  const mix = reasons
    .map((k) => ({ k, n: data.rows.filter((r) => r.reason === k).length }))
    .sort((a, b) => b.n - a.n);
  const most = Math.max(1, ...mix.map((x) => x.n));
  const goals = [
    {
      name: "Contact within 30 minutes",
      now: percent(eligible ? (100 * onTime) / eligible : null),
      target: "Target 100%",
      fill: eligible ? onTime / eligible : null,
      note:
        onTime +
        " of " +
        eligible +
        " new failures reached in time. " +
        data.queued +
        " still queued.",
    },
    {
      name: "Median time to settle",
      now: span(m.median),
      target: "Target under 2 h",
      fill: m.median == null ? null : Math.min(1, m.median / MEDIAN_TARGET),
      note: "From the failed attempt to a change saved in the TMS. The bar shows how much of the two hours is used.",
    },
    {
      name: "Parcels returned to sender",
      now: returned == null ? "Not known yet" : percent(returned),
      target: "Target below 24%, was 31%",
      fill: returned == null ? null : returned / 100,
      note:
        relay && returned != null
          ? relay.returned +
            " of " +
            scanned(relay) +
            " parcels with a final scan went back. " +
            (relay.parcels - scanned(relay)) +
            " still without one."
          : "Needs final scans from the courier.",
    },
    {
      name: "Second attempts delivered",
      now: missed == null ? "Not known yet" : percent(100 - missed),
      target: "Target above 70%",
      fill: missed == null ? null : 1 - missed / 100,
      note:
        missed == null
          ? "Needs final scans from the courier. A booking alone does not prove delivery."
          : retries.delivered +
            " of " +
            scanned(retries) +
            " booked parcels with a final scan were delivered. " +
            (retries.parcels - scanned(retries)) +
            " still without one.",
    },
  ];
  return (
    <>
      <section className="band hero">
        <h2>How far failed parcels got</h2>
        <ol className="route large counts">
          {[
            ["Failed", eligible ? m.contacted + data.queued : m.contacted],
            ["Contacted", reached[0]],
            ["Replied", reached[1]],
            ["Agreed", reached[2]],
            ["Settled", reached[3]],
          ].map(([name, n]) => (
            <li className="on" key={name}>
              <strong>{n}</strong>
              <b>{name}</b>
            </li>
          ))}
        </ol>
        <p>
          {m.rescues} of {m.contacted} contacted parcels were rescued, a rate of{" "}
          {percent(m.rate)}. A rescue is a new slot or a corrected address saved
          in the TMS. Another {m.returns} settled as returns, {m.links}{" "}
          {m.links === 1 ? "waits" : "wait"} for payment and {m.optouts} opted
          out.
        </p>
      </section>
      <div className="report">
        <section>
          <h2>Pilot targets</h2>
          <p>Contact time counts failures since {moment(data.pilotStart)}.</p>
          {goals.map((g) => (
            <div className="goal" key={g.name}>
              <div className="between">
                <h3>{g.name}</h3>
                <strong className={g.fill == null ? "unknown" : ""}>
                  {g.now}
                </strong>
              </div>
              {g.fill != null && (
                <div className="bar" aria-hidden="true">
                  <i style={{ width: 100 * g.fill + "%" }} />
                </div>
              )}
              <p>
                {g.target}. {g.note}
              </p>
            </div>
          ))}
        </section>
        <section>
          <h2>Why deliveries failed</h2>
          <p>All {m.contacted} conversations, by the courier’s reason.</p>
          {mix.map(({ k, n }) => (
            <div className="reason" key={k}>
              <span>{reasonNames[k]}</span>
              <div className="bar" aria-hidden="true">
                <i style={{ width: (100 * n) / most + "%" }} />
              </div>
              <b>{n}</b>
            </div>
          ))}
          <h2 className="later">Relay and the old process</h2>
          {control && relay ? (
            <>
              <p>
                {data.holdout > 0
                  ? data.holdout + "% of new failures stay on the old process. "
                  : "No new parcels are joining the comparison group. "}
                This is the share of each group that went back.
              </p>
              {(
                [
                  ["With Relay", relay],
                  ["Old process", control],
                ] as const
              ).map(([name, arm]) => {
                const rate = returnRate(arm);
                return (
                  <div className="reason versus" key={name}>
                    <span>
                      {name}
                      <small>
                        {scanned(arm)} final{" "}
                        {scanned(arm) === 1 ? "scan" : "scans"}
                      </small>
                    </span>
                    <div className="bar" aria-hidden="true">
                      <i style={{ width: (rate ?? 0) + "%" }} />
                    </div>
                    <b>{percent(rate)}</b>
                  </div>
                );
              })}
              {Math.min(scanned(relay), scanned(control)) < ENOUGH && (
                <p>
                  Too early to compare. Wait for {ENOUGH} final scans in each
                  group.
                </p>
              )}
            </>
          ) : (
            <p>
              No comparison group is running, so a drop in returns can’t be
              credited to Relay.
            </p>
          )}
          <h2 className="later">Cost per rescue</h2>
          <strong className="figure">
            {m.perRescue == null ? "–" : "₹" + m.perRescue.toFixed(2)}
          </strong>
          <p>
            ₹{m.cost.toFixed(2)} spent on hosting and messages for {m.rescues}{" "}
            {m.rescues === 1 ? "rescue" : "rescues"}. Staff time is not
            included. Above ₹10, ask finance to review.
          </p>
        </section>
      </div>
    </>
  );
}

export function Feed({
  data,
  busy,
  page,
  setPage,
  search,
  setSearch,
  start,
}: {
  data: Data;
  busy: boolean;
  page: number;
  setPage: (n: number) => void;
  search: string;
  setSearch: (s: string) => void;
  start: (body: object) => void;
}) {
  const pages = Math.max(1, Math.ceil(data.size / 50));
  // Wait for a pause in typing before asking the desk again.
  const [draft, set] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => draft !== search && setSearch(draft), 250);
    return () => clearTimeout(timer);
  }, [draft]);
  return (
    <>
      <header className="band hero between">
        <div>
          <h2>{data.size.toLocaleString("en-IN")} not contacted</h2>
          <p>
            Older failures that Relay did not message by itself.{" "}
            {data.queued > 0 &&
              data.queued + " new ones are queued and go out next."}
          </p>
        </div>
        <input
          className="search"
          type="search"
          placeholder="Search number, brand, city or reason"
          aria-label="Search the NDR feed"
          value={draft}
          onChange={(e) => set(e.target.value)}
        />
      </header>
      <div className="feed">
        {data.backlog.length ? (
          <table>
            <thead>
              <tr>
                {[
                  "Brand",
                  "Reason",
                  "City",
                  "Language",
                  "Failed",
                  "Number",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
                <th>
                  <span className="hidden">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.backlog.map((r) => (
                <tr key={r.awb}>
                  <td>{r.brand}</td>
                  <td>{reasonNames[r.reason]}</td>
                  <td>{r.city}</td>
                  <td>{langNames[r.lang] || "Not known"}</td>
                  <td>{moment(r.at)}</td>
                  <td>{r.awb}</td>
                  <td>
                    {r.held ? (
                      <span title="Handled the usual way, outside Relay">
                        Comparison group
                      </span>
                    ) : (
                      <button
                        className="secondary"
                        disabled={busy}
                        aria-label={"Start chat for " + r.brand + " " + r.awb}
                        onClick={() => start({ awb: r.awb })}
                      >
                        Start chat
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="empty">
            {!data.feed
              ? "Loading the first page from the TMS."
              : search
                ? "Nothing matches “" + search + "”. Try a shorter word."
                : "Every open failure has been contacted."}
          </p>
        )}
        {pages > 1 && (
          <nav className="pager" aria-label="Pages">
            <button
              className="secondary"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button
              className="secondary"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </nav>
        )}
      </div>
    </>
  );
}

export function NewCase({
  close,
  start,
  busy,
  error,
}: {
  close: () => void;
  start: (body: object) => void;
  busy: boolean;
  error: string;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState<Reason>(reasons[0]);
  const [lang, setLang] = useState<Language>("en");
  // A native modal keeps focus inside, closes on Escape and restores focus.
  useEffect(() => box.current?.showModal(), []);
  const choice = <T extends string>(
    legend: string,
    list: readonly T[],
    names: Record<T, string>,
    value: T,
    set: (v: T) => void,
  ) => (
    <fieldset>
      <legend>{legend}</legend>
      {list.map((x) => (
        <label key={x}>
          <input
            type="radio"
            name={legend}
            checked={value === x}
            onChange={() => set(x)}
          />
          {names[x]}
        </label>
      ))}
    </fieldset>
  );
  return (
    <dialog
      ref={box}
      onClose={close}
      aria-labelledby="new-case"
      onClick={(e) => e.target === box.current && box.current.close()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start({ reason, lang });
        }}
      >
        <div className="between">
          <h2 id="new-case">New case</h2>
          <button
            type="button"
            className="icon"
            aria-label="Close"
            onClick={() => box.current?.close()}
          >
            <X />
          </button>
        </div>
        <p>
          Creates a made-up failed delivery in the sandbox and opens its chat.
          Don’t enter real customer details.
        </p>
        {choice(
          "Why did the delivery fail?",
          reasons,
          reasonNames,
          reason,
          setReason,
        )}
        {choice("Customer’s language", languages, langNames, lang, setLang)}
        {error && (
          <p className="problem" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Creating case" : "Create case"}
        </button>
      </form>
    </dialog>
  );
}

export function SignIn({ done }: { done: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="signin">
      <header className="band">
        <h1>Relay desk</h1>
        <p>Sign in to see customer chats.</p>
      </header>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          setBusy(true);
          setError("");
          try {
            await api("login", {
              name: form.get("name"),
              passphrase: form.get("passphrase"),
            });
            done();
          } catch (x) {
            setError((x as Error).message);
            setBusy(false);
          }
        }}
      >
        <label>
          Your name
          <input name="name" autoComplete="username" required autoFocus />
        </label>
        <label>
          Passphrase
          <input
            name="passphrase"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p className="problem" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Signing in" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
