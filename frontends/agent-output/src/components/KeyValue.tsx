import type { HTMLAttributes, ReactNode } from "react";

import { cx } from "../lib/cx";

export type KeyValueQuality = "measured" | "estimated" | "unknown";

export interface KeyValueProps extends Omit<HTMLAttributes<HTMLDListElement>, "children"> {
  label: string;
  value: ReactNode;
  unit?: string;
  hint?: string;
  quality?: KeyValueQuality;
}

export function KeyValue({
  label,
  value,
  unit,
  hint,
  quality = "measured",
  className,
  ...rest
}: KeyValueProps) {
  const estimated = quality === "estimated";

  return (
    <dl className={cx("key-value", className)} data-quality={quality} {...rest}>
      <dt className="key-value-label">{label}</dt>
      <dd className="key-value-data">
        <span className="key-value-figure figure">
          {estimated && value !== "—" ? "~" : null}
          {value}
          {unit ? <span className="key-value-unit">{unit}</span> : null}
        </span>
        {hint ? <span className="key-value-hint">{hint}</span> : null}
        {estimated ? (
          <span className="quality-dot quality-dot-estimated" aria-label="valor estimado" />
        ) : null}
        {quality === "unknown" ? <span className="sr-only">dato desconocido</span> : null}
      </dd>
    </dl>
  );
}
