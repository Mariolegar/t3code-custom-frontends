import type { HTMLAttributes } from "react";

import { cx } from "../lib/cx";

export type StatusPillStatus =
  | "live"
  | "reconnecting"
  | "offline"
  | "paused"
  | "ok"
  | "warn"
  | "error"
  | "muted";

export type StatusTone = "ok" | "warn" | "error" | "muted";

export interface StatusPillProps extends HTMLAttributes<HTMLSpanElement> {
  status: StatusPillStatus;
  label?: string;
  detail?: string;
}

const defaultLabels: Record<StatusPillStatus, string> = {
  live: "En vivo",
  reconnecting: "Reconectando",
  offline: "Sin conexión",
  paused: "Pausado",
  ok: "OK",
  warn: "Advertencia",
  error: "Error",
  muted: "Inactivo",
};

const toneByStatus: Record<StatusPillStatus, StatusTone> = {
  live: "ok",
  ok: "ok",
  reconnecting: "warn",
  warn: "warn",
  offline: "muted",
  paused: "muted",
  error: "error",
  muted: "muted",
};

function StatusGlyph({ status }: { status: StatusPillStatus }) {
  const common = {
    width: 12,
    height: 12,
    viewBox: "0 0 12 12",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  if (status === "live" || status === "ok") {
    return (
      <svg {...common}>
        <circle cx="6" cy="6" r="4.5" fill="currentColor" stroke="none" />
        <path d="M3.8 6.1 5.3 7.6 8.3 4.4" stroke="var(--bg)" strokeWidth="1.4" />
      </svg>
    );
  }
  if (status === "reconnecting" || status === "warn") {
    return (
      <svg {...common}>
        <path d="M6 1.5 10.5 10H1.5L6 1.5Z" />
        <path d="M6 4.6v2.4M6 8.5v.1" />
      </svg>
    );
  }
  if (status === "error") {
    return (
      <svg {...common}>
        <circle cx="6" cy="6" r="4.5" />
        <path d="M4.2 4.2 7.8 7.8M7.8 4.2 4.2 7.8" />
      </svg>
    );
  }
  if (status === "paused") {
    return (
      <svg {...common}>
        <path d="M4 2.5v7M8 2.5v7" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="6" cy="6" r="4.5" strokeDasharray="2.4 2" />
    </svg>
  );
}

export function StatusPill({ status, label, detail, className, ...rest }: StatusPillProps) {
  const tone = toneByStatus[status];
  const text = label ?? defaultLabels[status];

  return (
    <span className={cx("status-pill", `status-pill-${tone}`, className)} {...rest}>
      <span className="status-pill-icon">
        <StatusGlyph status={status} />
      </span>
      <span className="status-pill-label">{text}</span>
      {detail ? <span className="status-pill-detail">{detail}</span> : null}
    </span>
  );
}
