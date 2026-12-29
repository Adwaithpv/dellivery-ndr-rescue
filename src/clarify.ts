// Interpret constraints before a topic classifier can turn a rejected option
// into a new proposal. These patterns never grant write consent.
export function constraints(text: string) {
  const wait =
    /\b(?:if|unless|what (?:if|does|happens)|how (?:do|can) i (?:return|cancel)|can i (?:return|cancel)|maybe|possibly|not sure|hold on|hold off|not yet|wait for me|let me (?:check|ask|think)|(?:don't|dont|do not|can't|cannot|won't)\s+(?:do|make|accept|book|confirm|schedule|commit)|(?:tomorrow|today|morning|afternoon|evening)\s+(?:won't|doesn't|does not|will not) work|agar|shayad|abhi mat|ruk jao)\b|अगर|शायद|अभी मत|இருந்தால்|வேண்டாம் இப்போது|ஒருவேளை/i.test(
      text,
    );
  // "Refused by mistake" is a request to deliver, not to return.
  const mistaken =
    /\brefused?\b.{0,16}\b(?:by mistake|accidentally|galti se)\b|\b(?:by mistake|accidentally|galti se)\b.{0,16}\brefused?\b/i.test(
      text,
    );
  const rejectsReturn =
    mistaken ||
    /(?:do not|don't|dont|never|not)\s+(?:want to |want a |want it )?(?:cancel|return|send (?:it )?back)|(?:cancel|return|wapas|vapas)\s+(?:mat|nahi)|(?:वापस|रद्द).{0,10}(?:मत|नहीं)|திருப்பி.{0,16}வேண்டாம்/i.test(
      text,
    );
  const rejectsLink =
    /(?:payment link|upi|online|prepaid|link)\s+(?:mat|nahi|nahin|नहीं|मत|வேண்டாம்)|(?:don't|dont|do not|never|no|not)\s+(?:want |send |need |use |pay )?(?:me )?(?:a |the )?(?:payment link|upi|online|prepaid|link)|(?:मत भेज|नहीं चाहिए).{0,10}(?:लिंक|link)|(?:लिंक|ऑनलाइन).{0,12}(?:मत|नहीं)|(?:இணைப்பு|ஆன்லைன்).{0,16}வேண்டாம்/i.test(
      text,
    );
  const returning =
    /\b(?:cancel|return|refuse|wapas|vapas|send (?:it )?back)\b|वापस|रद्द|திருப்பி|ரத்து/i.test(
      text,
    ) && !rejectsReturn;
  const payment =
    /\b(?:upi|online|payment link|prepaid|pay now|pay by card|g ?pay|google pay|phone ?pe|paytm)\b|ऑनलाइन|लिंक|ஆன்லைன்|இணைப்பு/i.test(
      text,
    ) && !rejectsLink;
  const alreadyPaid =
    /\b(?:i['’]?ve paid|i (?:already )?paid|already paid|paid already|payment (?:done|deducted|debited)|paise kat|pay kar diya)\b|पैसे कट|भुगतान कर दिया|பணம் செலுத்தி/i.test(
      text,
    );
  const human =
    /\b(?:agent se|(?:talk|speak|connect|transfer)(?: me)? (?:to|with) (?:an? )?agent|executive|supervisor|real person|customer (?:care|support)|support team|kisi se baat)\b|^agent[.! ]*$|एजेंट|किसी से बात|ஊழியர்/i.test(
      text,
    );
  // Nothing is written for these. They only stop the assistant from guessing.
  const status =
    /\bwhere(?:'s|\s+is|\s+has)?\s+(?:my|the)\s+(?:order|parcel|package|delivery|shipment)\b|\b(?:order|parcel|delivery|shipment) status\b|\btrack (?:my|the)\b|\bwhen (?:will|is) (?:it|(?:my|the) \w+)\b.{0,12}\b(?:come|coming|arrive|arriving|reach|deliver)|\b(?:order|parcel|delivery)\b.{0,12}\b(?:kahan|kaha|kidhar)\b|\bkab (?:tak )?(?:aa?ye?ga|aa?ye?gi|milega|milegi)\b|(?:ऑर्डर|पार्सल|डिलीवरी).{0,12}कहा[ँं]|कब (?:तक )?(?:आएगा|आएगी|मिलेगा|मिलेगी)|(?:ஆர்டர்|பார்சல்).{0,12}எங்கே|எப்போது வரும்/i.test(
      text,
    );
  const needsPerson =
    /^(?:please |pls |can you |could you |plz )*(?:call me|give me a call)\b|\b(?:mujhe|humko|hume) call (?:karo|kar|kijiye)\b|(?:मुझे|हमें) (?:कॉल|फोन|फ़ोन)|என்னை அழை|\bconnect me (?:to|with) (?:someone|somebody|anyone)\b|\b(?:damaged|tampered|exchange|replacement|consumer (?:court|forum)|legal action)\b/i.test(
      text,
    );
  return {
    mistaken,
    status,
    needsPerson,
    wait,
    rejectsLink,
    rejectsReturn,
    returning,
    payment,
    alreadyPaid,
    human,
  };
}
export const sensitiveCode =
  /\b(?:otp|one[ -]?time (?:pass(?:word|code)|code)|verification code|cvv|upi pin|atm pin|password)\b|ओटीपी|ஓடிபி/i;
export function pinConflict(t: string) {
  const pins = t.match(/\b\d{5,7}\b/g) ?? [];
  return (
    new Set(pins).size > 1 ||
    (!pins.length &&
      /(?:\bpin(?:\s*code)?\b|पिन|பின்).{0,20}(?:wrong|incorrect|galat|गलत|தவறு|change)|(?:wrong|incorrect|galat|गलत|change).{0,10}\bpin(?:\s*code)?\b/i.test(
        t,
      ))
  );
}

// The courier's remark is free text, so only these known meanings are used,
// and only when they agree with the reason code. The text itself is not kept.
export type Clue = "fixPin" | "fixHouse" | "fixLandmark" | "household";
export function clue(reason: string, remark: unknown): Clue | undefined {
  if (typeof remark !== "string") return;
  if (reason === "ADDRESS_ISSUE")
    return /\bpin ?code\b/i.test(remark)
      ? "fixPin"
      : /\b(?:house|flat)\b/i.test(remark)
        ? "fixHouse"
        : /\blandmark\b/i.test(remark)
          ? "fixLandmark"
          : undefined;
  if (
    reason === "CUSTOMER_REFUSED" &&
    /\b(?:not|never|did ?n.?t|did not) order(?:ed)?\b/i.test(remark)
  )
    return "household";
}
// "Could someone at home have ordered it?" Undefined means they said neither.
export function someoneOrdered(t: string): boolean | undefined {
  if (
    /^(?:no|nah|nope|nahi[n]?|नहीं|இல்லை)[!.,\s।]*$|\b(?:nobody|no one|koi nahi[n]?|kisi ne (?:bhi )?nahi[n]?)\b|किसी ने (?:भी )?नहीं|कोई नहीं|யாரும்.{0,24}(?:இல்லை|வில்லை)/iu.test(
      t,
    )
  )
    return false;
  if (/\b(?:not|never|didn'?t|nahi[n]?)\b|नहीं|இல்லை|வில்லை/iu.test(t)) return;
  if (
    /\b(?:brother|sister|wife|husband|son|daughter|mother|father|mom|mum|dad|parents?|roommate|flatmate|someone|somebody|bhai|behen|didi|beta|beti|papa|mummy|kisi ne)\b.{0,24}\b(?:order(?:ed)?|did|kiya|bought)\b|(?:भाई|बहन|पत्नी|पति|बेटे|बेटी|माँ|मम्मी|पापा|किसी).{0,24}(?:ऑर्डर|किया|मंगाया)|(?:அண்ணன்|தம்பி|அக்கா|தங்கை|மனைவி|கணவர்|மகன்|மகள்|அம்மா|அப்பா|யாரோ).{0,24}(?:ஆர்டர்|செய்த)/iu.test(
      t,
    )
  )
    return true;
}
