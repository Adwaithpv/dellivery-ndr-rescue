// Interpret constraints before a topic classifier can turn a rejected option
// into a new proposal. These patterns never grant write consent.
export function constraints(text: string) {
  const wait =
    /\b(?:if|unless|what (?:if|does|happens)|how (?:do|can) i (?:return|cancel)|can i (?:return|cancel)|maybe|possibly|not sure|hold on|hold off|not yet|wait for me|let me (?:check|ask|think)|(?:don't|dont|do not|can't|cannot|won't)\s+(?:do|make|accept|book|confirm|schedule|commit)|(?:tomorrow|today|morning|afternoon|evening)\s+(?:won't|doesn't|does not|will not) work|agar|shayad|abhi mat|ruk jao)\b|अगर|शायद|अभी मत|இருந்தால்|வேண்டாம் இப்போது|ஒருவேளை/i.test(
      text,
    );
  const rejectsReturn =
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
    /\b(?:upi|online|payment link|prepaid|pay now|pay by card)\b|ऑनलाइन|लिंक|ஆன்லைன்|இணைப்பு/i.test(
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
  return {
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
