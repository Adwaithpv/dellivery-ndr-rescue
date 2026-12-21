export type Slot = "morning" | "afternoon" | "evening";
export const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const DAY = 86400000;
export function options(now: number) {
  const base = now + 19800000;
  return [0, 1, 2, 3]
    .map((i) => base + i * DAY)
    .filter((t) => new Date(t).getUTCDay() !== 0)
    .map(iso);
}
export function schedule(t: string, now: number) {
  const correction = t.split(
    /\b(?:but|instead try|rather|actually)\b|लेकिन|ஆனால்/i,
  );
  if (correction.length > 1) t = correction.at(-1)!;
  // Ignore explicitly rejected alternatives before looking for the requested one.
  t = t.replace(
    /\b(?:not|skip|except|instead of|rather than)\s+(?:the\s+)?(?:morning|afternoon|evening|tomorrow|today|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b|(?:subah|shaam|dopahar|kal|aaj)\s+nahi[n]?|(?:सुबह|शाम|दोपहर|कल|आज)\s+नहीं|(?:காலை|மதியம்|மாலை)\s+வேண்டாம்/gi,
    " ",
  );
  const base = now + 19800000;
  const day = /(\d{4}-\d\d?-\d\d?)/.exec(t);
  const relative = /(\d+)\s*(?:days?|din|दिन|நாள்)/i.exec(t);
  const weekday = [
    /sunday|रविवार|ஞாயிறு|ravivar/i,
    /monday|सोमवार|திங்கள்/i,
    /tuesday|मंगलवार|செவ்வாய்/i,
    /wednesday|बुधवार|புதன்/i,
    /thursday|गुरुवार|வியாழன்/i,
    /friday|शुक्रवार|வெள்ளி/i,
    /saturday|शनिवार|சனி/i,
  ].findIndex((r) => r.test(t));
  const offset = relative
    ? Number(relative[1])
    : /day after (?:tomorrow|tmrw)|parso|परसों|நாளை\s*மறுநாள்|two days/i.test(t)
      ? 2
      : /tomorrow|tmrw|tmr\b|\bkal\b|कल|நாளை|naalai/i.test(t)
        ? 1
        : /today|aaj|आज|இன்று/i.test(t)
          ? 0
          : /three days/i.test(t)
            ? 3
            : weekday >= 0
              ? (weekday - new Date(base).getUTCDay() + 7) % 7
              : null;
  const date =
    day?.[1] ??
    (offset === null
      ? undefined
      : offset > 3
        ? "outside window"
        : iso(base + offset * DAY));
  const slot: Slot | undefined = /morning|sub[ah]+|सुबह|காலை|savera/i.test(t)
    ? "morning"
    : /afternoon|noon|dop[ae]?h?a?r|दोपहर|மதியம்/i.test(t)
      ? "afternoon"
      : /evening|sha+m|शाम|மாலை/i.test(t)
        ? "evening"
        : undefined;
  return { date, slot };
}
export type Address = {
  city: string;
  line1?: string;
  landmark?: string;
  pincode?: string;
};
export function addressFields(msg: string, prior: Address) {
  const a = { ...prior };
  const pin = msg.match(/(?:^|[^\d])(\d{5,7})(?!\d)/);
  if (pin) a.pincode = pin[1];
  // A correction may supply the landmark after the PIN.
  if (pin)
    msg = msg
      .replace(pin[1], " ")
      .replace(/(?:pin(?:\s*code)?|पिनकोड|பின்கோடு)\s*[:.-]?\s*(?=[,;]|$)/i, "")
      .replace(/[,;]\s*[,;]/g, ",");
  const knownCity = msg.match(
    /\b(Mumbai|Delhi|Pune|Bengaluru|Bangalore|Chennai|Coimbatore|Lucknow|Patna|Hyderabad|Jaipur|Kolkata|Noida|Gurugram)\b/i,
  );
  if (knownCity) a.city = knownCity[1];
  let t = msg
    .replace(/(?:pin(?:code)?|पिनकोड|பின்கோடு)?\s*[:.-]?\s*\b\d{5,7}\b.*$/i, "")
    .replace(/[.,\s]+$/g, "")
    .trim();
  const landmark = t.match(
    /(?:^|[,\s])(?:near(?:by)?|next to|beside|opposite|landmark(?: is)?|पास में)\s*[:\-]?\s*(.+)$/i,
  );
  const post = t.match(/(?:^|,)\s*([^,]+?)\s*(?:ke paas|के पास|அருகில்)\s*$/i);
  const lm = landmark || post;
  if (lm) {
    a.landmark = lm[1].trim().replace(/[,;.]$/, "");
    t = t.slice(0, lm.index);
  }
  t = t
    .replace(
      /^.*?(?:full address\s*:|it is\s+|(?:address|pata)(?: is| hai)?\s*[:=-]\s*|galat hai[.।]|missing tha[.।]|गलत है।|தவறு\.|my address is\s+|change (?:it )?to\s+)/i,
      "",
    )
    .trim()
    .replace(/[,.\s]+$/g, "");
  const start = t.search(
    /\b(?:flat|plot|house|apt|apartment|villa|door|unit|block|h\.?no)\s*[-.#:]?\s*[a-z]?\d|\b[a-z]-\d+/i,
  );
  if (start > 0 && !/\d/.test(t.slice(0, start))) t = t.substring(start);
  if (knownCity && t.toLowerCase().endsWith(a.city.toLowerCase()))
    t = t.slice(0, -a.city.length).replace(/[,\s]+$/, "");
  if (
    /\d/.test(t) &&
    /[\p{L}]/u.test(t) &&
    t.length > 3 &&
    !/^sorry|माफ़|மன்னிக்கவும்/i.test(t)
  )
    a.line1 = t;
  else if (!lm && !pin && a.line1 && !a.landmark && t.length > 2)
    a.landmark = t;
  return a;
}
