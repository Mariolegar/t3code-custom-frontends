import { useEffect, useId, useRef, useState } from "react";
import type { HTMLAttributes } from "react";

import {
  buildAreaPath,
  CHART_TOKENS,
  clamp,
  familyColor,
  familyGlyph,
  formatCompact,
  monotonePath,
  niceScale,
  normalizeSeries,
  placeBadges,
  seriesPeak,
  timeTicks,
} from "./chartMath";
import type { ChartGlyphKind, TimePoint } from "./chartMath";

export interface ChartSeries {
  id: string;
  label: string;
  family: string;
  color?: string;
  points: ReadonlyArray<TimePoint>;
  estimated?: boolean;
}

export interface TimeSeriesChartProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  series: ReadonlyArray<ChartSeries>;
  windowMs?: number;
  height?: number;
  yLabel?: string;
  showGrid?: boolean;
  showEndBadge?: boolean;
  emptyLabel?: string;
  showArea?: boolean;
  nowMs?: number;
}

const MONO_FONT = 'ui-monospace, "SF Mono", "Cascadia Mono", monospace';
const UI_FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

function useContainerWidth() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(640);

  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const update = (nextWidth: number) => {
      if (!Number.isFinite(nextWidth) || nextWidth <= 0) return;
      setWidth((current) => (Math.abs(current - nextWidth) > 0.5 ? nextWidth : current));
    };
    update(element.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") {
      const onResize = () => update(element.getBoundingClientRect().width);
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}

function truncateLabel(label: string, maxLength: number): string {
  if (label.length <= maxLength) return label;
  return `${label.slice(0, Math.max(1, maxLength - 1))}…`;
}

function Glyph({
  kind,
  x,
  y,
  color,
}: {
  kind: ChartGlyphKind;
  x: number;
  y: number;
  color: string;
}) {
  if (kind === "circle") return <circle cx={x} cy={y} r={3.2} fill={color} />;
  if (kind === "square")
    return <rect x={x - 3} y={y - 3} width={6} height={6} rx={1} fill={color} />;
  if (kind === "triangle") {
    return (
      <path
        d={`M ${x} ${y - 3.4} L ${x + 3.2} ${y + 2.8} L ${x - 3.2} ${y + 2.8} Z`}
        fill={color}
      />
    );
  }
  return (
    <path
      d={`M ${x} ${y - 3.6} L ${x + 3.4} ${y} L ${x} ${y + 3.6} L ${x - 3.4} ${y} Z`}
      fill={color}
    />
  );
}

export function TimeSeriesChart(props: TimeSeriesChartProps) {
  const {
    className,
    style,
    series,
    windowMs = 60_000,
    height = 280,
    yLabel,
    showGrid = true,
    showEndBadge = true,
    emptyLabel = "Sin datos en esta ventana",
    showArea = true,
    nowMs,
    "aria-label": ariaLabel,
    ...rest
  } = props;

  const { ref: containerRef, width } = useContainerWidth();
  const chartId = useId().replace(/:/g, "");
  const [scaleMax, setScaleMax] = useState<number | null>(null);
  let latestT = Number.NEGATIVE_INFINITY;
  for (const item of series) {
    for (const point of item.points) {
      if (Number.isFinite(point.t) && point.t > latestT) latestT = point.t;
    }
  }
  const now = nowMs ?? (Number.isFinite(latestT) ? latestT : 0);
  const safeWindow = Math.max(1000, windowMs);
  const safeHeight = Math.max(80, height);
  const svgWidth = Math.max(160, width);
  const topMargin = yLabel ? 20 : 12;
  const leftMargin = 46;
  const rightMargin = 14;
  const bottomMargin = 24;
  const plotLeft = leftMargin;
  const plotRight = Math.max(plotLeft + 40, svgWidth - rightMargin);
  const plotTop = topMargin;
  const plotBottom = Math.max(plotTop + 40, safeHeight - bottomMargin);
  const plotWidth = plotRight - plotLeft;
  const plotHeight = plotBottom - plotTop;
  const startMs = now - safeWindow;

  const prepared = series.map((item) => {
    const points = normalizeSeries(item.points, { windowMs: safeWindow, nowMs: now });
    const last = points[points.length - 1];
    return {
      series: item,
      points,
      color: item.color ?? familyColor(item.family),
      glyph: familyGlyph(item.family),
      current: last?.rate ?? 0,
    };
  });

  const hasData = prepared.some((item) => item.points.length > 0);
  let peakPoint: TimePoint | null = null;
  for (const item of prepared) {
    const peak = seriesPeak(item.points);
    if (peak && (!peakPoint || peak.rate > peakPoint.rate)) peakPoint = peak;
  }
  const dataMax = peakPoint?.rate ?? 0;
  const scale = niceScale(dataMax, scaleMax, { hysteresis: 0.2, targetTicks: 4 });
  if (scale.max !== scaleMax) setScaleMax(scale.max);

  const xScale = (t: number) => plotLeft + ((t - startMs) / safeWindow) * plotWidth;
  const yScale = (rate: number) => plotBottom - clamp(rate / scale.max, 0, 1) * plotHeight;
  const tickStep = Math.max(1000, Math.round(safeWindow / 4000) * 1000);
  const xTicks = timeTicks(now, safeWindow, tickStep);
  const clipId = `chart-clip-${chartId}`;
  const gradientId = (index: number) => `chart-grad-${chartId}-${index}`;
  const summaryParts: string[] = [];
  for (const item of prepared) {
    if (item.points.length === 0) continue;
    summaryParts.push(`${item.series.label} ${formatCompact(item.current)} tok/s`);
  }
  if (peakPoint && peakPoint.rate > 0) {
    const age = Math.max(0, Math.round((now - peakPoint.t) / 1000));
    summaryParts.push(`pico ${formatCompact(peakPoint.rate)} tok/s hace ${age} s`);
  }
  const summary = summaryParts.length > 0 ? summaryParts.join(", ") : emptyLabel;

  const badgeMinY = plotTop + 11;
  const badgeMaxY = Math.max(badgeMinY, plotBottom - 11);
  const badgeItems = showEndBadge
    ? prepared.flatMap((item) => {
        if (item.points.length === 0) return [];
        const last = item.points[item.points.length - 1]!;
        const lastX = xScale(last.t);
        const lastY = yScale(last.rate);
        const label = truncateLabel(item.series.label, svgWidth < 420 ? 10 : 14);
        const text = `${label} ${formatCompact(item.current)}`;
        const badgeWidth = 25 + text.length * 6.2;
        const placementRight = lastX + 8 + badgeWidth <= plotRight - 2;
        const badgeX = clamp(
          placementRight ? lastX + 8 : lastX - badgeWidth - 8,
          plotLeft + 2,
          Math.max(plotLeft + 2, plotRight - badgeWidth - 2),
        );
        return [
          {
            key: item.series.id,
            text,
            color: item.color,
            glyph: item.glyph,
            lastX,
            lastY,
            desiredY: clamp(lastY, badgeMinY, badgeMaxY),
            badgeX,
            badgeWidth,
            placementRight,
          },
        ];
      })
    : [];
  const badgeYs = placeBadges(
    badgeItems.map((item) => item.desiredY),
    22,
    badgeMinY,
    badgeMaxY,
  );

  return (
    <div
      {...rest}
      ref={containerRef}
      role={rest.role ?? "img"}
      aria-label={ariaLabel ?? summary}
      className={["chart-timeseries", className].filter(Boolean).join(" ")}
      style={{ position: "relative", width: "100%", minWidth: 0, ...style }}
    >
      <svg
        aria-hidden="true"
        width="100%"
        height={safeHeight}
        viewBox={`0 0 ${svgWidth} ${safeHeight}`}
        preserveAspectRatio="none"
        style={{ display: "block", overflow: "hidden" }}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={plotLeft} y={plotTop} width={plotWidth} height={plotHeight} rx={2} />
          </clipPath>
          {showArea
            ? prepared.map((item, index) =>
                item.points.length > 1 ? (
                  <linearGradient
                    key={item.series.id}
                    id={gradientId(index)}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor={item.color} stopOpacity={0.14} />
                    <stop offset="100%" stopColor={item.color} stopOpacity={0} />
                  </linearGradient>
                ) : null,
              )
            : null}
        </defs>

        {showGrid ? (
          <g>
            {xTicks.map((tick) => {
              const x = plotLeft + tick.position * plotWidth;
              return (
                <line
                  key={tick.t}
                  x1={x}
                  y1={plotTop}
                  x2={x}
                  y2={plotBottom}
                  stroke={CHART_TOKENS.lineSoft}
                  strokeWidth={1}
                />
              );
            })}
            {hasData
              ? scale.ticks.map((tick) => {
                  if (tick <= 0) return null;
                  const y = yScale(tick);
                  if (y < plotTop - 0.5 || y > plotBottom + 0.5) return null;
                  return (
                    <line
                      key={tick}
                      x1={plotLeft}
                      y1={y}
                      x2={plotRight}
                      y2={y}
                      stroke={CHART_TOKENS.line}
                      strokeWidth={1}
                      opacity={0.8}
                    />
                  );
                })
              : null}
          </g>
        ) : null}

        <line
          x1={plotLeft}
          y1={plotBottom}
          x2={plotRight}
          y2={plotBottom}
          stroke={hasData ? CHART_TOKENS.line : CHART_TOKENS.lineSoft}
          strokeWidth={hasData ? 1 : 1}
          strokeDasharray={hasData ? "none" : "3 4"}
        />

        {yLabel ? (
          <text
            x={plotLeft}
            y={11}
            fill={CHART_TOKENS.text3}
            fontSize={11}
            fontFamily={MONO_FONT}
            letterSpacing="0.04em"
          >
            {yLabel}
          </text>
        ) : null}

        {hasData
          ? scale.ticks.map((tick) => {
              const y = yScale(tick);
              if (y < plotTop - 0.5 || y > plotBottom + 0.5) return null;
              return (
                <text
                  key={tick}
                  x={plotLeft - 8}
                  y={y}
                  textAnchor="end"
                  dominantBaseline="central"
                  fill={CHART_TOKENS.text3}
                  fontSize={11}
                  fontFamily={MONO_FONT}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {formatCompact(tick)}
                </text>
              );
            })
          : null}

        {xTicks.map((tick, index) => {
          const x = plotLeft + tick.position * plotWidth;
          const anchor = index === 0 ? "start" : index === xTicks.length - 1 ? "end" : "middle";
          return (
            <text
              key={tick.t}
              x={x}
              y={safeHeight - 6}
              textAnchor={anchor}
              fill={CHART_TOKENS.text3}
              fontSize={11}
              fontFamily={MONO_FONT}
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {tick.label}
            </text>
          );
        })}

        <g clipPath={`url(#${clipId})`}>
          {prepared.map((item, index) => {
            if (item.points.length === 0) return null;
            const xy = item.points.map((point) => ({
              x: xScale(point.t),
              y: yScale(point.rate),
            }));
            const curve = monotonePath(xy);
            const area = showArea && xy.length > 1 ? buildAreaPath(xy, plotBottom) : "";
            return (
              <g key={item.series.id}>
                {area ? <path d={area} fill={`url(#${gradientId(index)})`} /> : null}
                <path
                  d={curve}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={1.75}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={item.series.estimated ? "4 3" : "none"}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
        </g>

        {prepared.map((item) => {
          if (item.points.length === 0) return null;
          const last = item.points[item.points.length - 1]!;
          return (
            <circle
              key={`${item.series.id}-end`}
              cx={xScale(last.t)}
              cy={yScale(last.rate)}
              r={3}
              fill={item.color}
              stroke={CHART_TOKENS.surface}
              strokeWidth={1.5}
            />
          );
        })}

        {badgeItems.map((item, index) => {
          const badgeY = badgeYs[index] ?? item.desiredY;
          const guideEndX = item.placementRight ? item.badgeX : item.badgeX + item.badgeWidth;
          const needsGuide = Math.abs(badgeY - item.lastY) > 0.75 || !item.placementRight;
          return (
            <g key={`${item.key}-badge`}>
              {needsGuide ? (
                <line
                  x1={item.lastX}
                  y1={item.lastY}
                  x2={guideEndX}
                  y2={badgeY}
                  stroke={item.color}
                  strokeOpacity={0.45}
                  strokeWidth={1}
                />
              ) : null}
              <rect
                x={item.badgeX}
                y={badgeY - 10}
                width={item.badgeWidth}
                height={20}
                rx={4}
                fill={CHART_TOKENS.surface2}
                stroke={item.color}
                strokeOpacity={0.55}
                strokeWidth={1}
              />
              <Glyph kind={item.glyph} x={item.badgeX + 10} y={badgeY} color={item.color} />
              <text
                x={item.badgeX + 18}
                y={badgeY}
                dominantBaseline="central"
                fill={CHART_TOKENS.text}
                fontSize={11}
                fontFamily={MONO_FONT}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {item.text}
              </text>
            </g>
          );
        })}

        {!hasData ? (
          <text
            x={plotLeft + plotWidth / 2}
            y={plotTop + plotHeight / 2}
            textAnchor="middle"
            fill={CHART_TOKENS.text2}
            fontSize={12}
            fontFamily={UI_FONT}
          >
            {emptyLabel}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
