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
export function schedule(
  t: string,
  now: number,
): {
  date: string | undefined;
  slot: Slot | undefined;
  conflict: boolean;
  ambiguousSlot: boolean;
} {
  t = t
    .replace(/\b(?:naalaiku|naalaikku|naaliku|tmro|tmrw|tmr)\b/gi, "tomorrow")
    .replace(/\b(?:kaalai|kalai|mrng|morn)\b/gi, "morning")
    .replace(/\b(?:maalai|evng|eve|sham)\b/gi, "evening")
    .replace(
      /\b(?:morning|evening|afternoon|today|tomorrow)\s+(?:வேண்டாம்|नहीं|nahi[n]?|mat)\s*/gi,
      " ",
    )
    .replace(
      /(?:காலை|மாலை|மதியம்|सुबह|शाम|दोपहर)\s+(?:nahi[n]?|not|வேண்டாம்)/gi,
      " ",
    );
  const correction = t.split(
    /\b(?:but|instead try|rather|actually)\b|लेकिन|ஆனால்/i,
  );
  if (correction.length > 1) {
    // Keep the day in "tomorrow, but evening please" when only the slot changes.
    const last = correction.at(-1)!;
    if (
      /tomorrow|today|kal\b|parso|aaj|कल|आज|परसों|நாளை|இன்று|day\b|\d{1,2}[/-]\d/i.test(
        last,
      )
    )
      t = last;
    else if (
      /morning|afternoon|evening|subah|sha+m|dopahar|सुबह|शाम|दोपहर|காலை|மாலை|மதியம்/i.test(
        last,
      )
    )
      t =
        correction
          .slice(0, -1)
          .join(" ")
          .replace(
            /morning|afternoon|evening|subah|sha+m|dopahar|सुबह|शाम|दोपहर|காலை|மாலை|மதியம்/gi,
            " ",
          ) +
        " " +
        last;
  }
  // Ignore explicitly rejected alternatives before looking for the requested one.
  t = t.replace(
    /\b(?:not|skip|except|instead of|rather than)\s+(?:the\s+)?(?:morning|afternoon|evening|tomorrow|today|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b|(?:subah|shaam|dopahar|kal|aaj)\s+nahi[n]?|(?:सुबह|शाम|दोपहर|कल|आज)\s+नहीं|(?:காலை|மதியம்|மாலை)\s+வேண்டாம்/gi,
    " ",
  );
  const base = now + 19800000;
  // Ask about conflicting calendar references, including a weekday that
  // contradicts a relative date. An explicit correction replaces the old one.
  const refs =
    t.match(
      /\d{4}-\d\d?-\d\d?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d+\s*(?:days?|din|दिन|நாள்)|day after (?:tomorrow|tmrw)|parso|परसों|நாளை\s*மறுநாள்|two days|three days|tomorrow|tmrw|tmr\b|\bkal\b|कल|நாளை|naalai|today|aaj|आज|இன்று|\b(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b|रविवार|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|ஞாயிறு|திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி/gi,
    ) ?? [];
  const conflict: boolean =
    refs.length > 1 && new Set(refs.map((r) => schedule(r, now).date)).size > 1;
  const day = /(\d{4}-\d\d?-\d\d?)/.exec(t);
  const local = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/.exec(t);
  const explicit =
    day?.[1]
      .split("-")
      .map((x) => x.padStart(2, "0"))
      .join("-") ??
    (local
      ? (options(now).find(
          (d) =>
            d.endsWith(
              "-" + local[2].padStart(2, "0") + "-" + local[1].padStart(2, "0"),
            ) &&
            (!local[3] || d.slice(0, 4).endsWith(local[3])),
        ) ?? "outside window")
      : undefined);
  const relative = /(\d+)\s*(?:days?|din|दिन|நாள்)/i.exec(t);
  const weekday = [
    /sunday|\bsun\b|रविवार|ஞாயிறு|ravivar/i,
    /monday|\bmon\b|सोमवार|திங்கள்/i,
    /tuesday|\btue\b|मंगलवार|செவ்வாய்/i,
    /wednesday|\bwed\b|बुधवार|புதன்/i,
    /thursday|\bthu\b|गुरुवार|வியாழன்/i,
    /friday|\bfri\b|शुक्रवार|வெள்ளி/i,
    /saturday|\bsat\b|शनिवार|சனி/i,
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
    explicit ??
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
  const alternatives = [
    /morning|sub[ah]+|सुबह|காலை|savera/i,
    /afternoon|noon|dop[ae]?h?a?r|दोपहर|மதியம்/i,
    /evening|sha+m|शाम|மாலை/i,
  ].filter((r) => r.test(t));
  return { date, slot, conflict, ambiguousSlot: alternatives.length > 1 };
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
  if (prior.line1 && a.line1 !== prior.line1) {
    if (!lm) delete a.landmark;
    if (!pin) delete a.pincode;
  }
  return a;
}
