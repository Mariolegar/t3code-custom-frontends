import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { computeErrorSummary, type ErrorItemInput } from "./errors.ts";

const t0 = Date.parse("2026-01-01T00:00:00.000Z");
const t1 = Date.parse("2026-01-01T00:00:05.000Z");
const resetAt = "2026-01-01T01:00:00.000Z";

describe("computeErrorSummary", () => {
  it("normalizes error items with retry metadata", () => {
    const items: ErrorItemInput[] = [
      {
        id: "e1",
        type: "error",
        status: "failed",
        startedAt: "2026-01-01T00:00:00.000Z",
        completedAt: "2026-01-01T00:00:00.000Z",
        agent: "claude",
        provider: "anthropic",
        failure: {
          class: "provider_error",
          message: "boom",
          code: "500",
          retryable: true,
          resetAt,
        },
        retry: { attempt: 2, maxAttempts: 3, retryDelayMs: 1000 },
      },
    ];
    const summary = computeErrorSummary(items);
    expect(summary.totalErrors).toBe(1);
    expect(summary.totalRetries).toBe(1);
    expect(summary.events).toHaveLength(2);
    expect(summary.events[0]).toMatchObject({
      id: "e1",
      kind: "error",
      atMs: t0,
      failureClass: "provider_error",
      code: "500",
      message: "boom",
      retryable: true,
      resetAtMs: Date.parse(resetAt),
      attempt: 2,
      maxAttempts: 3,
      retryDelayMs: 1000,
      nextRetryAtMs: t0 + 1000,
      agent: "claude",
      provider: "anthropic",
      status: "failed",
      type: "error",
    });
    expect(summary.events[1]).toMatchObject({
      id: "e1:retry",
      kind: "retry",
      atMs: t0,
      attempt: 2,
      maxAttempts: 3,
      retryDelayMs: 1000,
      nextRetryAtMs: t0 + 1000,
    });
    expect(summary.byClass).toEqual({ provider_error: 1 });
    expect(summary.byCode).toEqual({ "500": 1 });
    expect(summary.byAgent).toEqual({ claude: 1 });
    expect(summary.retryableErrorCount).toBe(1);
    expect(summary.nonRetryableErrorCount).toBe(0);
    expect(summary.unknownRetryableErrorCount).toBe(0);
    expect(summary.maxAttempt).toBe(2);
    expect(summary.lastErrorAtMs).toBe(t0);
    expect(summary.lastRetryAtMs).toBe(t0);
  });

  it("merges explicit retry items and sorts chronologically", () => {
    const summary = computeErrorSummary([
      {
        id: "r2",
        type: "retry",
        startedAt: t1,
        attempt: 3,
        maxAttempts: 5,
        retryDelayMs: 2000,
        agent: "openai",
      },
      {
        id: "e2",
        kind: "error",
        type: "system_notice",
        startedAt: t0,
        error: {
          class: "transport_error",
          message: "timeout",
          code: "ETIMEDOUT",
          retryable: false,
        },
      },
      { id: "ok", type: "assistant_message", status: "completed", startedAt: t0 },
    ]);
    expect(summary.events.map((event) => event.id)).toEqual(["e2", "r2"]);
    expect(summary.events[0]).toMatchObject({
      kind: "error",
      failureClass: "transport_error",
      message: "timeout",
      code: "ETIMEDOUT",
      retryable: false,
    });
    expect(summary.totalErrors).toBe(1);
    expect(summary.totalRetries).toBe(1);
    expect(summary.nonRetryableErrorCount).toBe(1);
    expect(summary.byCode).toEqual({ ETIMEDOUT: 1 });
    expect(summary.byAgent).toEqual({ unknown: 1 });
    expect(summary.maxAttempt).toBe(3);
    expect(summary.lastErrorAtMs).toBe(t0);
    expect(summary.lastRetryAtMs).toBe(t1);
  });

  it("falls back to title, message, and string error fields", () => {
    const summary = computeErrorSummary([
      { id: "e3", type: "error", title: "Fallo de red", startedAt: 100 },
      { id: "e4", type: "error", message: "desconocido", startedAt: 50 },
      { id: "e5", type: "error", error: "texto plano", startedAt: 75 },
    ]);
    expect(summary.events.map((event) => event.message)).toEqual([
      "desconocido",
      "texto plano",
      "Fallo de red",
    ]);
    expect(summary.events.every((event) => event.atMs !== null)).toBe(true);
    expect(summary.byClass).toEqual({ unknown: 3 });
    expect(summary.byCode).toEqual({ unknown: 3 });
    expect(summary.unknownRetryableErrorCount).toBe(3);
    expect(summary.maxAttempt).toBeNull();
  });

  it("puts events without timestamps at the end and keeps input order on ties", () => {
    const summary = computeErrorSummary([
      { id: "late", type: "error", startedAt: 200 },
      { id: "undated-a", type: "error" },
      { id: "undated-b", type: "error" },
      { id: "first", type: "error", startedAt: 100 },
      { id: "tie", type: "error", startedAt: 100 },
    ]);
    expect(summary.events.map((event) => event.id)).toEqual([
      "first",
      "tie",
      "late",
      "undated-a",
      "undated-b",
    ]);
    expect(summary.events[3]?.atMs).toBeNull();
    expect(summary.lastErrorAtMs).toBe(200);
    expect(summary.lastRetryAtMs).toBeNull();
  });

  it("returns an empty summary for non-error items", () => {
    const summary = computeErrorSummary([
      { id: "a", type: "assistant_message", status: "completed" },
    ]);
    expect(summary.events).toEqual([]);
    expect(summary.totalErrors).toBe(0);
    expect(summary.totalRetries).toBe(0);
    expect(summary.byClass).toEqual({});
    expect(summary.maxAttempt).toBeNull();
    expect(summary.lastErrorAtMs).toBeNull();
  });

  it("is structurally compatible with contract turn error items", () => {
    type ContractErrorFields = Pick<
      Extract<OrchestrationV2TurnItem, { type: "error" }>,
      | "id"
      | "type"
      | "status"
      | "startedAt"
      | "completedAt"
      | "updatedAt"
      | "title"
      | "failure"
      | "retry"
    >;
    const utc = (ms: number) =>
      ({ epochMilliseconds: ms }) as unknown as NonNullable<ContractErrorFields["startedAt"]>;
    const item: ContractErrorFields = {
      id: "turn-item-1" as ContractErrorFields["id"],
      status: "failed",
      title: null,
      startedAt: utc(t0),
      completedAt: utc(t0),
      updatedAt: utc(t0),
      type: "error",
      failure: {
        class: "usage_limit",
        message: "limit reached",
        code: "rate_limit",
        retryable: true,
      },
      retry: { attempt: 1, maxAttempts: null, retryDelayMs: null },
    };
    const summary = computeErrorSummary([item]);
    expect(summary.totalErrors).toBe(1);
    expect(summary.totalRetries).toBe(1);
    expect(summary.byClass).toEqual({ usage_limit: 1 });
  });

  it("does not emit a phantom retry when retry is null", () => {
    const summary = computeErrorSummary([
      { id: "e-null", type: "error", status: "failed", startedAt: t0, retry: null },
      { id: "e-missing", type: "error", status: "failed", startedAt: t1 },
    ]);
    expect(summary.totalErrors).toBe(2);
    expect(summary.totalRetries).toBe(0);
    expect(summary.events.map((event) => event.id)).toEqual(["e-null", "e-missing"]);
    expect(summary.lastRetryAtMs).toBeNull();
  });
});
