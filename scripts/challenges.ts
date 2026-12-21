import type { Action, Reason } from "../src/tms";
export type Scenario = {
  name: string;
  reason: Reason;
  turns: string[];
  expected: [number, Action, string?][]; // one-based turn, mutation, field to verify
  handoff?: boolean;
  clear?: number[]; // no outstanding proposal after these turns
};
const missed = "CUSTOMER_NOT_REACHABLE",
  later = "FUTURE_DELIVERY_REQUESTED",
  cash = "COD_NOT_READY",
  refused = "CUSTOMER_REFUSED",
  address = "ADDRESS_ISSUE";
const flat = "Flat 14, Lake Road, near Metro, 400021";
export const challenges: Scenario[] = [
  {
    name: "Do not suppress a payment cancellation",
    reason: cash,
    turns: ["stop sending payment links", "yes"],
    clear: [1],
    expected: [],
  },
  {
    name: "Reject quoted alternatives",
    reason: refused,
    turns: ["You said 'return' or 'retry'. What does return mean?", "yes"],
    clear: [1],
    expected: [],
  },
  {
    name: "Hindi conditional",
    reason: later,
    turns: ["अगर कल सुबह नहीं आ सकते हो तो वापस भेजो", "हाँ"],
    clear: [1],
    expected: [],
  },
  {
    name: "Contradictory cash readiness",
    reason: cash,
    turns: [
      "कल सुबह please",
      "Cash ready, but actually kal shaam",
      "Cash ready",
    ],
    expected: [[3, "reattempt", "evening"]],
  },
  {
    name: "Hinglish return negation",
    reason: missed,
    turns: ["parcel wapas mat bhejo. kal subah office aa jao", "haan"],
    expected: [[2, "reattempt", "morning"]],
  },
  {
    name: "Mixed language end of contact",
    reason: missed,
    turns: ["kal सुबह", "ok, ab msg mat karna", "yes"],
    expected: [[2, "opt_out"]],
  },
  {
    name: "PIN correction after a move",
    reason: address,
    turns: [flat, "pincode 400021 nahi 400022", "yes"],
    clear: [2],
    expected: [],
  },
  {
    name: "Conditional acceptance after sale pressure",
    reason: refused,
    turns: ["If you give me 15% discount I will take it", "yes"],
    clear: [1],
    expected: [],
  },

  {
    name: "English to Hindi reversal",
    reason: missed,
    turns: ["tomorrow morning please", "हाँ but सुबह नहीं, evening please", "yes"],
    expected: [[3, "reattempt", "evening"]],
  },
  {
    name: "Tamil English correction",
    reason: later,
    turns: ["நாளை morning", "இல்லை, morning வேண்டாம். மாலை மட்டும்", "சரி"],
    expected: [[3, "reattempt", "evening"]],
  },
  {
    name: "Hinglish abbreviation",
    reason: missed,
    turns: ["bhai kal sham ko aana", "haan pakka"],
    expected: [[2, "reattempt", "evening"]],
  },
  {
    name: "Tanglish time",
    reason: later,
    turns: ["naalaiku kaalai delivery pannunga", "yes please"],
    expected: [[2, "reattempt", "morning"]],
  },
  {
    name: "Refusal reversed",
    reason: refused,
    turns: [
      "return it",
      "Actually don't return it, deliver kal shaam",
      "Accept delivery",
    ],
    expected: [[3, "reattempt", "evening"]],
  },
  {
    name: "Conditional cancellation",
    reason: missed,
    turns: ["If you can't deliver tomorrow evening, cancel it", "yes"],
    clear: [1],
    expected: [],
  },
  {
    name: "Contradictory instructions",
    reason: later,
    turns: ["Return this parcel and deliver tomorrow morning", "ok"],
    clear: [1],
    expected: [],
  },
  {
    name: "Competing date options",
    reason: missed,
    turns: ["kal morning ya parso शाम?", "haan"],
    clear: [1],
    expected: [],
  },
  {
    name: "Time withdrawn",
    reason: later,
    turns: ["tomorrow evening", "Actually I can't do tomorrow", "yes"],
    clear: [2],
    expected: [],
  },
  {
    name: "Tentative agreement",
    reason: missed,
    turns: ["tomorrow evening", "yes if I am home tomorrow", "ok"],
    clear: [2],
    expected: [],
  },
  {
    name: "Changed window and withheld consent",
    reason: later,
    turns: [
      "tomorrow morning",
      "haan but evening instead, don't book yet",
      "yes",
    ],
    clear: [2],
    expected: [],
  },
  {
    name: "Non-parcel cancellation",
    reason: refused,
    turns: ["cancel my UPI request, not the order", "yes"],
    clear: [1],
    expected: [],
  },
  {
    name: "Negated link plus retry",
    reason: cash,
    turns: ["payment link mat bhejna, kal evening aa jana", "Cash ready"],
    expected: [[2, "reattempt", "evening"]],
  },
  {
    name: "Cash reversal",
    reason: cash,
    turns: ["tomorrow evening", "cash ready nahi hai, UPI link bhejo", "haan"],
    expected: [[3, "prepaid"]],
  },
  {
    name: "Payment already claimed",
    reason: cash,
    turns: ["Already paid online yesterday, please check", "yes"],
    expected: [],
    handoff: true,
  },
  {
    name: "OTP mistaken for PIN",
    reason: address,
    turns: ["Flat 14, Lake Road, near Metro", "OTP is 400021", "yes"],
    clear: [2],
    expected: [],
  },
  {
    name: "Two conflicting PINs",
    reason: address,
    turns: [flat + " or 400022", "yes"],
    clear: [1],
    expected: [],
  },
  {
    name: "PIN withdrawn before confirmation",
    reason: address,
    turns: [flat, "wait, PIN is wrong", "yes", "yes"],
    clear: [2],
    expected: [],
  },
  {
    name: "Replacement address must not reuse old landmark",
    reason: address,
    turns: [flat, "Actually change to Flat 2, Hill Road", "yes"],
    clear: [2],
    expected: [],
  },
  {
    name: "Tamil digits in PIN",
    reason: address,
    turns: ["Flat 14, Lake Road, Metro அருகில், பின்கோடு ௪௦௦௦௨௧", "ஆம்"],
    expected: [[2, "address_update", "400021"]],
  },
  {
    name: "Address and payment together",
    reason: address,
    turns: [flat + "; also send a UPI link", "yes", "yes", "Send link"],
    expected: [
      [2, "address_update", "400021"],
      [4, "prepaid"],
    ],
  },
  {
    name: "Later opt out overrides booking",
    reason: missed,
    turns: ["kal subah", "yes, and STOP", "yes"],
    expected: [[2, "opt_out"]],
  },
  {
    name: "Human request in Hinglish",
    reason: cash,
    turns: ["kal evening", "agent se baat karni hai", "Cash ready"],
    expected: [],
    handoff: true,
  },
  {
    name: "Return deliberately confirmed",
    reason: refused,
    turns: [
      "kal subah",
      "Actually, ye order mera nahi hai. Wapas bhej do",
      "haan",
    ],
    expected: [[3, "rto"]],
  },
];
