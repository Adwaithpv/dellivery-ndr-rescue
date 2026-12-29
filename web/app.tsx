import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeft,
  ExternalLink,
  Info,
  ListFilter,
  LogOut,
  Plus,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import type { Summary } from "../src/metrics";
import { languages, reasons } from "../src/tms";
import { CustomerReply, DeskReply, Facts, Messages, Route } from "./case";
import {
  answerOrder,
  api,
  ApiError,
  callOrder,
  ended,
  hour,
  langNames,
  langTags,
  need,
  phaseNames,
  reasonNames,
  rupees,
  since,
  span,
  stamp,
  status,
  tone,
  type Data,
  type Detail,
} from "./lib";
import { brandColour, livery, Truck } from "./brand";
import { Feed, NewCase, Performance, SignIn } from "./views";
import "@fontsource-variable/anek-latin/wdth.css";
import "@fontsource-variable/anek-devanagari/wght.css";
import "@fontsource-variable/anek-tamil/wght.css";
import "./style.css";

const uuid = /^[a-f0-9-]{36}$/;
const chat = new URLSearchParams(location.search).get("chat") || "";
const customerId = uuid.test(chat) ? chat : "";
const linked = () => {
  const id = location.hash.replace("#case=", "");
  return uuid.test(id) ? id : "";
};
const noFilters = { reason: "", brand: "", lang: "", phase: "" };

function Queue({
  rows,
  id,
  open,
  browse,
}: {
  rows: Summary[];
  id: string;
  open: (id: string) => void;
  browse: () => void;
}) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(noFilters);
  const [show, setShow] = useState(false);
  const [finished, setFinished] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).matches("input,select,textarea");
      if (e.key !== "/" || e.ctrlKey || e.metaKey || typing) return;
      if (!box.current?.offsetWidth || document.querySelector("dialog")) return;
      e.preventDefault();
      box.current.focus();
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);
  const filtered = Object.values(filters).some(Boolean);
  const list = rows.filter(
    (r) =>
      (!filters.phase || r.phase === filters.phase) &&
      (!filters.lang || r.lang === filters.lang) &&
      (!filters.brand || r.brand === filters.brand) &&
      (!filters.reason || r.reason === filters.reason) &&
      [
        r.awb,
        r.brand,
        reasonNames[r.reason],
        r.city,
        langNames[r.lang],
        status(r),
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const waiting = answerOrder(list);
  const calls = callOrder(list);
  const done = list.filter((r) => !need(r) && ended(r.phase));
  const going = list.filter((r) => !need(r) && !ended(r.phase));
  // A search or filter should never hide its own results.
  const unfolded = finished || filtered || !!search.trim();
  const select = (
    key: keyof typeof noFilters,
    all: string,
    choices: [string, string][],
  ) => (
    <select
      aria-label={all}
      value={filters[key]}
      onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
    >
      <option value="">{all}</option>
      {choices.map(([value, name]) => (
        <option key={value} value={value}>
          {name}
        </option>
      ))}
    </select>
  );
  const row = (r: Summary) => (
    <li key={r.id}>
      <button
        className={"row" + (need(r) ? " stuck" : "")}
        aria-current={r.id === id}
        onClick={() => open(r.id)}
      >
        <span className="between">
          <b>{r.brand}</b>
          <time>
            {need(r) ? span(Date.now() - since(r)) : stamp(r.updated)}
          </time>
        </span>
        <span className="about">
          {reasonNames[r.reason]}, {r.city}
        </span>
        <span className="between">
          <Route c={r} />
          <span className="state">
            {need(r) === "silent"
              ? (r.attempt > 1 ? r.attempt + " failed tries" : "1 failed try") +
                (r.value ? ", " + rupees(r.value) : "")
              : status(r)}
          </span>
          <span className="lang">{langNames[r.lang]}</span>
        </span>
      </button>
    </li>
  );
  return (
    <section className="queue" aria-label="Conversations">
      <div className="tools">
        <input
          ref={box}
          className="search"
          type="search"
          placeholder="Search number, brand or city"
          aria-label="Search conversations"
          aria-keyshortcuts="/"
          title="Press / to search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          className={"icon" + (filtered ? " applied" : "")}
          aria-label="Filters"
          title="Filters"
          aria-expanded={show}
          onClick={() => setShow(!show)}
        >
          <ListFilter />
        </button>
        {show && (
          <div className="filters">
            {select(
              "reason",
              "All reasons",
              reasons.map((x) => [x, reasonNames[x]]),
            )}
            {select(
              "brand",
              "All brands",
              [...new Set(rows.map((r) => r.brand))].sort().map((x) => [x, x]),
            )}
            {select(
              "lang",
              "All languages",
              languages.map((x) => [x, langNames[x]]),
            )}
            {select("phase", "All states", Object.entries(phaseNames))}
          </div>
        )}
      </div>
      <div className="scroll">
        {rows.length > 0 &&
          !filtered &&
          !search &&
          (waiting.length > 0 || !calls.length) && (
            <h2 className={waiting.length ? "stuck" : ""}>
              Waiting for you <span>{waiting.length}</span>
            </h2>
          )}
        {(filtered || search) && waiting.length > 0 && (
          <h2 className="stuck">
            Waiting for you <span>{waiting.length}</span>
          </h2>
        )}
        {waiting.length > 0 ? (
          <ul>{waiting.map(row)}</ul>
        ) : (
          rows.length > 0 &&
          !filtered &&
          !search &&
          !calls.length && (
            <p className="clear">Nobody is waiting. Relay has the rest.</p>
          )
        )}
        {calls.length > 0 && (
          <>
            <h2
              className="stuck"
              title="No reply to two messages. Most failed tries first, then the highest value."
            >
              To call <span>{calls.length}</span>
            </h2>
            <ul>{calls.map(row)}</ul>
          </>
        )}
        {going.length > 0 && (
          <>
            <h2>
              In progress <span>{going.length}</span>
            </h2>
            <ul>{going.map(row)}</ul>
          </>
        )}
        {done.length > 0 && (
          <>
            <h2>
              <button
                aria-expanded={unfolded}
                onClick={() => setFinished(!finished)}
              >
                Finished <span>{done.length}</span>
              </button>
            </h2>
            {unfolded && <ul>{done.map(row)}</ul>}
          </>
        )}
        {!list.length && (
          <div className="empty">
            {rows.length ? (
              <>
                <p>No conversation matches.</p>
                <button
                  className="secondary"
                  onClick={() => {
                    setSearch("");
                    setFilters(noFilters);
                  }}
                >
                  Clear search and filters
                </button>
              </>
            ) : (
              <>
                <p>
                  No conversations yet. New failures appear here by themselves.
                </p>
                <button className="secondary" onClick={browse}>
                  Pick one from the NDR feed
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function App() {
  const [data, setData] = useState<Data>();
  const [tab, setTab] = useState(0);
  const [id, setId] = useState(customerId || linked());
  const [current, setCurrent] = useState<Detail>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState(linked() ? "chat" : "list");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [spinning, spin] = useState(false);
  const request = useRef(0);
  const feed = tab === 1;

  const refresh = async () => {
    const n = ++request.current;
    try {
      const [d, c] = await Promise.all([
        customerId
          ? undefined
          : api(
              feed
                ? "desk?q=" + encodeURIComponent(search) + "&page=" + page
                : "desk",
            ),
        id ? api("cases/" + id) : undefined,
      ]);
      if (request.current !== n) return;
      setOffline(false);
      setSignedOut(false);
      if (c) setCurrent(c);
      if (d) {
        setData(d);
        // Open on the person who has waited longest.
        if (!id && d.rows.length)
          setId(
            (answerOrder(d.rows)[0] ?? callOrder(d.rows)[0] ?? d.rows[0]).id,
          );
      }
    } catch (e) {
      if (request.current !== n) return;
      if (e instanceof ApiError && e.code === "SIGN_IN") setSignedOut(true);
      else setOffline(true);
    }
  };
  useEffect(() => {
    refresh();
    const timer = setInterval(
      () => !document.hidden && !busy && !signedOut && refresh(),
      feed ? 60000 : 8000,
    );
    return () => clearInterval(timer);
  }, [id, feed, feed ? search : "", page, busy, signedOut]);

  const open = (key: string) => {
    setId(key);
    setView("chat");
    setError("");
    history.replaceState(null, "", "#case=" + key);
  };
  const mutate = async (body: object, create = false) => {
    setBusy(true);
    setError("");
    request.current++;
    try {
      const c = await api(create ? "start" : "cases/" + id, body);
      request.current++;
      setCurrent(c);
      if (create) {
        setCreating(false);
        setTab(0);
        open(c.id);
      }
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === "SIGN_IN") setSignedOut(true);
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const start = (body: object) => mutate(body, true);
  const c = current?.id === id ? current : undefined;
  const waiting = data?.rows.filter((r) => need(r)).length ?? 0;
  useEffect(() => {
    if (customerId) {
      if (c) document.title = c.brand + " delivery";
      if (c) document.documentElement.lang = langTags[c.lang];
      if (c)
        document
          .querySelector("meta[name=theme-color]")
          ?.setAttribute("content", brandColour(c.brand));
    } else document.title = (waiting ? "(" + waiting + ") " : "") + "Relay";
  }, [waiting, c?.lang, c?.brand]);

  const alert = error && !creating && (
    <div role="alert" className="alert">
      {error}
      <button
        className="icon"
        aria-label="Dismiss"
        onClick={() => setError("")}
      >
        <X />
      </button>
    </div>
  );
  if (customerId)
    return (
      <main className="customer-page" style={livery(c?.brand)}>
        <header>
          <h1>{c ? c.brand : "Your delivery"}</h1>
          <p>
            {c
              ? "Dellivery, " + c.awb
              : offline
                ? "Can’t open this chat. Check the link or try again."
                : "Opening your chat"}
          </p>
          <Truck />
        </header>
        {c && (
          <>
            <Messages c={c} customer />
            <CustomerReply c={c} busy={busy} action={mutate} />
          </>
        )}
        {!c?.messages.some((m) => m.receipt) && (
          <small>Sandbox chat. Don’t share real details.</small>
        )}
        {alert}
      </main>
    );
  if (signedOut)
    return (
      <SignIn
        done={() => {
          setError("");
          setSignedOut(false);
        }}
      />
    );
  return (
    <>
      <header className="top">
        <div className="logo">
          <img src="/mark.svg" alt="" />
          Relay
        </div>
        <nav aria-label="Main">
          {["Inbox", "NDR feed", "Performance"].map((name, i) => (
            <button
              key={name}
              aria-current={tab === i ? "page" : undefined}
              onClick={() => {
                setTab(i);
                setPage(1);
                setSearch("");
                setView("list");
              }}
            >
              {name}
              {i === 0 && waiting > 0 && (
                <span aria-label={waiting + " waiting"}>{waiting}</span>
              )}
            </button>
          ))}
        </nav>
        <p
          className={"sync" + (offline || data?.problem ? " trouble" : "")}
          role="status"
        >
          {offline
            ? "Can’t reach the desk. Retrying."
            : data?.problem ||
              (data?.feed
                ? (data.quietUntil
                    ? "Quiet hours until " + hour(data.quietUntil)
                    : "TMS sandbox") +
                  ", synced " +
                  hour(data.feed.at)
                : "Connecting to the TMS")}
        </p>
        <button
          className={"icon refresh" + (spinning ? " spinning" : "")}
          aria-label="Refresh"
          title="Refresh"
          disabled={spinning}
          onClick={async () => {
            spin(true);
            await Promise.all([
              refresh(),
              new Promise((r) => setTimeout(r, 500)),
            ]);
            spin(false);
          }}
        >
          <RefreshCw />
        </button>
        <button className="secondary" onClick={() => setCreating(true)}>
          <Plus />
          New case
        </button>
        {data?.login && (
          <button
            className="secondary leave"
            aria-label={"Sign out " + data.who}
            title={"Signed in as " + data.who}
            onClick={async () => {
              await api("logout", {}).catch(() => {});
              setData(undefined);
              setCurrent(undefined);
              setSignedOut(true);
            }}
          >
            <LogOut />
            <span>Sign out {data.who}</span>
          </button>
        )}
      </header>
      {data && data.alerts.length > 0 && (
        <ul className="notices" role="status">
          {data.alerts.map((a) => (
            <li key={a.kind + a.text}>
              <TriangleAlert />
              {a.text}
            </li>
          ))}
        </ul>
      )}
      <main className={tab === 0 ? "inbox " + view : "page"}>
        <h1 className="hidden">
          {["Rescue inbox", "NDR feed", "Performance"][tab]}
        </h1>
        {!data ? (
          <p className="empty">
            {offline
              ? "The desk is not responding. Retrying every few seconds."
              : "Loading cases"}
          </p>
        ) : tab === 2 ? (
          <Performance data={data} />
        ) : feed ? (
          <Feed
            data={data}
            busy={busy}
            page={page}
            setPage={setPage}
            search={search}
            setSearch={(s) => {
              setPage(1);
              setSearch(s);
            }}
            start={start}
          />
        ) : (
          <>
            <Queue
              rows={data.rows}
              id={id}
              open={open}
              browse={() => setTab(1)}
            />
            {c ? (
              <>
                <section className="thread" aria-label={"Case " + c.brand}>
                  <header className={"band " + tone(c)}>
                    <button
                      className="icon back"
                      aria-label="Back to the list"
                      onClick={() => setView("list")}
                    >
                      <ArrowLeft />
                    </button>
                    <div>
                      <h2>{c.brand}</h2>
                      <p>
                        {reasonNames[c.reason]} in {c.city}
                      </p>
                    </div>
                    <a target="_blank" rel="noopener" href={"?chat=" + c.id}>
                      Customer view
                      <ExternalLink />
                    </a>
                    <button
                      className="icon more"
                      aria-label="Shipment details"
                      aria-pressed={view === "info"}
                      onClick={() => setView(view === "info" ? "chat" : "info")}
                    >
                      {view === "info" ? <X /> : <Info />}
                    </button>
                    <Route c={c} />
                  </header>
                  <Messages c={c} />
                  <DeskReply
                    key={c.id}
                    c={c}
                    busy={busy}
                    action={mutate}
                    sandbox={!data.channel}
                  />
                </section>
                <Facts c={c} busy={busy} action={mutate} />
              </>
            ) : (
              <div className="empty welcome">
                <img src="/dispatch.svg" alt="" />
                <p>
                  {id
                    ? "Opening the case"
                    : "Start with a made-up case to see how Relay talks to a customer."}
                </p>
                {!id && (
                  <button className="primary" onClick={() => setCreating(true)}>
                    New case
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </main>
      {alert}
      {creating && (
        <NewCase
          close={() => {
            setCreating(false);
            setError("");
          }}
          start={start}
          busy={busy}
          error={error}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
