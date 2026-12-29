import type { Chat } from "./agent";
// Why a case is waiting on a person, and since when.
export type Need = "handoff" | "silent" | "claimed" | "reply" | "write";
export function attention(c: Chat): { needs: Need | null; since: number } {
  const last = c.log.at(-1)!.at;
  // Four attempts is where the alarm stops retrying (see save in worker.ts).
  if (c.action && ["pending", "stopped"].includes(c.phase) && c.attempts >= 4)
    return { needs: "write", since: last };
  if (c.phase !== "human") return { needs: null, since: last };
  const paused = c.log.findLast((l) =>
    /^(?:Sent to desk|No reply|Desk took over)/.test(l.what),
  );
  const from = paused?.at ?? last;
  const answer = c.messages.findLastIndex(
    (m) => m.role === "desk" && m.at >= from,
  );
  if (answer >= 0) {
    const open = c.messages
      .slice(answer + 1)
      .find((m) => m.role === "customer");
    return open
      ? { needs: "reply", since: open.at }
      : { needs: null, since: c.messages[answer].at };
  }
  return {
    needs: paused?.what.startsWith("No reply")
      ? "silent"
      : paused?.what.startsWith("Desk")
        ? "claimed"
        : "handoff",
    since: from,
  };
}
// How far a parcel got: failed, contacted, replied, agreed, settled.
export const stage = (c: {
  phase: Chat["phase"];
  answered?: boolean;
  addressVerified?: boolean;
  linkSent?: boolean;
}) =>
  c.phase === "done"
    ? 4
    : c.phase === "pending" || c.addressVerified || c.linkSent
      ? 3
      : c.answered
        ? 2
        : 1;
export function summary(c: Chat) {
  const last = c.messages.at(-1)!;
  return {
    id: c.id,
    awb: c.awb,
    brand: c.brand,
    reason: c.reason,
    addressVerified: c.addressVerified,
    slotConfirmed: !!c.slotConsent,
    paymentPending:
      !!c.linkSent &&
      !c.paymentVerified &&
      !["done", "stopped", "closed"].includes(c.phase),
    lang: c.lang,
    city: c.address.city,
    attempt: c.attempt,
    value: c.value,
    at: c.at,
    start: c.start,
    phase: c.phase,
    outcome: c.outcome,
    verified: c.verified,
    answered: !!c.answered,
    linkSent: !!c.linkSent,
    ...attention(c),
    updated: Math.max(c.log.at(-1)!.at, last.at),
    preview: last.private
      ? "Address details · private"
      : last.text.slice(0, 130),
    outbound: c.messages.filter((x) => x.role !== "customer").length,
  };
}
export type Summary = ReturnType<typeof summary>;
type Waiting = {
  phase: Chat["phase"];
  outcome?: Chat["outcome"];
  answered?: boolean;
  needs?: Need | null;
  since?: number;
  updated?: number;
  at: number;
};
// Rows saved before `needs` existed still belong in the waiting or call group.
export const need = (r: Waiting): Need | null => {
  if (r.needs !== undefined || r.phase !== "human") return r.needs ?? null;
  return r.outcome === "no_reply" && !r.answered ? "silent" : "handoff";
};
export const since = (r: Waiting) => r.since ?? r.updated ?? r.at;
// People expecting an answer: longest wait first.
export const answerOrder = (rows: Summary[]) =>
  rows
    .filter((r) => need(r) && need(r) !== "silent")
    .sort((a, b) => since(a) - since(b));
// People to call: parcels closest to a return first, then the dearer ones.
export const callOrder = (rows: Summary[]) =>
  rows
    .filter((r) => need(r) === "silent")
    .sort(
      (a, b) =>
        b.attempt - a.attempt ||
        (b.value ?? 0) - (a.value ?? 0) ||
        since(a) - since(b),
    );
export function metrics(
  rows: Summary[],
  monthly = 0,
  message = 0,
  now = Date.now(),
) {
  const fresh = rows.filter(
    (r) => r.start - r.at <= 1800000 && r.start >= r.at,
  );
  const rescues = rows.filter(
    (r) =>
      r.verified &&
      (r.outcome === "address_update" || r.outcome === "reattempt"),
  ).length;
  const times = rows
    .filter(
      (r) =>
        r.verified &&
        ["rto", "address_update", "reattempt"].includes(r.outcome || ""),
    )
    .map((r) => Math.max(0, r.verified! - r.at))
    .sort((a, b) => a - b);
  const n = times.length,
    mid = Math.floor(n / 2);
  const cost =
    rows.reduce((sum, r) => sum + message * r.outbound, 0) +
    (rows.length
      ? (monthly *
          Math.max(
            1,
            (now - Math.min(...rows.map((r) => r.start))) / 86400000,
          )) /
        30
      : 0);
  return {
    contacted: rows.length,
    replied: rows.filter((r) => r.answered).length,
    rescues,
    resolved: n,
    within: fresh.length,
    median: n ? (times[mid] + times[Math.floor((n - 1) / 2)]) / 2 : null,
    rate: rows.length ? (100 * rescues) / rows.length : null,
    handoffs: rows.filter((r) => r.phase === "human").length,
    returns: rows.filter((r) => r.outcome === "rto").length,
    links: rows.filter((r) => r.paymentPending ?? r.outcome === "prepaid")
      .length,
    optouts: rows.filter((r) => r.phase === "stopped").length,
    cost,
    perRescue: rescues ? cost / rescues : null,
  };
}
