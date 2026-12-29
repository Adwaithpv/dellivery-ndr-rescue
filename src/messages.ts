import type { Language } from "./tms";
const copy = {
  CUSTOMER_NOT_REACHABLE: [
    "We missed you on our delivery run. Which date and slot work for you?",
    "Delivery ke waqt aapse baat nahi hui. Kaunsa din aur slot theek hai?",
    "डिलीवरी के समय आपसे संपर्क नहीं हुआ। कौन सा दिन और समय ठीक रहेगा?",
    "டெலிவரி நேரத்தில் உங்களைத் தொடர்பு கொள்ள முடியவில்லை. எந்த நாள், நேரம் வசதி?",
  ],
  ADDRESS_ISSUE: [
    "We couldn’t locate your address. Please share your flat or house number, street, landmark and 6-digit pincode.",
    "Pata nahi mila. House number, street, landmark aur 6-digit pincode bhejiye.",
    "पता नहीं मिला। मकान नंबर, गली, पास की कोई निशानी और 6 अंकों का पिनकोड बताइए।",
    "முகவரியைக் கண்டுபிடிக்க முடியவில்லை. வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம், 6 இலக்கப் பின்கோடு தரவும்.",
  ],
  FUTURE_DELIVERY_REQUESTED: [
    "You asked for a later delivery. Which date and slot should we try?",
    "Aapne baad mein delivery maangi thi. Kis din aur slot mein aayein?",
    "आपने बाद में डिलीवरी मांगी थी। किस दिन और समय आएँ?",
    "பிறகு வரச் சொன்னீர்கள். எந்த நாள், நேரத்தில் வரலாம்?",
  ],
  CUSTOMER_REFUSED: [
    "The delivery was declined. Did someone at home order it? Would you like another attempt or a return?",
    "Delivery mana hui thi. Ghar mein kisi ne order kiya tha? Dobara bhejein ya return karein?",
    "डिलीवरी मना की गई थी। क्या घर में किसी ने ऑर्डर किया था? दोबारा भेजें या वापस करें?",
    "டெலிவரி மறுக்கப்பட்டது. வீட்டில் யாராவது ஆர்டர் செய்தார்களா? மீண்டும் அனுப்பவா அல்லது திருப்பி அனுப்பவா?",
  ],
  COD_NOT_READY: [
    "Cash wasn’t available. Would you prefer a prepaid link or a different delivery slot?",
    "Cash nahi tha. Online payment link chahiye ya doosra delivery slot?",
    "नकद उपलब्ध नहीं था। ऑनलाइन भुगतान लिंक चाहिए या दूसरा डिलीवरी समय?",
    "பணம் தயாராக இல்லை. ஆன்லைன் கட்டண இணைப்பு வேண்டுமா அல்லது வேறு நேரம் வேண்டுமா?",
  ],
  remind: [
    "Still need help with this delivery? Reply here and we can help.",
    "Delivery mein madad chahiye? Yahin reply karein.",
    "डिलीवरी में मदद चाहिए? यहाँ जवाब दें।",
    "டெலிவரிக்கு உதவி வேண்டுமா? இங்கே பதிலளிக்கவும்.",
  ],
  stop: [
    "You’re opted out. No more messages.",
    "Messages band kar diye hain.",
    "संदेश बंद कर दिए गए हैं।",
    "இனி செய்திகள் அனுப்பப்படாது.",
  ],
  abuse: [
    "I’m sorry for the trouble. I’ll close this chat. Our support desk can help if needed.",
    "Pareshani ke liye maaf kijiye. Chat band kar rahe hain. Zarurat ho toh support team madad karegi.",
    "असुविधा के लिए खेद है। बातचीत बंद कर रहे हैं। ज़रूरत हो तो सहायता टीम से संपर्क करें।",
    "சிரமத்திற்கு மன்னிக்கவும். உரையாடலை முடிக்கிறேன். தேவைப்பட்டால் உதவி மையத்தை அணுகலாம்.",
  ],
  promise: [
    "I can’t offer refunds, discounts or free delivery. Would you prefer another attempt or a return?",
    "Refund, discount ya free delivery nahi de sakte. Dobara bhejein ya return karein?",
    "रिफंड, छूट या मुफ्त डिलीवरी नहीं दे सकते। दोबारा भेजें या वापस करें?",
    "பணம் திரும்பத் தரவோ தள்ளுபடி அல்லது இலவச டெலிவரி வழங்கவோ முடியாது. மீண்டும் அனுப்பவா அல்லது திருப்பி அனுப்பவா?",
  ],
  redirect: [
    "I can help with this delivery. What would you like to change?",
    "Main delivery mein madad kar sakta hoon. Kya badalna hai?",
    "मैं इस डिलीवरी में मदद कर सकता हूँ। क्या बदलना चाहेंगे?",
    "டெலிவரிக்கு உதவ முடியும். எதை மாற்ற விரும்புகிறீர்கள்?",
  ],
  pin: [
    "Please enter a valid 6-digit pincode.",
    "Sahi 6-digit pincode bhejiye.",
    "सही 6 अंकों का पिनकोड भेजें।",
    "சரியான 6 இலக்கப் பின்கோடு தரவும்.",
  ],
  unsupported: [
    "That pincode is outside our delivery area. Could you share another?",
    "Yeh pincode service area mein nahi hai. Doosra bhejiye.",
    "इस पिनकोड पर डिलीवरी उपलब्ध नहीं है। दूसरा पिनकोड बताइए।",
    "இந்தப் பின்கோட்டிற்கு டெலிவரி வசதி இல்லை. வேறு பின்கோடு தர முடியுமா?",
  ],
  line: [
    "Please include the house or flat number and street.",
    "Ghar ya flat number aur street bataiye.",
    "मकान या फ़्लैट नंबर और गली बताइए।",
    "வீட்டு எண் மற்றும் தெரு தரவும்.",
  ],
  landmark: [
    "What landmark is nearby?",
    "Paas ka landmark bataiye.",
    "पास की कोई निशानी बताइए।",
    "அருகிலுள்ள அடையாளம் என்ன?",
  ],
  invalid: [
    "Choose a date up to three days ahead, excluding Sunday. Available dates",
    "Agle 3 din tak, Sunday chhodkar. Dates",
    "अगले तीन दिनों में से, रविवार छोड़कर चुनें। उपलब्ध तारीखें",
    "அடுத்த மூன்று நாட்களுக்குள் ஞாயிறு தவிர தேர்வு செய்யவும். தேதிகள்",
  ],
  tooLate: [
    "That time can no longer be booked for today.",
    "Woh samay aaj ke liye ab book nahi ho sakta.",
    "वह समय आज के लिए अब बुक नहीं हो सकता।",
    "அந்த நேரத்தை இன்று இனி பதிவு செய்ய முடியாது.",
  ],
  stillOpen: [
    "Still possible today",
    "Aaj abhi bhi ho sakta hai",
    "आज अभी भी संभव है",
    "இன்று இன்னும் முடியும்",
  ],
  fixPin: [
    "The pincode on this order doesn’t match the address. Please share your correct 6-digit pincode, with your house number, street and landmark.",
    "Order ka pincode pate se match nahi karta. Sahi 6-digit pincode, house number, street aur landmark bhejiye.",
    "ऑर्डर का पिनकोड पते से मेल नहीं खाता। सही 6 अंकों का पिनकोड, मकान नंबर, गली और पास की कोई निशानी बताइए।",
    "ஆர்டரில் உள்ள பின்கோடு முகவரியுடன் பொருந்தவில்லை. சரியான 6 இலக்கப் பின்கோடு, வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம் தரவும்.",
  ],
  fixHouse: [
    "The house or flat number is missing from your address. Please share it with your street, landmark and 6-digit pincode.",
    "Pate mein house ya flat number nahi hai. Woh number, street, landmark aur 6-digit pincode bhejiye.",
    "पते में मकान या फ़्लैट नंबर नहीं है। वह नंबर, गली, पास की कोई निशानी और 6 अंकों का पिनकोड बताइए।",
    "முகவரியில் வீட்டு எண் இல்லை. வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம், 6 இலக்கப் பின்கோடு தரவும்.",
  ],
  fixLandmark: [
    "The courier needs a landmark to find you. Please share one, with your house number, street and 6-digit pincode.",
    "Courier ko landmark chahiye. Landmark, house number, street aur 6-digit pincode bhejiye.",
    "कूरियर को पास की कोई निशानी चाहिए। निशानी, मकान नंबर, गली और 6 अंकों का पिनकोड बताइए।",
    "கூரியருக்கு அருகிலுள்ள அடையாளம் தேவை. அடையாளம், வீட்டு எண், தெரு, 6 இலக்கப் பின்கோடு தரவும்.",
  ],
  household: [
    "The courier was told this order isn’t yours. Could someone at home have ordered it?",
    "Courier ko bataya gaya ki yeh order aapka nahi hai. Kya ghar mein kisi ne order kiya tha?",
    "कूरियर को बताया गया कि यह ऑर्डर आपका नहीं है। क्या घर में किसी ने ऑर्डर किया था?",
    "இது உங்கள் ஆர்டர் இல்லை என்று கூரியரிடம் சொல்லப்பட்டது. வீட்டில் யாராவது ஆர்டர் செய்திருக்கலாமா?",
  ],
  addressFirst: [
    "I’ve noted your delivery preference. Nothing is booked yet. First we need to correct the address.",
    "Delivery preference note kar li. Booking abhi nahi hui. Pehle pata theek karna hai.",
    "डिलीवरी की पसंद नोट कर ली है। अभी बुकिंग नहीं हुई है। पहले पता ठीक करना होगा।",
    "விநியோக விருப்பத்தைக் குறித்துள்ளேன். இன்னும் முன்பதிவு செய்யவில்லை. முதலில் முகவரியைத் திருத்த வேண்டும்.",
  ],
  alreadyBooked: [
    "Your delivery slot is already booked, but we still need the correct address. Please share the house number, street, landmark and PIN.",
    "Slot book ho chuka hai. Ab sahi house number, street, landmark aur PIN bhejiye.",
    "समय बुक है, लेकिन सही पता चाहिए। मकान नंबर, गली, पहचान की जगह और पिन भेजें।",
    "நேரம் பதிவு செய்யப்பட்டுள்ளது. சரியான வீட்டு எண், தெரு, அடையாளம் மற்றும் அஞ்சல் குறியீட்டை அனுப்பவும்.",
  ],
  slotOnly: [
    "Only a delivery window can be booked. An exact time isn’t guaranteed.",
    "Sirf slot book kar sakte hain. Exact time ki guarantee nahi hai.",
    "सिर्फ़ स्लॉट बुक हो सकता है। सटीक समय की गारंटी नहीं है।",
    "நேரப் பகுதியை மட்டுமே பதிவு செய்ய முடியும். குறிப்பிட்ட நேரத்திற்கு உத்தரவாதம் இல்லை.",
  ],
  operatorHelp: ["Operator", "Operator", "इंसान से बात करें", "மனிதர் உதவி"],
  clarify: [
    "I haven’t made a change. Please choose one next step from these options — a delivery time, an address correction, payment help or a return.",
    "Koi badlav nahi hua. Ek option chuniye — delivery time, pata, payment ya return.",
    "कोई बदलाव नहीं हुआ। एक विकल्प चुनें — डिलीवरी समय, पता बदलना, भुगतान या वापसी।",
    "மாற்றம் எதுவும் செய்யவில்லை. நேரம், முகவரி, கட்டணம் அல்லது திருப்பி அனுப்புதல் இவற்றில் ஒன்றைத் தேர்வு செய்யவும்.",
  ],
  noCodes: [
    "Never share an OTP, PIN for payments or password here. For an address, send only the postal code.",
    "OTP, payment PIN ya password mat bhejiye. Pate ke liye sirf postal code bhejiye.",
    "ओटीपी, भुगतान पिन या पासवर्ड न भेजें। पते के लिए सिर्फ़ डाक पिनकोड दें।",
    "ஓடிபி, கட்டண ரகசிய எண் அல்லது கடவுச்சொல்லை அனுப்ப வேண்டாம். முகவரிக்கு அஞ்சல் குறியீடு மட்டும் போதும்.",
  ],
  sendLink: ["Send link", "Link bhejo", "लिंक भेजें", "இணைப்பை அனுப்பு"],
  cashReady: ["Cash ready", "Cash taiyar hai", "नकद तैयार है", "பணம் தயார்"],
  acceptParcel: [
    "Accept delivery",
    "Delivery lunga",
    "डिलीवरी स्वीकार है",
    "டெலிவரியை ஏற்பேன்",
  ],
  checkPayment: [
    "Check payment",
    "Payment check karo",
    "भुगतान जाँचें",
    "பணம் சரிபார்",
  ],
  cashConsent: [
    "To book this slot and confirm cash will be ready, reply",
    "Slot book karne aur cash taiyar hone ki pushti ke liye likhein",
    "स्लॉट बुक करने और नकद तैयार होने की पुष्टि के लिए लिखें",
    "நேரத்தைப் பதிவு செய்து பணம் தயாராக இருக்கும் என உறுதிப்படுத்த பதிலளிக்கவும்",
  ],
  acceptConsent: [
    "To book this slot and confirm you’ll accept the parcel, reply",
    "Slot book karne aur parcel lene ki pushti ke liye likhein",
    "स्लॉट बुक करने और पार्सल स्वीकार करने के लिए लिखें",
    "நேரத்தைப் பதிவு செய்து பார்சலை ஏற்பதை உறுதிப்படுத்த பதிலளிக்கவும்",
  ],
  acceptFirst: [
    "Before we discuss payment, please confirm you want this parcel. Reply",
    "Payment se pehle parcel lene ki pushti karein. Likhein",
    "भुगतान से पहले पार्सल स्वीकार करने के लिए लिखें",
    "பணம் செலுத்தும் முன் பார்சலை ஏற்பதை உறுதிப்படுத்த பதிலளிக்கவும்",
  ],
  pendingPayment: [
    "Payment is still pending. No slot has been booked. Once paid, reply",
    "Payment abhi baaki hai. Slot book nahi hua. Payment ke baad likhein",
    "भुगतान अभी बाकी है। स्लॉट बुक नहीं हुआ है। भुगतान के बाद लिखें",
    "பணம் இன்னும் வரவில்லை. நேரம் பதிவு செய்யப்படவில்லை. பணம் செலுத்திய பின் பதிலளிக்கவும்",
  ],
  paymentVerified: [
    "Payment verified. Please confirm a delivery time.",
    "Payment mil gaya. Delivery ka samay batayein.",
    "भुगतान मिल गया है। डिलीवरी का समय बताएं।",
    "பணம் பெறப்பட்டது. டெலிவரி நேரத்தைக் கூறவும்.",
  ],
  bookSlot: ["Book slot", "Slot book karo", "स्लॉट बुक करें", "நேரத்தைப் பதிவு செய்"],
  bookPrompt: [
    "To schedule separately, reply",
    "Booking ke liye alag se likhein",
    "अलग से बुक करने के लिए लिखें",
    "தனியாகப் பதிவு செய்ய பதிலளிக்கவும்",
  ],
  slots: [
    "Morning, afternoon or evening?",
    "Subah, dopahar ya shaam?",
    "सुबह, दोपहर या शाम?",
    "காலை, மதியம் அல்லது மாலை?",
  ],
  confirm: [
    "Is that correct? Reply Yes to confirm or send a change.",
    "Sahi hai? Haan bolkar confirm karein ya badlav bhejein.",
    "क्या यह सही है? हाँ कहें या बदलाव बताएं।",
    "இது சரியா? ஆம் என்று உறுதிப்படுத்தவும் அல்லது மாற்றத்தைச் சொல்லவும்.",
  ],
  prepaid: [
    "Switch to prepaid and send a secure payment link?",
    "Prepaid karke payment link bhejein?",
    "ऑनलाइन भुगतान के लिए लिंक भेजें?",
    "ஆன்லைன் கட்டண இணைப்பை அனுப்பவா?",
  ],
  rto: [
    "Return the parcel to the sender?",
    "Parcel wapas bhej dein?",
    "पार्सल वापस भेज दें?",
    "பார்சலைத் திருப்பி அனுப்பவா?",
  ],
  reattempt: ["New delivery", "Nayi delivery", "नई डिलीवरी", "மீண்டும் டெலிவரி"],
  address_update: ["Updated address", "Naya pata", "नया पता", "புதிய முகவரி"],
  decline: [
    "Nothing has changed. What should I correct?",
    "Koi badlav nahi hua. Kya theek karein?",
    "कुछ नहीं बदला है। क्या ठीक करें?",
    "மாற்றம் செய்யவில்லை. எதைத் திருத்த வேண்டும்?",
  ],
  paid: [
    "The payment link has been sent.",
    "Payment link bhej diya.",
    "भुगतान लिंक भेज दिया गया है।",
    "கட்டண இணைப்பு அனுப்பப்பட்டது.",
  ],
  returned: [
    "Return confirmed. Thank you for letting us know.",
    "Return confirm ho gaya. Dhanyavaad.",
    "वापसी की पुष्टि हो गई है। धन्यवाद।",
    "திருப்பி அனுப்புவது உறுதியானது. நன்றி.",
  ],
  updated: [
    "Your address has been updated. Thank you.",
    "Pata update ho gaya. Dhanyavaad.",
    "आपका पता अपडेट हो गया है। धन्यवाद।",
    "உங்கள் முகவரி மாற்றப்பட்டது. நன்றி.",
  ],
  booked: [
    "Delivery scheduled",
    "Delivery tay ho gayi",
    "डिलीवरी तय हो गई",
    "டெலிவரி உறுதி செய்யப்பட்டது",
  ],
  wait: [
    "I can’t verify that yet. Our desk will check.",
    "Abhi confirm nahi hua. Team check karegi.",
    "अभी पुष्टि नहीं हुई है। हमारी टीम जाँच करेगी।",
    "இன்னும் உறுதியாகவில்லை. எங்கள் குழு சரிபார்க்கும்.",
  ],
  human: [
    "I’m passing this to our support desk.",
    "Support team ab madad karegi.",
    "अब हमारी सहायता टीम मदद करेगी।",
    "எங்கள் உதவிக் குழு தொடரும்.",
  ],
  status: [
    "The last delivery attempt didn’t go through, and nothing is booked yet.",
    "Pichli delivery nahi ho payi. Abhi kuch book nahi hai.",
    "पिछली डिलीवरी नहीं हो पाई। अभी कुछ बुक नहीं है।",
    "கடந்த டெலிவரி நடக்கவில்லை. இன்னும் எதுவும் பதிவு செய்யப்படவில்லை.",
  ],
  morning: ["morning", "subah", "सुबह", "காலை"],
  afternoon: ["afternoon", "dopahar", "दोपहर", "மதியம்"],
  evening: ["evening", "shaam", "शाम", "மாலை"],
};
export type Line = keyof typeof copy;
export function say(l: Language, k: Line) {
  return copy[k][{ en: 0, hinglish: 1, hi: 2, ta: 3 }[l]];
}
const locales = { en: "en-GB", hinglish: "en-GB", hi: "hi-IN", ta: "ta-IN" };
// People read "Tuesday, 22 December". The TMS still receives 2026-12-22.
export function dateLabel(l: Language, date: string) {
  return new Date(date + "T00:00:00Z").toLocaleDateString(locales[l], {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}
export function opening(
  l: Language,
  r: Line,
  b: string,
  formal: boolean,
  unknown: boolean,
) {
  const greeting = (
    formal
      ? ["Hello", "Namaste", "नमस्कार", "வணக்கம்"]
      : ["Hi", "Namaste", "नमस्ते", "வணக்கம்"]
  )[{ en: 0, hinglish: 1, hi: 2, ta: 3 }[l]];
  return (
    greeting +
    "! " +
    b +
    " · Dellivery\n" +
    say(l, r) +
    (unknown ? "\nEnglish · हिंदी · Hinglish · தமிழ்" : "")
  );
}
