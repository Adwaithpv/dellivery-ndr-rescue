import type { Chat } from "./agent";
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
    at: c.at,
    start: c.start,
    phase: c.phase,
    outcome: c.outcome,
    verified: c.verified,
    answered: !!c.answered,
    updated: Math.max(c.log.at(-1)!.at, last.at),
    preview: last.private
      ? "Address details · private"
      : last.text.slice(0, 130),
    outbound: c.messages.filter((x) => x.role !== "customer").length,
  };
}
export type Summary = ReturnType<typeof summary>;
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
