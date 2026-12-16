import type { ReactNode } from "react";

import { familyColor, familyGlyph } from "../../charts/chartMath";
import { cx } from "../../lib/cx";
import type { TokenSegment, UsageCostQuality } from "./model";

export type QualityTone = "measured" | "estimated" | "partial" | "unknown";

export function costQualityTone(quality: UsageCostQuality): QualityTone {
  switch (quality) {
    case "reported":
      return "measured";
    case "priced":
      return "estimated";
    case "mixed":
      return "partial";
    case "unpriced":
      return "unknown";
  }
}

const defaultLabels: Record<QualityTone, string> = {
  measured: "medido",
  estimated: "estimado",
  partial: "parcial",
  unknown: "sin dato",
};

export function QualityTag({
  tone,
  label,
}: {
  readonly tone: QualityTone;
  readonly label?: string;
}) {
  return (
    <span className="costs-quality-tag">
      <span className={cx("quality-dot", `quality-dot-${tone}`)} aria-hidden="true" />
      <span>{label ?? defaultLabels[tone]}</span>
    </span>
  );
}

export interface LegendItem {
  readonly id: string;
  readonly label: string;
  readonly tone: TokenSegment["tone"];
  readonly value: string;
}

export function TokenLegend({ items }: { readonly items: readonly LegendItem[] }) {
  return (
    <ul className="costs-legend">
      {items.map((item) => (
        <li key={item.id} className="costs-legend-item">
          <span className="costs-legend-label">
            <span className={cx("costs-swatch", `costs-tone-${item.tone}`)} aria-hidden="true" />
            {item.label}
          </span>
          <span className="costs-legend-value">{item.value}</span>
        </li>
      ))}
    </ul>
  );
}

export function TokenBar({
  segments,
  ariaLabel,
}: {
  readonly segments: readonly TokenSegment[];
  readonly ariaLabel: string;
}) {
  const visible = segments.filter((segment) => segment.tokens > 0 && segment.share !== null);
  return (
    <div className="costs-token-bar" role="img" aria-label={ariaLabel}>
      {visible.length === 0 ? (
        <span className="costs-token-bar-empty" aria-hidden="true" />
      ) : (
        visible.map((segment) => (
          <span
            key={segment.id}
            className={cx("costs-token-bar-seg", `costs-tone-${segment.tone}`)}
            style={{ width: `${(segment.share ?? 0) * 100}%` }}
            aria-hidden="true"
          />
        ))
      )}
    </div>
  );
}

export function tokenBarLabel({
  segments,
  prefix,
}: {
  readonly segments: readonly TokenSegment[];
  readonly prefix: string;
}) {
  const parts = segments
    .filter((segment) => segment.tokens > 0 && segment.share !== null)
    .map((segment) => `${segment.label} ${Math.round((segment.share ?? 0) * 100)}%`);
  return `${prefix}: ${parts.length > 0 ? parts.join(", ") : "sin tokens"}`;
}

export function FamilyMark({ family }: { readonly family: string }) {
  const color = familyColor(family);
  const glyph = familyGlyph(family);
  return (
    <svg
      className="costs-family-mark"
      width="10"
      height="10"
      viewBox="0 0 10 10"
      aria-hidden="true"
    >
      {glyph === "circle" ? (
        <circle cx="5" cy="5" r="4" fill={color} />
      ) : glyph === "square" ? (
        <rect x="1.5" y="1.5" width="7" height="7" rx="1" fill={color} />
      ) : glyph === "diamond" ? (
        <path d="M5 1 9 5 5 9 1 5Z" fill={color} />
      ) : (
        <path d="M5 1.5 9 8.5H1Z" fill={color} />
      )}
    </svg>
  );
}

export function SectionHeading({
  title,
  aside,
}: {
  readonly title: string;
  readonly aside?: ReactNode;
}) {
  return (
    <div className="costs-section-head">
      <h3 className="costs-section-title">{title}</h3>
      {aside ?? null}
    </div>
  );
}
