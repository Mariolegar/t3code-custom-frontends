import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ThreadProjection,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";

import { DEMO_IDS, demoProjection, demoShellSnapshot, demoTextDeltas } from "./fixtures.ts";
import {
  PROVIDER_FAILURE_LABELS,
  modelFamily,
  modelKeyOf,
  resolveModelForDelta,
  selectActiveRun,
  selectContextView,
  selectErrors,
  selectSeriesFromDeltas,
  selectSteps,
  selectThreadSummaries,
  selectToolCalls,
} from "./selectors.ts";

import type { ThreadTextDelta } from "./selectors.ts";

const decodeShellSnapshot = Schema.decodeUnknownSync(OrchestrationV2ShellSnapshot);
const decodeThreadProjection = Schema.decodeUnknownSync(OrchestrationV2ThreadProjection);

describe("fixtures demo", () => {
  it("decodifican contra los contratos reales", () => {
    expect(() => decodeShellSnapshot(demoShellSnapshot)).not.toThrow();
    expect(() => decodeThreadProjection(demoProjection)).not.toThrow();
  });
});

describe("selectThreadSummaries", () => {
  it("normaliza hilos activos y archivados con proyecto, rama, estado y modelo", () => {
    const rows = selectThreadSummaries(demoShellSnapshot);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      id: DEMO_IDS.thread,
      title: "Instrumentar medidor de salida",
      projectTitle: "Pulso (demo)",
      branch: "swarm/data-selectors",
      status: "running",
      archived: false,
      activeRunId: DEMO_IDS.runActive,
    });
    expect(rows[0]?.model).toMatchObject({
      providerInstanceId: "codex",
      model: "gpt-5.4",
      family: "gpt",
      source: "thread",
    });
    expect(rows[0]?.lastActivityAt).toBe(Date.parse("2026-06-20T00:05:30.000Z"));

    const claude = rows.find((row) => row.id === DEMO_IDS.claudeThread);
    expect(claude?.model.model).toBe("claude-sonnet-4-5");
    expect(claude?.model.family).toBe("claude");

    const gemini = rows.find((row) => row.id === DEMO_IDS.geminiThread);
    expect(gemini?.lastErrorClass).toBe("usage_limit");
    expect(gemini?.usageLimitResetAt).toBe(Date.parse("2026-06-20T01:00:00.000Z"));

    const archived = rows.find((row) => row.id === DEMO_IDS.archivedThread);
    expect(archived?.archived).toBe(true);
  });
});

describe("resolveModelForDelta", () => {
  it("resuelve un delta de mensaje por mirrorItem→providerTurn→Run/ProviderTurn", () => {
    const delta = demoTextDeltas[1] as ThreadTextDelta;
    const model = resolveModelForDelta(delta, demoProjection);
    expect(model).toMatchObject({
      providerInstanceId: "codex",
      model: "gpt-5.4",
      family: "gpt",
      label: "gpt-5.4",
      source: "provider_turn",
    });
  });

  it("resuelve un delta por turn-item y atribuye el modelo reportado del turno", () => {
    const delta = demoTextDeltas[0] as ThreadTextDelta;
    expect(resolveModelForDelta(delta, demoProjection).model).toBe("gpt-5.4");

    const errorItem = demoProjection.turnItems.find(
      (item) => String(item.id) === DEMO_IDS.itemError1,
    ) as OrchestrationV2TurnItem;
    const oldModel = resolveModelForDelta(errorItem, demoProjection);
    expect(oldModel).toMatchObject({
      model: "gpt-5.4-mini",
      family: "gpt",
      source: "provider_turn",
    });
  });

  it("cae al modelo del hilo en un delta huérfano y devuelve fallback honesto si el proveedor no coincide", () => {
    const orphan = demoTextDeltas[2] as ThreadTextDelta;
    expect(resolveModelForDelta(orphan, demoProjection)).toMatchObject({
      model: "gpt-5.4",
      source: "thread",
    });
  });

  it("usa fallback sin modelo cuando el evento señala otro proveedor", () => {
    const model = resolveModelForDelta(
      {
        id: "event-foreign" as never,
        threadId: demoProjection.thread.id,
        type: "provider-turn.updated",
        providerInstanceId: "anthropic" as never,
        occurredAt: demoProjection.updatedAt,
        payload: {
          id: "turn-desconocido" as never,
          providerThreadId: "pthread-desconocido" as never,
          nodeId: "node-desconocido" as never,
          runAttemptId: null,
          nativeTurnRef: null,
          ordinal: 1,
          status: "running",
          startedAt: null,
          completedAt: null,
        },
      },
      demoProjection,
    );
    expect(model).toMatchObject({
      providerInstanceId: "anthropic",
      model: null,
      family: null,
      label: "Sin modelo",
      source: "unknown",
    });
    expect(modelKeyOf(model)).toBe("anthropic::unknown");
  });
});

describe("selectActiveRun y selectContextView", () => {
  it("devuelve el run activo con modelo y último turno", () => {
    const run = selectActiveRun(demoProjection);
    expect(run).toMatchObject({
      runId: DEMO_IDS.runActive,
      ordinal: 2,
      status: "running",
      isActive: true,
      providerThreadId: DEMO_IDS.providerThread,
      latestProviderTurnId: DEMO_IDS.turnActive,
      compacting: false,
    });
    expect(run?.model.model).toBe("gpt-5.4");
    expect(selectActiveRun(demoProjection, "otro-hilo")).toBeNull();
  });

  it("resume contextUsage, costo, autocontracción, tokens del turno y compactación", () => {
    const context = selectContextView(demoProjection);
    expect(context.providerThreadId).toBe(DEMO_IDS.providerThread);
    expect(context.usage).toMatchObject({
      usedTokens: 68_400,
      maxTokens: 128_000,
      cost: { amount: 1.27, currency: "USD" },
      compactsAutomatically: true,
      autoCompactThreshold: 96_000,
    });
    expect(context.usage?.usedPercent).toBeCloseTo((68_400 / 128_000) * 100, 5);
    expect(context.lastTurn).toMatchObject({
      providerTurnId: DEMO_IDS.turnActive,
      model: "gpt-5.4",
      status: "running",
    });
    expect(context.lastTurn?.tokenUsage).toMatchObject({
      usedTokens: 68_400,
      maxTokens: 128_000,
    });
    expect(context.lastTurn?.turnTokenUsage).toMatchObject({
      usageStatus: "partial",
      inputTokens: 61_000,
      outputTokens: 7_400,
      hasSubagents: true,
      models: ["gpt-5.4"],
    });
    expect(context.lastCompaction).toMatchObject({
      id: DEMO_IDS.itemCompaction,
      beforeTokenCount: 112_000,
      afterTokenCount: 48_000,
      tokensSaved: 64_000,
    });
  });
});

describe("selectToolCalls y selectSteps", () => {
  it("normaliza herramientas con tipo, estado, timestamps y duración", () => {
    const tools = selectToolCalls(demoProjection);
    expect(tools.map((tool) => tool.kind)).toEqual(["shell", "file_change", "dynamic"]);
    expect(tools[0]).toMatchObject({
      name: "vp test run src/data/selectors.test.ts",
      status: "completed",
      exitCode: 0,
      durationMs: 55_000,
      failed: false,
    });
    expect(tools[0]?.model.model).toBe("gpt-5.4");
    expect(tools[1]).toMatchObject({
      name: "src/data/selectors.ts",
      status: "running",
      durationMs: null,
    });
    expect(tools[2]).toMatchObject({
      name: "read_file",
      kind: "dynamic",
      status: "completed",
    });
    expect(selectToolCalls(demoProjection, DEMO_IDS.runCompleted)).toEqual([]);
  });

  it("lista provider turns con tokens y modelo por turno", () => {
    const steps = selectSteps(demoProjection);
    expect(steps.map((step) => step.providerTurnId)).toEqual([
      DEMO_IDS.turnCompleted,
      DEMO_IDS.turnActive,
    ]);
    expect(steps[0]).toMatchObject({
      runId: DEMO_IDS.runCompleted,
      runOrdinal: 1,
      status: "completed",
      durationMs: 75_000,
    });
    expect(steps[0]?.model.model).toBe("gpt-5.4-mini");
    expect(steps[0]?.turnTokenUsage).toMatchObject({
      usageStatus: "complete",
      inputTokens: 30_000,
      outputTokens: 4_500,
    });
    expect(steps[0]?.tokenUsage?.usedTokens).toBe(34_500);
    expect(steps[1]?.model.model).toBe("gpt-5.4");
    expect(steps[1]?.tokenUsage?.usedPercent).toBeCloseTo((68_400 / 128_000) * 100, 5);
  });
});

describe("selectErrors", () => {
  it("mapea failure.class a etiquetas e incluye reintentos y límites", () => {
    const errors = selectErrors(demoProjection);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      id: DEMO_IDS.itemError1,
      kind: "item",
      failureClass: "transport_error",
      failureLabel: "Error de transporte",
      retryable: true,
      retry: { attempt: 1, maxAttempts: 3, retryDelayMs: 2_000 },
      resetAt: null,
    });

    const withLimit: OrchestrationV2ThreadProjection = {
      ...demoProjection,
      thread: {
        ...demoProjection.thread,
        limitRecovery: {
          runId: demoProjection.runs[1]!.id,
          resetAt: "2026-06-21T00:00:00.000Z",
          autoResume: true,
        },
      },
    };
    const limited = selectErrors(withLimit);
    const limit = limited.find((error) => error.kind === "limit");
    expect(limit).toMatchObject({
      failureClass: "usage_limit",
      failureLabel: "Límite de uso",
      runId: DEMO_IDS.runActive,
      resetAt: Date.parse("2026-06-21T00:00:00.000Z"),
    });
    expect(PROVIDER_FAILURE_LABELS.permission_error).toBe("Permiso denegado");
    expect(Object.keys(PROVIDER_FAILURE_LABELS)).toHaveLength(6);
  });
});

describe("selectSeriesFromDeltas", () => {
  it("extrae puntos { modelKey, text, at } del stream", () => {
    const points = selectSeriesFromDeltas(demoTextDeltas, demoProjection);
    expect(points).toHaveLength(3);
    expect(points.map((point) => point.text)).toEqual(["Estoy ", "Estoy ", "(sin vínculo) "]);
    expect(points.map((point) => point.at)).toEqual([
      Date.parse("2026-06-20T00:05:30.000Z"),
      Date.parse("2026-06-20T00:05:30.000Z"),
      Date.parse("2026-06-20T00:05:30.000Z"),
    ]);
    expect(points[0]?.modelKey).toBe("codex::gpt-5.4");
    expect(points[2]?.modelKey).toBe("codex::gpt-5.4");
  });

  it("respeta un resolvedor de modelo personalizado y deriva familias", () => {
    const points = selectSeriesFromDeltas(demoTextDeltas, demoProjection, () => ({
      providerInstanceId: "custom",
      model: "claude-opus-4-1",
      family: modelFamily("claude-opus-4-1"),
      label: "claude-opus-4-1",
      source: "provider_turn",
    }));
    expect(points.every((point) => point.modelKey === "custom::claude-opus-4-1")).toBe(true);
    expect(points[0]?.model.family).toBe("claude");
  });
});
