import type { Language } from "./tms";
// A compact, local nearest-neighbour intent model. Each training sentence is
// represented by a bag of Unicode character trigrams. No customer text leaves the worker.
const training = {
  reattempt: [
    "please try delivery again",
    "send the parcel later",
    "come back tomorrow",
    "pick a delivery time",
    "change my delivery slot",
    "dobara bhej dena",
    "kal fir aana",
    "फिर से भेज देना",
    "कल दोबारा आइए",
    "நாளைக்கு வர முடியுமா",
    "மீண்டும் அனுப்பவும்",
  ],
  prepaid: [
    "can i switch to prepaid",
    "pay by card instead",
    "send a payment link",
    "need a upi request",
    "online payment please",
    "paisa online dena hai",
    "link bhej dena",
    "ऑनलाइन पेमेंट करना है",
    "पैसे भेजने का लिंक",
    "ஆன்லைனில் பணம் செலுத்தலாம்",
    "பணம் செலுத்த இணைப்பு",
  ],
  address_update: [
    "correct my address",
    "apartment number is missing",
    "wrong location",
    "change the landmark",
    "ghar ka pata theek karo",
    "mera address badalna hai",
    "पता बदलना है",
    "मकान नंबर",
    "வீட்டு முகவரி சரியில்லை",
    "முகவரி மாற்றம்",
  ],
  rto: [
    "return this package",
    "this is not my order",
    "i never placed an order",
    "i no longer want the parcel",
    "order nahi kiya tha",
    "wapas bhejo",
    "मुझे नहीं चाहिए",
    "वापस भेजिए",
    "என் ஆர்டர் இல்லை",
    "எனக்கு வேண்டாம்",
  ],
  redirect: [
    "cricket match score",
    "who won the game",
    "recommend a phone",
    "tell me a joke",
    "mausam kaisa hai",
    "मैच का स्कोर",
    "போட்டி யார் வென்றது",
  ],
};
function vector(sentence: string) {
  const s =
    " " +
    sentence
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{M}]+/gu, " ")
      .trim() +
    " ";
  const v = new Set<string>();
  for (let i = 0; i < s.length - 2; i++) v.add(s.slice(i, i + 3));
  return v;
}
const examples = Object.entries(training).flatMap(([label, rows]) =>
  rows.map((row) => ({
    label: label as keyof typeof training,
    v: vector(row),
  })),
);
export function predict(text: string) {
  const v = vector(text.slice(0, 240));
  let best = 0,
    label: keyof typeof training | "unknown" = "unknown";
  for (const item of examples) {
    let overlap = 0;
    for (const term of item.v) if (v.has(term)) overlap++;
    const score = overlap / Math.sqrt(v.size * item.v.size);
    if (score > best) {
      best = score;
      label = item.label;
    }
  }
  return {
    intent: best >= 0.44 ? label : "unknown",
    similarity: Math.round(best * 100),
  };
}
export function language(t: string, prior: Language): Language {
  const choice = t.match(
    /^(?:(?:speak|reply|talk|continue|switch)(?: in| to)? )?(english|hindi|hinglish|tamil)(?: please)?[.!]*$/i,
  );
  if (choice)
    return (
      {
        english: "en",
        hindi: "hi",
        hinglish: "hinglish",
        tamil: "ta",
      } as Record<string, Language>
    )[choice[1].toLowerCase()];
  if (/[\u0b80-\u0bff]/.test(t)) return "ta";
  if (/[\u0900-\u097f]/.test(t)) return "hi";
  if (
    /\b(haan|ha|ghar|mera|meri|nahi|nahin|mera|tha|hai|hoon|hun|kaise|karna|karo|sahi|bhej\w*|chahiye|bhai\w*|parso\w*|kal|aaj|subah|shaam|dopahar|yaar|bhejna|kya|mujhe|paas|tum|kyun|pehle|jeeta|batao|lunga)\b/i.test(
      t,
    )
  )
    return "hinglish";
  if (
    /\b(please|yes|no|i|is|my|you|the|it|what|can|tomorrow|today|would|send|sorry|want|this|me|deliver|come|cancel|give|never|wrong|your)\b/i.test(
      t,
    )
  )
    return "en";
  return prior;
}
export function stop(t: string) {
  return (
    /(?:[,;.!।]\s*|\b(?:and|aur|please|pls)\s+)(?:and\s+)?(?:stop|unsubscribe|opt[ -]?out)(?:\s+please)?[\s.!।]*$/i.test(
      t,
    ) ||
    /(?:msg|message|sms|texts?)\s+(?:bhejna\s+)?(?:mat bhej|band kar)|(?:don't|do not|never) (?:ping|whatsapp) me/i.test(
      t,
    ) ||
    /^(?:please\s+)?(?:stop|unsubscribe|opt[ -]?out)\s*[,!.;:–—-]\s*.+/i.test(
      t,
    ) ||
    /\b(?:remove me from (?:your|the) (?:list|mailing list)|leave me alone|stop (?:these|your|all) (?:texts|messages|notifications|sms)|no more notifications)\b/i.test(
      t,
    ) ||
    /^(?:please\s+)?(?:stop(?:\s+(?:please|now|it|all))?|unsubscribe|opt[ -]?out|end)[\s.!?]*$/i.test(
      t
        .trim()
        .replace(/^(?:please|pls)\s+/i, "")
        .replace(/[,!. ]+(please|pls)[.!]*$/i, ""),
    ) ||
    /\b(?:stop|quit) (?:all messages|all communication|contact|calling|sending(?!\s+(?:me\s+)?(?:payment|upi|prepaid|the payment|links?))|messag|texting|contacting|bhej)|\bno more (?:messages|texts|sms|calls)|\b(?:do not|don't|dont|never) (?:send (?:me )?(?:messages|sms|texts)|text|message|contact|msg|call)|(?:message|msg|bhejna|sms).*band (?:kar|kro)|(?:msg|message) mat (?:kar|bhej)|(?:मैसेज|संदेश|मेसेज).*(?:मत|बंद)|(?:செய்தி|மெசேஜ்).*(?:வேண்டாம்|அனுப்பாத|நிறுத்த)/i.test(
      t,
    )
  );
}
export const concession =
  /refund|discount|cashback|money back|free (?:re-?)?(delivery|shipping)|फ्री डिलीवरी|डिस्काउंट|रिफण्ड|मुफ़्त|muft|chhoot|தள்ளுபடி|waiv|concession|छूट|रिफंड|मुफ्त|पैसे वापस|தள்ளுபடி|இலவச|பணத்தை.*திருப்பி/i;
export const abuse =
  /\b(idiots?|stupid|useless|moron|shut up|go to hell|worst company|pagal|bekaar|bekar|harami|fuck\w*|bastard|chutiya|bakwas|shit)\b|बेकार|बेवकूफ|मूर्ख|गधे|பயனற்ற|முட்டாள்/i;
export const affirmative =
  /^(?:👍|👌|✅)[\u{1F3FB}-\u{1F3FF}\uFE0F\s]*$|^(yes|yep|yeah|yup|ok(?:ay)?|sure|confirm(?:ed)?|correct|please do|go ahead|sounds good|that works|do it|haan pakka|haan|han|ha|ji|sahi|theek|bilkul|हाँ|हां|जी|ठीक|सही|ஆம்|சரி|ஆமாம்)(?:[,.!\s，।-]+(?:yes|please|go ahead|do it|that(?:'s| is) (?:right|correct)|correct|right|confirm(?:ed)?|book it|ji|sahi hai|kar do|theek hai|ठीक है|सही है|कर दो|करें|சரி|செய்யுங்கள்))*[!.,\s।]*$/iu;
export function redact(t: string) {
  return t.replace(
    /https?:\/\/\S+|\S+@\S+|(?:\+?\d[\s().-]*){6,}|\b[A-Za-z0-9_-]{24,}\b/g,
    "[private]",
  );
}
