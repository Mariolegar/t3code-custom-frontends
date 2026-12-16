import type { HTMLAttributes, ReactNode } from "react";

import { cx } from "../lib/cx";
import { Skeleton } from "./Skeleton";

export type DataQuality = "measured" | "estimated" | "partial";

export interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  quality?: DataQuality;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  empty?: ReactNode;
  children?: ReactNode;
}

const qualityLabels: Record<DataQuality, string> = {
  measured: "medido",
  estimated: "estimado",
  partial: "parcial",
};

function QualityDot({ kind }: { kind: DataQuality }) {
  return <span className={cx("quality-dot", `quality-dot-${kind}`)} aria-hidden="true" />;
}

export function Panel({
  title,
  subtitle,
  actions,
  quality,
  loading = false,
  error,
  onRetry,
  empty,
  children,
  className,
  ...rest
}: PanelProps) {
  const hasError = typeof error === "string" && error.length > 0;
  const hasEmpty = empty !== undefined && empty !== null && empty !== false;
  const titleId = rest.id ? `${rest.id}-title` : undefined;

  return (
    <section
      className={cx("panel", className)}
      aria-label={title}
      {...rest}
      aria-busy={loading || undefined}
    >
      <header className="panel-header">
        <div className="panel-heading">
          <h2 className="panel-title" id={titleId}>
            {title}
          </h2>
          {subtitle ? <p className="panel-subtitle">{subtitle}</p> : null}
        </div>
        <div className="panel-meta">
          {quality ? (
            <span
              className={cx("quality-badge", `quality-badge-${quality}`)}
              aria-label={`Calidad del dato: ${qualityLabels[quality]}`}
            >
              <QualityDot kind={quality} />
              <span aria-hidden="true">{qualityLabels[quality]}</span>
            </span>
          ) : null}
          {actions ? <div className="panel-actions">{actions}</div> : null}
        </div>
      </header>

      <div className="panel-body">
        {loading ? (
          <Skeleton lines={4} srLabel="Cargando panel…" />
        ) : hasError ? (
          <div className="panel-error" role="alert">
            <p className="panel-error-text">{error}</p>
            {onRetry ? (
              <button type="button" className="button" onClick={onRetry}>
                Reintentar
              </button>
            ) : null}
          </div>
        ) : hasEmpty ? (
          <div className="panel-empty">{empty}</div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}
