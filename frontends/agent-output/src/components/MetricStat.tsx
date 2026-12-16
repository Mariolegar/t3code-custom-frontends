import type { HTMLAttributes } from "react";

import { cx } from "../lib/cx";

export interface MetricStatProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  label: string;
  value: string | number;
  unit?: string;
  delta?: string;
  hint?: string;
  quality: "measured" | "estimated";
  size?: "sm" | "lg";
  spark?: readonly number[];
}

function SparkBars({ values }: { values: readonly number[] }) {
  if (values.length === 0) return null;
  const max = Math.max(...values, 1);
  const occurrences = new Map<number, number>();
  const bars = values.map((value) => {
    const seen = occurrences.get(value) ?? 0;
    occurrences.set(value, seen + 1);
    return { value, key: `${value}-${seen}` };
  });
  return (
    <span className="metric-spark" aria-hidden="true">
      {bars.map((bar) => (
        <span
          key={bar.key}
          className="metric-spark-bar"
          style={{ height: `${Math.max(8, Math.round((bar.value / max) * 100))}%` }}
        />
      ))}
    </span>
  );
}

export function MetricStat({
  label,
  value,
  unit,
  delta,
  hint,
  quality,
  size = "sm",
  spark,
  className,
  ...rest
}: MetricStatProps) {
  const estimated = quality === "estimated";
  const displayValue = typeof value === "number" ? String(value) : value;
  const prefix = estimated && displayValue !== "—" && !displayValue.startsWith("~") ? "~" : "";

  return (
    <div
      className={cx("metric-stat", `metric-stat-${size}`, className)}
      data-quality={quality}
      {...rest}
    >
      <span className="metric-label">{label}</span>
      <span className="metric-value-row">
        <span className="metric-value figure">
          {prefix}
          {displayValue}
        </span>
        {unit ? <span className="metric-unit">{unit}</span> : null}
        {spark && spark.length > 0 ? <SparkBars values={spark} /> : null}
      </span>
      <span className="metric-foot">
        {delta ? <span className="metric-delta">{delta}</span> : null}
        {hint ? <span className="metric-hint">{hint}</span> : null}
        {estimated ? (
          <span className="metric-quality">
            <span className="quality-dot quality-dot-estimated" aria-hidden="true" />
            <span className="sr-only">valor estimado</span>
          </span>
        ) : null}
      </span>
    </div>
  );
}
