import { useId } from "react";
import type { SVGProps } from "react";

import {
  buildAreaPath,
  CHART_TOKENS,
  familyColor,
  formatCompact,
  monotonePath,
  normalizeSeries,
} from "./chartMath";
import type { TimePoint, XYPoint } from "./chartMath";

export interface SparklineProps extends Omit<
  SVGProps<SVGSVGElement>,
  "points" | "values" | "children"
> {
  points?: ReadonlyArray<TimePoint>;
  values?: ReadonlyArray<number>;
  windowMs?: number;
  nowMs?: number;
  height?: number;
  color?: string;
  family?: string;
  showArea?: boolean;
  strokeWidth?: number;
}

export function Sparkline(props: SparklineProps) {
  const {
    className,
    style,
    points,
    values,
    windowMs,
    nowMs,
    height = 32,
    color,
    family,
    showArea = true,
    strokeWidth = 1.5,
    "aria-label": ariaLabel,
    ...rest
  } = props;

  const gradientId = `chart-spark-${useId().replace(/:/g, "")}`;
  const H = Math.max(12, height);
  const W = 100;
  const pad = 2;
  const stroke = color ?? (family ? familyColor(family) : CHART_TOKENS.accent);

  let series: Array<{ t: number; rate: number }> = [];
  if (points && points.length > 0) {
    const clean = normalizeSeries(points);
    if (windowMs !== undefined && clean.length > 0) {
      const end = nowMs ?? clean[clean.length - 1]!.t;
      series = normalizeSeries(clean, { windowMs, nowMs: end });
    } else {
      series = clean;
    }
  } else if (values && values.length > 0) {
    series = values
      .filter((value) => Number.isFinite(value))
      .map((rate, index) => ({ t: index, rate }));
  }

  let minRate = 0;
  let maxRate = 0;
  for (const point of series) {
    if (point.rate < minRate) minRate = point.rate;
    if (point.rate > maxRate) maxRate = point.rate;
  }
  const top = maxRate > minRate ? maxRate : Math.max(1, maxRate + 1);
  const range = top - minRate > 0 ? top - minRate : 1;

  let start = 0;
  let end = 1;
  if (series.length > 0) {
    const firstT = series[0]!.t;
    const lastT = series[series.length - 1]!.t;
    if (points && windowMs !== undefined) {
      const anchor = nowMs ?? lastT;
      start = anchor - windowMs;
      end = anchor;
    } else {
      start = firstT;
      end = nowMs !== undefined && points ? Math.max(nowMs, firstT + 1) : lastT;
      if (end <= start) end = start + 1;
    }
  } else if (points && windowMs !== undefined) {
    const anchor = nowMs ?? 0;
    start = anchor - windowMs;
    end = anchor;
  }
  const span = Math.max(1e-9, end - start);
  const xy: XYPoint[] = series.map((point) => {
    const fraction = series.length === 1 ? 0.5 : (point.t - start) / span;
    const y = pad + (1 - (point.rate - minRate) / range) * Math.max(1, H - pad * 2);
    return { x: pad + fraction * (W - pad * 2), y };
  });

  const curve = monotonePath(xy);
  const area = showArea && xy.length > 1 ? buildAreaPath(xy, H) : "";
  const last = series[series.length - 1];
  const current = last?.rate ?? 0;
  const summary =
    series.length === 0
      ? "Sin datos"
      : `Mini serie: actual ${formatCompact(current)}, máximo ${formatCompact(maxRate)}`;

  return (
    <svg
      {...rest}
      role={rest.role ?? "img"}
      aria-label={ariaLabel ?? summary}
      className={["chart-sparkline", className].filter(Boolean).join(" ")}
      style={{ display: "block", width: "100%", overflow: "visible", ...style }}
      width="100%"
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity={0.16} />
          <stop offset="100%" stopColor={stroke} stopOpacity={0} />
        </linearGradient>
      </defs>
      {series.length === 0 ? (
        <line
          x1={pad}
          y1={H - pad}
          x2={W - pad}
          y2={H - pad}
          stroke={CHART_TOKENS.line}
          strokeWidth={1}
          strokeDasharray="2 3"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      {area ? <path d={area} fill={`url(#${gradientId})`} /> : null}
      {curve ? (
        <path
          d={curve}
          fill="none"
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
    </svg>
  );
}
