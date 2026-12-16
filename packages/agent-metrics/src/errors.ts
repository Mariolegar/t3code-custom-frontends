import { toEpochMs, type TimestampInput } from "./time.ts";

export interface ErrorFailureInput {
  class?: string | undefined;
  message?: string | undefined;
  code?: string | null | undefined;
  retryable?: boolean | null | undefined;
  resetAt?: TimestampInput;
}

export interface ErrorRetryInput {
  attempt?: number | undefined;
  maxAttempts?: number | null | undefined;
  retryDelayMs?: number | null | undefined;
}

export interface ErrorItemInput {
  id?: string | undefined;
  type?: string | undefined;
  kind?: string | undefined;
  status?: string | null | undefined;
  startedAt?: TimestampInput;
  completedAt?: TimestampInput;
  updatedAt?: TimestampInput;
  title?: string | null | undefined;
  agent?: string | null | undefined;
  provider?: string | null | undefined;
  failure?: ErrorFailureInput | null | undefined;
  retry?: ErrorRetryInput | null | undefined;
  error?: string | ErrorFailureInput | null | undefined;
  message?: string | undefined;
  code?: string | null | undefined;
  retryable?: boolean | null | undefined;
  attempt?: number | undefined;
  maxAttempts?: number | null | undefined;
  retryDelayMs?: number | null | undefined;
}

export interface ErrorEvent {
  id: string;
  kind: "error" | "retry";
  atMs: number | null;
  type: string | null;
  status: string | null;
  failureClass: string | null;
  code: string | null;
  message: string | null;
  retryable: boolean | null;
  resetAtMs: number | null;
  attempt: number | null;
  maxAttempts: number | null;
  retryDelayMs: number | null;
  nextRetryAtMs: number | null;
  agent: string | null;
  provider: string | null;
}

export interface ErrorSummary {
  events: readonly ErrorEvent[];
  totalErrors: number;
  totalRetries: number;
  retryableErrorCount: number;
  nonRetryableErrorCount: number;
  unknownRetryableErrorCount: number;
  byClass: Readonly<Record<string, number>>;
  byCode: Readonly<Record<string, number>>;
  byAgent: Readonly<Record<string, number>>;
  maxAttempt: number | null;
  lastErrorAtMs: number | null;
  lastRetryAtMs: number | null;
}

function blankToNull(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : value;
}

function finiteNonNegative(value: number | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function finitePositive(value: number | undefined | null): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

function objectError(value: ErrorItemInput["error"]): ErrorFailureInput | null {
  return typeof value === "object" && value !== null ? value : null;
}

function sortedRecord(entries: ReadonlyMap<string, number>): Record<string, number> {
  return Object.fromEntries(
    [...entries.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

function increment(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

export function computeErrorSummary(items: readonly ErrorItemInput[]): ErrorSummary {
  const rawEvents: Array<{ event: ErrorEvent; seq: number }> = [];
  let seq = 0;

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item === undefined) continue;
    const type = typeof item.type === "string" ? item.type.trim().toLowerCase() : "";
    const kindHint = typeof item.kind === "string" ? item.kind.trim().toLowerCase() : "";
    const nestedError = objectError(item.error);
    let kind: "error" | "retry" | null = null;
    if (type === "error" || kindHint === "error") kind = "error";
    else if (type === "retry" || kindHint === "retry") kind = "retry";
    else if (item.error !== undefined && item.error !== null) kind = "error";
    if (kind === null) continue;

    const atMs =
      toEpochMs(item.startedAt) ?? toEpochMs(item.completedAt) ?? toEpochMs(item.updatedAt);
    const failure = item.failure ?? nestedError;
    const retry = item.retry ?? null;
    const failureClass = blankToNull(failure?.class);
    const code = blankToNull(failure?.code ?? nestedError?.code ?? item.code);
    const message =
      blankToNull(failure?.message ?? nestedError?.message) ??
      blankToNull(typeof item.error === "string" ? item.error : undefined) ??
      blankToNull(item.message) ??
      blankToNull(item.title);
    const retryable = failure?.retryable ?? nestedError?.retryable ?? item.retryable ?? null;
    const resetAtMs = toEpochMs(failure?.resetAt ?? nestedError?.resetAt);
    const agent = blankToNull(item.agent);
    const provider = blankToNull(item.provider);
    const baseId =
      typeof item.id === "string" && item.id.trim().length > 0 ? item.id : `event-${index}`;

    const attempt = finitePositive(retry?.attempt ?? item.attempt);
    const maxAttempts = finitePositive(retry?.maxAttempts ?? item.maxAttempts);
    const retryDelayMs = finiteNonNegative(retry?.retryDelayMs ?? item.retryDelayMs ?? undefined);
    const nextRetryAtMs = atMs !== null && retryDelayMs !== null ? atMs + retryDelayMs : null;

    const makeEvent = (eventKind: "error" | "retry", id: string): ErrorEvent => ({
      id,
      kind: eventKind,
      atMs,
      type: typeof item.type === "string" ? item.type : null,
      status: typeof item.status === "string" ? item.status : null,
      failureClass,
      code,
      message,
      retryable,
      resetAtMs,
      attempt,
      maxAttempts,
      retryDelayMs,
      nextRetryAtMs,
      agent,
      provider,
    });

    if (kind === "error") {
      rawEvents.push({ event: makeEvent("error", baseId), seq });
      seq += 1;
      if (retry !== null || item.retry !== undefined) {
        rawEvents.push({ event: makeEvent("retry", `${baseId}:retry`), seq });
        seq += 1;
      }
    } else {
      rawEvents.push({ event: makeEvent("retry", baseId), seq });
      seq += 1;
    }
  }

  rawEvents.sort((a, b) => {
    if (a.event.atMs === null && b.event.atMs === null) return a.seq - b.seq;
    if (a.event.atMs === null) return 1;
    if (b.event.atMs === null) return -1;
    if (a.event.atMs !== b.event.atMs) return a.event.atMs - b.event.atMs;
    return a.seq - b.seq;
  });

  const events = rawEvents.map(({ event }) => event);
  const byClass = new Map<string, number>();
  const byCode = new Map<string, number>();
  const byAgent = new Map<string, number>();
  let totalErrors = 0;
  let totalRetries = 0;
  let retryableErrorCount = 0;
  let nonRetryableErrorCount = 0;
  let unknownRetryableErrorCount = 0;
  let maxAttempt: number | null = null;
  let lastErrorAtMs: number | null = null;
  let lastRetryAtMs: number | null = null;

  for (const event of events) {
    if (event.attempt !== null) {
      maxAttempt = maxAttempt === null ? event.attempt : Math.max(maxAttempt, event.attempt);
    }
    if (event.kind === "retry") {
      totalRetries += 1;
      if (event.atMs !== null) {
        lastRetryAtMs = lastRetryAtMs === null ? event.atMs : Math.max(lastRetryAtMs, event.atMs);
      }
      continue;
    }
    totalErrors += 1;
    if (event.atMs !== null) {
      lastErrorAtMs = lastErrorAtMs === null ? event.atMs : Math.max(lastErrorAtMs, event.atMs);
    }
    if (event.retryable === true) retryableErrorCount += 1;
    else if (event.retryable === false) nonRetryableErrorCount += 1;
    else unknownRetryableErrorCount += 1;
    increment(byClass, event.failureClass ?? "unknown");
    increment(byCode, event.code ?? "unknown");
    increment(byAgent, event.agent ?? "unknown");
  }

  return {
    events,
    totalErrors,
    totalRetries,
    retryableErrorCount,
    nonRetryableErrorCount,
    unknownRetryableErrorCount,
    byClass: sortedRecord(byClass),
    byCode: sortedRecord(byCode),
    byAgent: sortedRecord(byAgent),
    maxAttempt,
    lastErrorAtMs,
    lastRetryAtMs,
  };
}
