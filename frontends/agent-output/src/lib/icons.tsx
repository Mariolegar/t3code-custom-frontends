import type { SVGProps } from "react";

const base = {
  width: 18,
  height: 18,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.4,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
} satisfies SVGProps<SVGSVGElement>;

export function NowGlyph() {
  return (
    <svg {...base}>
      <path d="M1 8h3.2l2-5 2.8 10 2.2-6.4 1 1.4H15" />
    </svg>
  );
}

export function FlowGlyph() {
  return (
    <svg {...base}>
      <path d="M2 4h8M4 8h10M6 12h7" />
    </svg>
  );
}

export function CostsGlyph() {
  return (
    <svg {...base}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5v6M6.2 6.8h3.1a1.2 1.2 0 0 1 0 2.4H6.7a1.2 1.2 0 0 0 0 2.4h3.1" />
    </svg>
  );
}

export function DesignGlyph() {
  return (
    <svg {...base}>
      <path d="M8 2v12M2 8h12M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4" />
    </svg>
  );
}

export function ThreadGlyph() {
  return (
    <svg {...base} width={14} height={14}>
      <path d="M2.5 4.5h11v7h-11zM2.5 6.5h11M5.5 4.5v2" />
    </svg>
  );
}

export function PauseGlyph() {
  return (
    <svg {...base} width={16} height={16}>
      <path d="M5.5 3.5v9M10.5 3.5v9" strokeWidth={1.8} />
    </svg>
  );
}

export function WaitingGlyph() {
  return (
    <svg width={28} height={28} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="10" stroke="currentColor" strokeDasharray="3 3" />
      <path
        d="M4 14h5l2.2-5 3.2 10 2.6-6.5 1.3 1.5H24"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
