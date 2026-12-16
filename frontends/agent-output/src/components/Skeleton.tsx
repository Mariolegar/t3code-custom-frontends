import type { HTMLAttributes } from "react";

import { cx } from "../lib/cx";

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  width?: string | number;
  height?: string | number;
  radius?: string | number;
  lines?: number;
  srLabel?: string;
}

const lineWidths = ["100%", "92%", "78%", "86%"];

function toCssSize(value: string | number | undefined): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === "number" ? `${value}px` : value;
}

export function Skeleton({
  width,
  height = 16,
  radius,
  lines = 0,
  srLabel = "Cargando…",
  className,
  style,
  ...rest
}: SkeletonProps) {
  const sharedStyle = {
    width: toCssSize(width),
    height: toCssSize(height),
    borderRadius: toCssSize(radius),
  };

  if (lines > 0) {
    return (
      <div className={cx("skeleton-stack", className)} aria-busy="true" {...rest}>
        {Array.from({ length: lines }, (_, index) => (
          <span
            key={index}
            className="skeleton-block"
            style={{ width: lineWidths[index % lineWidths.length] ?? "100%" }}
            aria-hidden="true"
          />
        ))}
        <span className="sr-only">{srLabel}</span>
      </div>
    );
  }

  return (
    <div
      className={cx("skeleton-block", className)}
      style={{ ...sharedStyle, ...style }}
      aria-busy="true"
      {...rest}
    >
      <span className="sr-only">{srLabel}</span>
    </div>
  );
}
