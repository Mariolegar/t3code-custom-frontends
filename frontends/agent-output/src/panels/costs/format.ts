import { formatCompact } from "../../charts/chartMath";
import type { UsageCostQuality } from "./model";

export function formatTokens(tokens: number | null | undefined): string {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens)) return "—";
  return formatCompact(tokens);
}

export function formatFullTokens(tokens: number | null | undefined): string {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens)) return "—";
  try {
    return new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(tokens);
  } catch {
    return String(Math.round(tokens));
  }
}

export function formatInteger(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  try {
    return new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(value);
  } catch {
    return String(Math.round(value));
  }
}

export function formatPercent(pct: number | null | undefined, digits = 0): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return "—";
  return `${pct.toFixed(digits)}%`;
}

export function formatUsd(amount: number | null | undefined, currency = "USD"): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";
  const rawCurrency = currency.trim().length > 0 ? currency.trim() : "USD";
  const digits = Math.abs(amount) > 0 && Math.abs(amount) < 0.01 ? 4 : 2;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: rawCurrency.toUpperCase(),
      minimumFractionDigits: 2,
      maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    return `${rawCurrency} ${amount.toFixed(2)}`;
  }
}

export function formatUsageCost(
  amount: number | null | undefined,
  quality: UsageCostQuality,
): string {
  if (quality === "unpriced") return "—";
  const formatted = formatUsd(amount);
  if (formatted === "—") return formatted;
  return quality === "reported" ? formatted : `~${formatted}`;
}

export function formatDateTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  try {
    return new Intl.DateTimeFormat("es-AR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}
