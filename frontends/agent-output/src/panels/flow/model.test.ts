import { describe, expect, it } from "vite-plus/test";
import type { OrchestrationV2ThreadProjection, OrchestrationV2TurnItem } from "@t3tools/contracts";

import { DEMO_IDS, demoProjection } from "../../data/fixtures.ts";
import {
  FLOW_TOOL_KIND_LABELS,
  buildErrorsPanel,
  buildStepRows,
  buildToolWaterfall,
  flowToolKind,
  resolveFlowScope,
  resolveWaterfallWindow,
} from "./model.ts";

const T2 = Date.parse("2026-06-20T00:01:20.000Z");
const T5 = Date.parse("2026-06-20T00:03:10.000Z");
const T6 = Date.parse("2026-06-20T00:04:05.000Z");
const T7 = Date.parse("2026-06-20T00:05:30.000Z");

function syntheticItem(overrides: Record<string, unknown>): OrchestrationV2TurnItem {
  return {
    id: "item-sintetico",
    threadId: DEMO_IDS.thread,
    runId: "run-sintetico",
    nodeId: DEMO_IDS.node,
    providerThreadId: DEMO_IDS.providerThread,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 99,
    status: "completed",
    title: null,
    startedAt: 1_000,
    completedAt: null,
    updatedAt: 1_000,
    ...overrides,
  } as unknown as OrchestrationV2TurnItem;
}

describe("mapeo de tipos de herramienta", () => {
  it("clasifica los tipos del contrato y los desconocidos sin romper", () => {
    expect(flowToolKind("command_execution")).toBe("shell");
    expect(flowToolKind("file_change")).toBe("file_change");
    expect(flowToolKind("file_search")).toBe("file_search");
    expect(flowToolKind("web_search")).toBe("web_search");
    expect(flowToolKind("mcp_tool_call")).toBe("mcp");
    expect(flowToolKind("dynamic_tool")).toBe("dynamic");
    expect(flowToolKind("dynamic_tool_call")).toBe("dynamic");
    expect(flowToolKind("collab_agent_tool_call")).toBe("agent");
    expect(flowToolKind("image_view")).toBe("image");
    expect(flowToolKind("custom_execution")).toBe("shell");
    expect(flowToolKind("custom_tool_call")).toBe("dynamic");
    expect(flowToolKind("cosa_rara")).toBe("other");
    expect(FLOW_TOOL_KIND_LABELS.mcp).toBe("MCP");
  });
});

describe("resolveFlowScope y ventana del waterfall", () => {
  it("elige el run activo para «activo» y no filtra para «todos»", () => {
    const active = resolveFlowScope(demoProjection, "active", T7);
    expect(active).toMatchObject({
      scope: "active",
      runId: DEMO_IDS.runActive,
      runOrdinal: 2,
      runStatus: "running",
      availableRunId: DEMO_IDS.runActive,
      availableRunOrdinal: 2,
      runWindow: { startMs: T5, endMs: T7 },
    });
    const all = resolveFlowScope(demoProjection, "all", T7);
    expect(all).toMatchObject({
      scope: "all",
      runId: null,
      runWindow: null,
      availableRunId: DEMO_IDS.runActive,
      availableRunOrdinal: 2,
    });
  });

  it("combina el span de tools con la ventana del run y tolera instantes vacíos", () => {
    const window = resolveWaterfallWindow(
      { timelineStartMs: 2_000, timelineEndMs: 4_000 },
      { startMs: 1_000, endMs: 5_000 },
      false,
      undefined,
    );
    expect(window).toEqual({ startMs: 1_000, endMs: 5_000, spanMs: 4_000 });

    expect(
      resolveWaterfallWindow({ timelineStartMs: 2_000, timelineEndMs: null }, null, true, 3_000),
    ).toEqual({ startMs: 2_000, endMs: 3_000, spanMs: 1_000 });

    expect(
      resolveWaterfallWindow(
        { timelineStartMs: null, timelineEndMs: null },
        null,
        false,
        undefined,
      ),
    ).toEqual({
      startMs: null,
      endMs: null,
      spanMs: 0,
    });
  });
});

describe("buildToolWaterfall", () => {
  it("ordena por inicio, calcula offsets contra el run y arma p50/p95 y más lentas", () => {
    const scope = resolveFlowScope(demoProjection, "active", T7);
    const waterfall = buildToolWaterfall(demoProjection, {
      runId: scope.runId,
      runWindow: scope.runWindow,
      now: T7,
    });

    expect(waterfall.rows.map((row) => row.id)).toEqual([
      DEMO_IDS.itemToolCommand,
      DEMO_IDS.itemToolFileChange,
      DEMO_IDS.itemToolDynamic,
    ]);
    expect(waterfall.rows.map((row) => row.name)).toEqual([
      "vp test run src/data/selectors.test.ts",
      "src/data/selectors.ts",
      "read_file",
    ]);
    expect(waterfall.rows.map((row) => row.kind)).toEqual(["shell", "file_change", "dynamic"]);
    expect(waterfall.rows.map((row) => row.status)).toEqual(["ok", "running", "ok"]);
    expect(waterfall.rows.map((row) => row.offsetMs)).toEqual([0, T6 - T5, T6 - T5]);
    expect(waterfall.rows[1]).toMatchObject({
      detail: "src/data/selectors.ts (+180 -6)",
      durationMs: T7 - T6,
      exitCode: null,
    });
    expect(waterfall.rows[0]).toMatchObject({ exitCode: 0, durationMs: T6 - T5 });
    expect(waterfall.window).toEqual({ startMs: T5, endMs: T7, spanMs: T7 - T5 });
    expect(waterfall.totalCount).toBe(3);
    expect(waterfall.statusCounts).toEqual({ ok: 2, error: 0, retry: 0, running: 1 });
    expect(waterfall.p50DurationMs).toBe(27_500);
    expect(waterfall.p95DurationMs).toBe(52_250);
    expect(waterfall.slowest.map((row) => row.id)).toEqual([
      DEMO_IDS.itemToolFileChange,
      DEMO_IDS.itemToolCommand,
      DEMO_IDS.itemToolDynamic,
    ]);
  });

  it("filtra por run y conserva la ventana del run aunque no haya tools", () => {
    const waterfall = buildToolWaterfall(demoProjection, {
      runId: DEMO_IDS.runCompleted,
      runWindow: { startMs: Date.parse("2026-06-20T00:00:05.000Z"), endMs: T2 },
      now: T7,
    });
    expect(waterfall.rows).toEqual([]);
    expect(waterfall.totalCount).toBe(0);
    expect(waterfall.window).toEqual({
      startMs: Date.parse("2026-06-20T00:00:05.000Z"),
      endMs: T2,
      spanMs: 75_000,
    });
  });

  it("normaliza dynamic_tool sin toolName, MCP, exitCode fallido y reintentos", () => {
    const items: OrchestrationV2TurnItem[] = [
      syntheticItem({
        id: "dyn-sin-nombre",
        type: "dynamic_tool",
        toolName: null,
        input: { path: "/tmp/a" },
        startedAt: 1_000,
        completedAt: 1_200,
      }),
      syntheticItem({
        id: "mcp",
        type: "mcp_tool_call",
        toolName: "gh_pr",
        startedAt: 1_100,
        completedAt: 1_400,
      }),
      syntheticItem({
        id: "cmd-falla",
        type: "command_execution",
        input: "npm test",
        output: "falló",
        exitCode: 2,
        status: "completed",
        startedAt: 1_300,
        completedAt: 1_600,
      }),
      syntheticItem({
        id: "dyn-retry",
        type: "dynamic_tool",
        toolName: "leer",
        status: "completed",
        isRetry: true,
        startedAt: 1_500,
        completedAt: 1_700,
      }),
    ];
    const projection: OrchestrationV2ThreadProjection = {
      ...demoProjection,
      turnItems: items,
    };
    const waterfall = buildToolWaterfall(projection, { now: 2_000 });
    expect(waterfall.rows.map((row) => [row.id, row.name, row.kind, row.status])).toEqual([
      ["dyn-sin-nombre", "dynamic_tool", "dynamic", "ok"],
      ["mcp", "gh_pr", "mcp", "ok"],
      ["cmd-falla", "npm test", "shell", "error"],
      ["dyn-retry", "leer", "dynamic", "retry"],
    ]);
    expect(waterfall.rows.find((row) => row.id === "dyn-retry")?.retried).toBe(true);
    expect(waterfall.rows.find((row) => row.id === "cmd-falla")?.exitCode).toBe(2);
    expect(waterfall.statusCounts).toEqual({ ok: 2, error: 1, retry: 1, running: 0 });
  });
});

describe("buildStepRows", () => {
  it("usa tokens medidos de providerTurns y TTFT estimado desde el envío", () => {
    const result = buildStepRows(demoProjection, { now: T7 });
    expect(result.turns.map((turn) => turn.id)).toEqual([
      DEMO_IDS.turnCompleted,
      DEMO_IDS.turnActive,
    ]);
    expect(result.tokenQuality).toBe("measured");

    const completed = result.turns[0];
    expect(completed).toMatchObject({
      kind: "provider_turn",
      modelLabel: "gpt-5.4-mini",
      tokenSource: "measured",
      tokenQuality: "measured",
      inputTokens: 30_000,
      outputTokens: 4_500,
      reasoningTokens: 1_200,
      cachedInputTokens: 8_000,
      reasoningBasis: "measured",
      usageStatus: "complete",
      ttftMs: 5_000,
      ttftSource: "estimated",
    });
    expect(completed?.reasoningRatio).toBeCloseTo(1_200 / 4_500, 5);
    expect(completed?.steps.map((step) => [step.label, step.tokensSource])).toEqual([
      ["texto", "estimated"],
    ]);

    const active = result.turns[1];
    expect(active).toMatchObject({
      tokenSource: "measured",
      inputTokens: 61_000,
      outputTokens: 7_400,
      reasoningTokens: 3_100,
      usageStatus: "partial",
      hasSubagents: true,
      ttftMs: 10_000,
      ttftSource: "estimated",
    });
    expect(active?.steps.map((step) => step.kind)).toEqual(["tool", "tool", "tool", "output"]);
    expect(active?.steps.map((step) => step.label)).toEqual([
      "vp test run src/data/selectors.test.ts",
      "src/data/selectors.ts",
      "read_file",
      "texto",
    ]);
    expect(result.ttftSampleCount).toBe(2);
  });

  it("sin providerTurns cae a runs y estima tokens por texto, sin inventar medidos", () => {
    const projection: OrchestrationV2ThreadProjection = {
      ...demoProjection,
      providerTurns: [],
    };
    const result = buildStepRows(projection, { now: T7 });
    expect(result.turns.map((turn) => [turn.id, turn.kind])).toEqual([
      [DEMO_IDS.runCompleted, "run"],
      [DEMO_IDS.runActive, "run"],
    ]);
    expect(result.tokenQuality).toBe("estimated");
    for (const turn of result.turns) {
      expect(turn.tokenSource).toBe("estimated");
      expect(turn.inputTokens).toBeNull();
      expect(turn.outputTokens).not.toBeNull();
      expect(turn.reasoningBasis).toBe("estimated");
    }
    const active = result.turns.find((turn) => turn.id === DEMO_IDS.runActive);
    expect(active?.steps.map((step) => step.kind)).toEqual(["tool", "tool", "tool", "output"]);
    expect(active?.ttftSource).toBe("estimated");
  });
});

describe("buildErrorsPanel", () => {
  it("resume errores, reintentos, siguiente intento y estado del run", () => {
    const result = buildErrorsPanel(demoProjection);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      id: DEMO_IDS.itemError1,
      kind: "item",
      failureLabel: "Error de transporte",
      code: "ECONNRESET",
      retryable: true,
      at: T2,
      runId: DEMO_IDS.runCompleted,
      runOrdinal: 1,
      runStatus: "completed",
      nextRetryAt: T2 + 2_000,
    });
    expect(result.rows[0]?.retry).toEqual({ attempt: 1, maxAttempts: 3, retryDelayMs: 2_000 });
    expect(result).toMatchObject({
      totalErrors: 1,
      totalRetries: 1,
      retryableCount: 1,
      nonRetryableCount: 0,
      unknownRetryableCount: 0,
      maxAttempt: 1,
      lastErrorAt: T2,
      lastRetryAt: T2,
      limitRecovery: null,
    });
  });

  it("incluye limitRecovery del hilo con reset, reanudación y run", () => {
    const resetAt = "2026-06-21T00:00:00.000Z";
    const projection: OrchestrationV2ThreadProjection = {
      ...demoProjection,
      thread: {
        ...demoProjection.thread,
        limitRecovery: {
          runId: demoProjection.runs[1]!.id,
          resetAt,
          autoResume: true,
        },
      },
    };
    const result = buildErrorsPanel(projection);
    expect(result.rows).toHaveLength(2);
    const limit = result.rows.find((row) => row.kind === "limit");
    expect(limit).toMatchObject({
      failureLabel: "Límite de uso",
      failureClass: "usage_limit",
      runId: DEMO_IDS.runActive,
      runOrdinal: 2,
      runStatus: "running",
      resetAt: Date.parse(resetAt),
    });
    expect(result.limitRecovery).toEqual({
      runId: DEMO_IDS.runActive,
      runOrdinal: 2,
      resetAt: Date.parse(resetAt),
      autoResume: true,
      snooze: false,
    });
    expect(result.totalErrors).toBe(2);
    expect(result.totalRetries).toBe(1);
  });
});
