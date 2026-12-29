import type { Summary } from "./metrics";
// Rules the client sets for a pilot. Every one is off until it is configured.
export const SLA = 1800000;
const IST = 19800000,
  HOUR = 3600000,
  DAY = 86400000;

// "21-9" means no first messages or reminders from 21:00 to 09:00 IST.
// "bad" is a setting nobody can read. It holds messages instead of guessing.
export type Quiet = { from: number; to: number } | "bad" | null;
export function parseQuiet(raw?: string): Quiet {
  if (!raw?.trim()) return null;
  const m = /^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/.exec(raw);
  const from = Number(m?.[1]),
    to = Number(m?.[2]);
  return m && from < 24 && to < 24 && from !== to ? { from, to } : "bad";
}
// The first moment at or after t when a customer may be messaged.
export function quietEnd(t: number, q: Quiet) {
  if (!q) return t;
  if (q === "bad") return t + HOUR;
  const midnight = Math.floor((t + IST) / DAY) * DAY - IST;
  const hour = (t - midnight) / HOUR;
  const { from, to } = q;
  if (from < to) return hour >= from && hour < to ? midnight + to * HOUR : t;
  if (hour >= from) return midnight + DAY + to * HOUR;
  return hour < to ? midnight + to * HOUR : t;
}
// The 30-minute promise starts when messaging is allowed.
export const contactDue = (at: number, q: Quiet) => quietEnd(at, q) + SLA;
export function contact(
  rows: Pick<Summary, "at" | "start">[],
  queued: number,
  pilotStart: number,
  q: Quiet,
) {
  const recent = rows.filter((r) => r.at >= pilotStart);
  return {
    onTime: recent.filter((r) => r.start <= contactDue(r.at, q)).length,
    eligible: recent.length + queued,
  };
}

// Part of the new failures can stay on the old process for comparison.
// The shipment number decides, so a second failure keeps the same group.
export const holdoutShare = (raw?: string) => {
  const n = Number(raw);
  return n > 0 ? Math.min(50, n) : 0;
};
export const armOf = (hash: string, percent: number) =>
  (parseInt(hash.slice(0, 8), 16) % 10000) / 100 < percent
    ? ("control" as const)
    : ("relay" as const);

export type Arm = {
  parcels: number;
  delivered: number;
  returned: number;
};
// Share of parcels sent back, among those with a final scan.
export const returnRate = (a?: Arm) =>
  a && a.delivered + a.returned
    ? (100 * a.returned) / (a.delivered + a.returned)
    : null;

export type Alert = {
  kind: "late" | "tms" | "write" | "send" | "setup";
  text: string;
};
const people = (n: number) => n + (n === 1 ? " customer" : " customers");
export function alerts(s: {
  late: number;
  tmsDownFor: number;
  unsaved: number;
  unsent: number;
  setup: string[];
}): Alert[] {
  const list: Alert[] = s.setup.map((text) => ({ kind: "setup", text }));
  if (s.tmsDownFor >= 180000)
    list.push({
      kind: "tms",
      text:
        "The TMS has not answered for " +
        Math.floor(s.tmsDownFor / 60000) +
        " min. New failures are not coming in.",
    });
  if (s.late)
    list.push({
      kind: "late",
      text: people(s.late) + " not contacted within 30 minutes.",
    });
  if (s.unsaved)
    list.push({
      kind: "write",
      text:
        s.unsaved +
        (s.unsaved === 1 ? " change is" : " changes are") +
        " not saved in the TMS. Check them in the inbox.",
    });
  if (s.unsent)
    list.push({
      kind: "send",
      text:
        s.unsent +
        (s.unsent === 1 ? " message" : " messages") +
        " could not be delivered to customers.",
    });
  return list;
}
