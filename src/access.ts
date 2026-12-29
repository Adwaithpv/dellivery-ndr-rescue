import { createHash, createHmac, timingSafeEqual } from "node:crypto";
// Desk sign-in. DESK_OPERATORS holds "Name=passphrase" pairs split by ";".
// Once it has any content the desk is locked, even if no pair is usable.
const SHIFT = 12 * 3600000;
const COOKIE = "relay_desk";
const hash = (s: string) => createHash("sha256").update(s).digest();
export const same = (a: string, b: string) => timingSafeEqual(hash(a), hash(b));
export const locked = (raw?: string) => !!raw?.trim();
export function operators(raw = "") {
  const list = new Map<string, string>();
  for (const pair of raw.split(";")) {
    const at = pair.indexOf("=");
    const name = pair.slice(0, at).trim(),
      pass = pair.slice(at + 1).trim();
    if (at > 0 && /^[\p{L}\p{M}\d .'-]{1,40}$/u.test(name) && pass.length >= 12)
      list.set(name, pass);
  }
  return list;
}
const sign = (secret: string, name: string, until: number, pass: string) =>
  createHmac("sha256", secret)
    .update(["desk", name, until, hash(pass).toString("hex")].join("|"))
    .digest("base64url");
export function signIn(
  raw: string | undefined,
  secret: string,
  name: unknown,
  pass: unknown,
  now = Date.now(),
) {
  if (typeof name !== "string" || typeof pass !== "string") return null;
  const list = operators(raw);
  const known = [...list.keys()].find(
    (k) => k.toLowerCase() === name.trim().toLowerCase(),
  );
  // Compare either way, so a wrong name costs the same time.
  const ok = same(list.get(known ?? "") ?? "no such operator", pass.trim());
  if (!known || !ok) return null;
  const until = now + SHIFT;
  const token = [
    Buffer.from(known).toString("base64url"),
    until,
    sign(secret, known, until, list.get(known)!),
  ].join(".");
  return { name: known, token };
}
// Removing an operator or changing their passphrase ends their session.
export function operatorOf(
  cookies: string | null,
  raw: string | undefined,
  secret: string,
  now = Date.now(),
) {
  const token = cookies
    ?.split(/;\s*/)
    .find((c) => c.startsWith(COOKIE + "="))
    ?.slice(COOKIE.length + 1);
  const [encoded, until, signature] = token?.split(".") ?? [];
  if (!signature || !(Number(until) > now)) return "";
  const name = Buffer.from(encoded, "base64url").toString();
  const pass = operators(raw).get(name);
  return pass && same(sign(secret, name, Number(until), pass), signature)
    ? name
    : "";
}
export const cookie = (token: string, https: boolean) =>
  `${COOKIE}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${token ? SHIFT / 1000 : 0}${https ? "; Secure" : ""}`;
export const bearer = (req: Request, token?: string) => {
  const given = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "");
  return !!token && !!given && same(given[1], token);
};
