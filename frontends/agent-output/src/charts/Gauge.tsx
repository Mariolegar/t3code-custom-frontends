import { useEffect, useState } from "react";
import type { HTMLAttributes } from "react";

import { CHART_TOKENS, clamp, formatCompact } from "./chartMath";

export interface GaugeProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  value: number;
  max: number;
  thresholds?: ReadonlyArray<number>;
  label?: string;
  height?: number;
  segments?: number;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return reduced;
}

function thresholdPercent(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return raw <= 1 ? raw * 100 : raw;
}

export function Gauge(props: GaugeProps) {
  const {
    className,
    style,
    value,
    max,
    thresholds = [],
    label,
    height = 10,
    segments = 24,
    "aria-label": ariaLabel,
    ...rest
  } = props;

  const reducedMotion = usePrefersReducedMotion();
  const safeMax = Number.isFinite(max) && max > 0 ? max : 0;
  const isValid = Number.isFinite(value) && safeMax > 0;
  const safeValue = isValid ? clamp(value, 0, safeMax) : 0;
  const ratio = safeMax > 0 ? safeValue / safeMax : 0;
  const percent = ratio * 100;
  const sortedThresholds = Array.from(
    new Set(
      thresholds
        .map(thresholdPercent)
        .filter((threshold) => Number.isFinite(threshold) && threshold > 0),
    ),
  ).sort((a, b) => a - b);
  const color =
    sortedThresholds.length === 0
      ? CHART_TOKENS.accent
      : sortedThresholds.length > 1 && percent >= sortedThresholds[1]!
        ? CHART_TOKENS.red
        : percent >= sortedThresholds[0]!
          ? CHART_TOKENS.amber
          : CHART_TOKENS.accent;
  const segmentCount = Number.isFinite(segments)
    ? Math.max(4, Math.min(64, Math.round(segments)))
    : 24;
  const barHeight = Math.max(4, height);
  const valueLabel = isValid ? `${Math.round(percent)}%` : "—";
  const valueText = isValid
    ? `${Math.round(percent)}%${
        sortedThresholds.length > 0
          ? `, umbrales ${sortedThresholds.map((threshold) => `${formatCompact(threshold)}%`).join(" y ")}`
          : ""
      }`
    : "Sin datos";

  return (
    <div
      {...rest}
      role={rest.role ?? "meter"}
      aria-label={ariaLabel ?? label ?? "Medidor"}
      aria-valuemin={0}
      aria-valuemax={safeMax > 0 ? safeMax : 1}
      aria-valuenow={safeValue}
      aria-valuetext={valueText}
      className={["chart-gauge", className].filter(Boolean).join(" ")}
      style={{ display: "grid", gap: 6, width: "100%", minWidth: 0, ...style }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        {label ? (
          <span
            className="chart-gauge-label"
            style={{
              color: CHART_TOKENS.text2,
              fontSize: 12,
              lineHeight: 1.2,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {label}
          </span>
        ) : (
          <span />
        )}
        <span
          className="chart-gauge-value"
          style={{
            color: CHART_TOKENS.text,
            fontFamily: 'ui-monospace, "SF Mono", "Cascadia Mono", monospace',
            fontVariantNumeric: "tabular-nums",
            fontSize: 12,
            lineHeight: 1.2,
            whiteSpace: "nowrap",
          }}
        >
          {valueLabel}
        </span>
      </div>

      <div
        className="chart-gauge-track"
        aria-hidden="true"
        style={{ position: "relative", paddingTop: 2, paddingBottom: 2 }}
      >
        <div style={{ display: "flex", gap: 2, width: "100%" }}>
          {Array.from({ length: segmentCount }, (_, index) => index + 1).map((segmentNumber) => {
            const index = segmentNumber - 1;
            const fill = clamp(ratio * segmentCount - index, 0, 1);
            return (
              <span
                key={segmentNumber}
                style={{
                  flex: "1 1 0",
                  minWidth: 1,
                  height: barHeight,
                  borderRadius: 1,
                  backgroundColor: CHART_TOKENS.lineSoft,
                  overflow: "hidden",
                }}
              >
                <span
                  style={{
                    display: "block",
                    height: "100%",
                    width: `${fill * 100}%`,
                    borderRadius: 1,
                    backgroundColor: color,
                    transition: reducedMotion ? "none" : "width 180ms ease-out",
                  }}
                />
              </span>
            );
          })}
        </div>
        {sortedThresholds.map((threshold, index) => {
          if (threshold > 100) return null;
          return (
            <span
              key={threshold}
              className="chart-gauge-threshold"
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: `${threshold}%`,
                width: 1,
                backgroundColor: index === 0 ? CHART_TOKENS.amber : CHART_TOKENS.red,
                opacity: 0.9,
                pointerEvents: "none",
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
