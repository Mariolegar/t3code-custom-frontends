import { useEffect, useState } from "react";
import type { HTMLAttributes } from "react";

import { CHART_TOKENS, clamp, formatDurationMs } from "./chartMath";

export type WaterfallStatus = "ok" | "error" | "retry" | "running";

export interface WaterfallBarProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  label: string;
  offsetMs: number;
  durationMs: number;
  spanMs?: number;
  color?: string;
  status?: WaterfallStatus;
  showDuration?: boolean;
}

const STATUS_META: Record<WaterfallStatus, { glyph: string; label: string }> = {
  ok: { glyph: "✓", label: "ok" },
  error: { glyph: "✕", label: "error" },
  retry: { glyph: "↻", label: "reintento" },
  running: { glyph: "●", label: "en curso" },
};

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

export function WaterfallBar(props: WaterfallBarProps) {
  const {
    className,
    style,
    label,
    offsetMs,
    durationMs,
    spanMs = 60_000,
    color,
    status = "ok",
    showDuration = true,
    "aria-label": ariaLabel,
    ...rest
  } = props;

  const reducedMotion = usePrefersReducedMotion();
  const safeSpan = Number.isFinite(spanMs) && spanMs > 0 ? spanMs : 60_000;
  const offset = Number.isFinite(offsetMs) ? Math.max(0, offsetMs) : 0;
  const duration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
  const leftPct = clamp((offset / safeSpan) * 100, 0, 100);
  const rawWidthPct = (duration / safeSpan) * 100;
  const widthPct = clamp(rawWidthPct, duration > 0 ? 0.6 : 0, Math.max(0, 100 - leftPct));
  const barColor =
    status === "error"
      ? CHART_TOKENS.red
      : status === "retry"
        ? CHART_TOKENS.amber
        : status === "running"
          ? CHART_TOKENS.accent
          : (color ?? CHART_TOKENS.accent);
  const meta = STATUS_META[status];
  const durationText = formatDurationMs(duration);
  const summary =
    ariaLabel ?? `${label}, ${meta.label}, ${durationText} a los ${formatDurationMs(offset)}`;

  return (
    <div
      {...rest}
      role={rest.role ?? "group"}
      aria-label={summary}
      className={["chart-waterfall-row", className].filter(Boolean).join(" ")}
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(72px, 128px) minmax(0, 1fr) auto",
        alignItems: "center",
        gap: 10,
        minHeight: 32,
        width: "100%",
        minWidth: 0,
        ...style,
      }}
    >
      <span
        className="chart-waterfall-label"
        style={{
          color: CHART_TOKENS.text,
          fontSize: 12,
          lineHeight: 1.2,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </span>

      <span
        className="chart-waterfall-track"
        style={{
          position: "relative",
          display: "block",
          height: 16,
          borderRadius: 2,
          backgroundColor: CHART_TOKENS.lineSoft,
          overflow: "hidden",
          minWidth: 0,
        }}
      >
        <span
          className="chart-waterfall-bar"
          style={{
            position: "absolute",
            top: 3,
            bottom: 3,
            left: `${leftPct}%`,
            width: `${widthPct}%`,
            minWidth: duration > 0 ? 2 : 0,
            borderRadius: 2,
            backgroundColor: barColor,
            backgroundImage:
              status === "retry"
                ? "repeating-linear-gradient(135deg, rgba(0,0,0,0.28) 0 3px, transparent 3px 6px)"
                : "none",
            border: status === "retry" ? `1px dashed ${CHART_TOKENS.amber}` : "none",
            boxSizing: "border-box",
            transition: reducedMotion ? "none" : "left 180ms ease-out, width 180ms ease-out",
          }}
        />
      </span>

      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: 6,
          minWidth: 0,
        }}
      >
        {showDuration ? (
          <span
            className="chart-waterfall-duration"
            style={{
              color: CHART_TOKENS.text2,
              fontFamily: 'ui-monospace, "SF Mono", "Cascadia Mono", monospace',
              fontVariantNumeric: "tabular-nums",
              fontSize: 11,
              lineHeight: 1.2,
              whiteSpace: "nowrap",
            }}
          >
            {durationText}
          </span>
        ) : null}
        <span
          className="chart-waterfall-status"
          aria-hidden="true"
          style={{
            color: barColor,
            fontSize: 11,
            lineHeight: 1,
            width: 12,
            textAlign: "center",
          }}
        >
          {meta.glyph}
        </span>
        <span
          style={{
            position: "absolute",
            width: 1,
            height: 1,
            overflow: "hidden",
            clip: "rect(0 0 0 0)",
            whiteSpace: "nowrap",
          }}
        >
          {meta.label}
        </span>
      </span>
    </div>
  );
}
