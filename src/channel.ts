import type { Chat } from "./agent";
import { say } from "./messages";
import type { Language } from "./tms";
/* The connection to a messaging provider such as WhatsApp. Relay sends the
   shipment number and the text to one gateway URL. The gateway looks up the
   phone number, so Relay never stores or sends one. */
export type Outgoing = {
  id: string;
  awb: string;
  lang: Language;
  kind: "opening" | "reminder" | "reply" | "desk" | "stop";
  // Providers need an approved template to start a conversation.
  template?: string;
  text: string;
};
export type Receipt = "queued" | "sent" | "delivered" | "read" | "failed";
export const MAX_TRIES = 5;
// Messages the customer has not been sent yet. Only chats opened while the
// channel was on carry a cursor, so older chats are never sent by surprise.
export function unsent(c: Chat): (Outgoing & { seq: number })[] {
  if (c.sent === undefined) return [];
  return c.messages
    .map((m, seq) => ({ m, seq }))
    .slice(c.sent)
    .filter(({ m }) => m.role !== "customer")
    .map(({ m, seq }) => {
      const kind =
        m.role === "desk"
          ? "desk"
          : seq === 0
            ? "opening"
            : m.text === say(c.lang, "remind")
              ? "reminder"
              : m.text === say(c.lang, "stop")
                ? "stop"
                : "reply";
      return {
        seq,
        id: c.id + "." + seq,
        awb: c.awb,
        lang: c.lang,
        kind,
        template:
          kind === "opening"
            ? "opening." + (c.clue ?? c.reason).toLowerCase()
            : kind === "reminder"
              ? "reminder"
              : undefined,
        text: m.text,
      };
    });
}
export async function send(
  url: string,
  token: string,
  m: Outgoing,
  http: typeof fetch = fetch,
): Promise<"sent" | "retry" | "failed"> {
  try {
    const res = await http(url, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        "Idempotency-Key": m.id,
      },
      body: JSON.stringify(m),
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) return "sent";
    return res.status >= 500 || [408, 425, 429].includes(res.status)
      ? "retry"
      : "failed";
  } catch {
    return "retry";
  }
}
const order: Receipt[] = ["queued", "sent", "delivered", "read"];
// Receipts can arrive late or out of order. Never step backwards.
export const newer = (from: Receipt, to: Receipt) =>
  to === "failed"
    ? !["delivered", "read"].includes(from)
    : order.includes(to) && order.indexOf(to) > order.indexOf(from);
