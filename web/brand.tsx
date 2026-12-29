import type { CSSProperties } from "react";

// Pilot colours for the customer page, not the brands' official ones.
// Each must carry white text (see tests/desk.test.ts).
export const brandColours: Record<string, string> = {
  Wakefit: "#4a3fb0",
  Bewakoof: "#8a5a00",
  boAt: "#c4122f",
  "Lenskart Lite": "#00707a",
  Plum: "#7a2a6c",
  Snitch: "#33403a",
  Mamaearth: "#2c7431",
  "Sugar Cosmetics": "#c2185b",
  "The Souled Store": "#b3400e",
  "Bombay Shaving Co": "#1c4f7c",
};
export const brandColour = (brand?: string) =>
  brandColours[brand ?? ""] ?? "#1b4fd1";
// Buttons, bubbles and focus rings on the page all read --route.
export const livery = (brand?: string) =>
  ({ "--route": brandColour(brand) }) as CSSProperties;

/* The dispatch.svg truck, repainted white with the brand's colour. */
export function Truck() {
  return (
    <div className="road" aria-hidden="true">
      <svg viewBox="-54 0 206 75">
        <path
          d="M-37 29H-6m-46 9h40m-22 10h28"
          stroke="#fff"
          strokeOpacity=".6"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path fill="#fff" d="M2 8Q2 2 8 2h86v59H2Z" />
        <path fill="#fff" d="M97 14h20q6 0 10 7l15 23 4 4v13H97Z" />
        <path
          fill="var(--route)"
          d="M106 21h11q3 0 6 5l9 15h-26ZM2 49h92v5H2Z"
        />
        <path
          fill="var(--route)"
          d="M29 10h26q13 0 10 11-2 6-10 8l8 10H52L42 24h10q4 0 4-4t-4-3H26Zm0 11h10l3 6H27zm1 10h14l5 8H35Z"
        />
        {[27, 119].map((x) => (
          <g key={x}>
            <circle cx={x} cy="61" r="13" fill="var(--ink)" />
            <circle cx={x} cy="61" r="5" fill="#fff" />
          </g>
        ))}
      </svg>
    </div>
  );
}
