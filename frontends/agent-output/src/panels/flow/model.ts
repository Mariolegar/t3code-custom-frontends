import {
  computeErrorSummary,
  computeStepBreakdown,
  computeToolStats,
  toEpochMs,
  type BreakdownStep,
  type BreakdownTurn,
  type ErrorItemInput,
  type ErrorSummary,
  type TokenQuality,
  type ToolCallStat,
  type ToolCallStatus,
  type ToolGroupStats,
  type ToolItemInput,
  type ToolStats,
} from "@t3tools/agent-metrics";
import type {
  OrchestrationV2RunStatus,
  OrchestrationV2ThreadProjection,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts";

import { selectActiveRun, selectErrors, selectSteps } from "../../data/selectors.ts";
import type { ErrorView, ModelRef, RetryView, StepView } from "../../data/types.ts";

/** Mapeo de tipos del contrato a categorías del waterfall (ver `flowToolKind`). */
export type FlowToolKind =
  | "shell"
  | "file_change"
  | "file_search"
  | "web_search"
  | "mcp"
  | "dynamic"
  | "agent"
  | "image"
  | "other";

export const FLOW_TOOL_KIND_LABELS: Readonly<Record<FlowToolKind, string>> = {
  shell: "comando",
  file_change: "cambio de archivo",
  file_search: "búsqueda de archivos",
  web_search: "búsqueda web",
  mcp: "MCP",
  dynamic: "herramienta dinámica",
  agent: "subagente",
  image: "imagen",
  other: "otra herramienta",
};

export function flowToolKind(type: string): FlowToolKind {
  const normalized = type.trim().toLowerCase();
  switch (normalized) {
    case "command_execution":
      return "shell";
    case "file_change":
      return "file_change";
    case "file_search":
      return "file_search";
    case "web_search":
      return "web_search";
    case "mcp_tool_call":
      return "mcp";
    case "dynamic_tool":
    case "dynamic_tool_call":
    case "tool_call":
    case "tool":
      return "dynamic";
    case "collab_agent_tool_call":
      return "agent";
    case "image_view":
      return "image";
    default:
      if (normalized.endsWith("_execution")) return "shell";
      if (normalized.endsWith("_tool_call")) return "dynamic";
      return "other";
  }
}

export const FLOW_TOOL_STATUS_LABELS: Readonly<Record<ToolCallStatus, string>> = {
  ok: "ok",
  error: "error",
  retry: "reintento",
  running: "en curso",
};

function stringField(
  record: Record<string, unknown> | null | undefined,
  key: string,
): string | null {
  const value = record?.[key];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function numberField(
  record: Record<string, unknown> | null | undefined,
  key: string,
): number | null {
  const value = record?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function truncate(value: string, maxChars: number): string {
  const normalized = value.replace(/\s+/gu, " ").trim();
  return normalized.length <= maxChars ? normalized : `${normalized.slice(0, maxChars - 1)}…`;
}

function stringifyValue(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return null;
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === "string" ? serialized : null;
  } catch {
    return String(value);
  }
}

export interface FlowToolDescription {
  readonly name: string;
  readonly detail: string | null;
  readonly exitCode: number | null;
  readonly failed: boolean;
}

/** Describe una herramienta usando primero campos específicos del contrato y luego el nombre normalizado. */
export function describeFlowToolItem(
  item: OrchestrationV2TurnItem | undefined,
  stat: Pick<ToolCallStat, "tool" | "type" | "rawStatus">,
): FlowToolDescription {
  const record = item === undefined ? null : (item as unknown as Record<string, unknown>);
  const title = item?.title ?? null;

  switch (stat.type) {
    case "command_execution": {
      const input = stringField(record, "input") ?? "";
      const firstLine = input.split("\n")[0] ?? input;
      const output = stringField(record, "output");
      const exitCode = numberField(record, "exitCode");
      const failed =
        stat.rawStatus === "failed" ||
        record?.outputIndicatesFailure === true ||
        (exitCode !== null && exitCode !== 0);
      return {
        name: title ?? (firstLine.trim().length > 0 ? truncate(firstLine, 80) : stat.tool),
        detail:
          output !== null
            ? truncate(output, 160)
            : input.trim().length > 0
              ? truncate(input, 160)
              : null,
        exitCode,
        failed,
      };
    }
    case "file_change": {
      const fileName = stringField(record, "fileName");
      const additions = numberField(record, "additions");
      const deletions = numberField(record, "deletions");
      const stats = [
        additions === null ? null : `+${additions}`,
        deletions === null ? null : `-${deletions}`,
      ]
        .filter((part) => part !== null)
        .join(" ");
      const detail =
        fileName === null ? null : stats.length > 0 ? `${fileName} (${stats})` : fileName;
      return {
        name: title ?? fileName ?? stat.tool,
        detail,
        exitCode: null,
        failed: stat.rawStatus === "failed",
      };
    }
    case "file_search": {
      const pattern = stringField(record, "pattern");
      return {
        name: title ?? pattern ?? stat.tool,
        detail: pattern,
        exitCode: null,
        failed: stat.rawStatus === "failed",
      };
    }
    case "web_search": {
      const patterns = Array.isArray(record?.patterns)
        ? record.patterns.filter((value): value is string => typeof value === "string")
        : [];
      return {
        name: title ?? "web_search",
        detail: patterns.length > 0 ? truncate(patterns.join(", "), 160) : null,
        exitCode: null,
        failed: stat.rawStatus === "failed",
      };
    }
    case "dynamic_tool":
    case "dynamic_tool_call":
    case "mcp_tool_call":
    case "tool_call":
    case "tool": {
      const toolName = stringField(record, "toolName") ?? stringField(record, "name") ?? stat.tool;
      const output = stringifyValue(record?.output);
      const input = stringifyValue(record?.input);
      return {
        name: title ?? toolName,
        detail:
          output !== null ? truncate(output, 160) : input !== null ? truncate(input, 160) : null,
        exitCode: null,
        failed: stat.rawStatus === "failed",
      };
    }
    default: {
      const output = stringifyValue(record?.output);
      const input = stringifyValue(record?.input);
      return {
        name: title ?? stat.tool,
        detail:
          output !== null ? truncate(output, 160) : input !== null ? truncate(input, 160) : null,
        exitCode: numberField(record, "exitCode"),
        failed: stat.rawStatus === "failed",
      };
    }
  }
}

function toToolInput(item: OrchestrationV2TurnItem): ToolItemInput {
  const record = item as unknown as Record<string, unknown>;
  return {
    id: String(item.id),
    type: item.type,
    toolName: stringField(record, "toolName"),
    title: item.title,
    status: item.status,
    startedAt: item.startedAt,
    completedAt: item.completedAt,
    updatedAt: item.updatedAt,
    input: record.input,
    output: record.output,
    isRetry: record.isRetry === true,
    retry: record.retry,
    attempts: numberField(record, "attempts") ?? undefined,
  };
}

export interface FlowWaterfallWindow {
  readonly startMs: number | null;
  readonly endMs: number | null;
  readonly spanMs: number;
}

export interface FlowToolRow {
  readonly id: string;
  readonly tool: string;
  readonly name: string;
  readonly type: string;
  readonly kind: FlowToolKind;
  readonly kindLabel: string;
  readonly status: ToolCallStatus;
  readonly rawStatus: string | null;
  readonly retried: boolean;
  readonly detail: string | null;
  readonly exitCode: number | null;
  readonly agent: string | null;
  readonly startedAtMs: number | null;
  readonly completedAtMs: number | null;
  readonly durationMs: number | null;
  readonly offsetMs: number;
  readonly spanMs: number;
}

export interface FlowRunWindow {
  readonly startMs: number | null;
  readonly endMs: number | null;
}

export interface FlowToolWaterfallOptions {
  readonly runId?: string | null | undefined;
  readonly runWindow?: FlowRunWindow | null | undefined;
  readonly now?: number | undefined;
}

export interface FlowToolWaterfall {
  readonly rows: readonly FlowToolRow[];
  readonly stats: ToolStats;
  readonly window: FlowWaterfallWindow;
  readonly slowest: readonly FlowToolRow[];
  readonly statusCounts: Readonly<Record<ToolCallStatus, number>>;
  readonly totalCount: number;
  readonly p50DurationMs: number | null;
  readonly p95DurationMs: number | null;
  readonly overlapsCount: number;
  readonly byTool: readonly ToolGroupStats[];
}

/** Resuelve la ventana temporal del waterfall combinando el span de tools y el del run. */
export function resolveWaterfallWindow(
  stats: Pick<ToolStats, "timelineStartMs" | "timelineEndMs">,
  runWindow: FlowRunWindow | null | undefined,
  hasRunning: boolean,
  now: number | undefined,
): FlowWaterfallWindow {
  const starts: number[] = [];
  if (stats.timelineStartMs !== null) starts.push(stats.timelineStartMs);
  if (runWindow?.startMs !== undefined && runWindow.startMs !== null)
    starts.push(runWindow.startMs);
  const ends: number[] = [];
  if (stats.timelineEndMs !== null) ends.push(stats.timelineEndMs);
  if (runWindow?.endMs !== undefined && runWindow.endMs !== null) ends.push(runWindow.endMs);
  if (hasRunning && now !== undefined) ends.push(now);
  const startMs = starts.length > 0 ? Math.min(...starts) : null;
  const endMs = ends.length > 0 ? Math.max(...ends) : null;
  if (startMs === null || endMs === null) return { startMs, endMs, spanMs: 0 };
  if (endMs <= startMs) return { startMs, endMs, spanMs: 1 };
  return { startMs, endMs, spanMs: endMs - startMs };
}

/** Construye filas del waterfall con offset relativo a la ventana del run/turno y stats de tools. */
export function buildToolWaterfall(
  projection: OrchestrationV2ThreadProjection,
  options: FlowToolWaterfallOptions = {},
): FlowToolWaterfall {
  const runId = options.runId ?? null;
  const filteredItems = projection.turnItems.filter(
    (item) => runId === null || (item.runId !== null && String(item.runId) === runId),
  );

  const inputs = filteredItems.map(toToolInput);
  const stats = computeToolStats(inputs, options.now !== undefined ? { now: options.now } : {});

  const rawById = new Map<string, OrchestrationV2TurnItem>();
  for (const item of filteredItems) rawById.set(String(item.id), item);

  const hasRunning = stats.tools.some((tool) => tool.status === "running");
  const window = resolveWaterfallWindow(stats, options.runWindow, hasRunning, options.now);

  const rows: FlowToolRow[] = stats.tools.map((stat) => {
    const baseId = stat.id.includes("#") ? (stat.id.split("#")[0] ?? stat.id) : stat.id;
    const item = rawById.get(stat.id) ?? rawById.get(baseId);
    const description = describeFlowToolItem(item, stat);
    const status: ToolCallStatus =
      stat.status === "retry"
        ? "retry"
        : stat.status === "ok" && description.failed
          ? "error"
          : stat.status;
    const startedAtMs = stat.startedAtMs;
    const offsetMs =
      startedAtMs !== null && window.startMs !== null
        ? Math.max(0, startedAtMs - window.startMs)
        : 0;
    return {
      id: stat.id,
      tool: stat.tool,
      name: description.name,
      type: stat.type,
      kind: flowToolKind(stat.type),
      kindLabel: FLOW_TOOL_KIND_LABELS[flowToolKind(stat.type)],
      status,
      rawStatus: stat.rawStatus,
      retried: stat.retried,
      detail: description.detail,
      exitCode: description.exitCode,
      agent: stat.agent,
      startedAtMs,
      completedAtMs: stat.completedAtMs,
      durationMs: stat.durationMs,
      offsetMs,
      spanMs: window.spanMs,
    };
  });

  const statusCounts: Record<ToolCallStatus, number> = { ok: 0, error: 0, retry: 0, running: 0 };
  for (const row of rows) statusCounts[row.status] += 1;

  const slowest = [...rows]
    .filter((row) => row.durationMs !== null)
    .sort(
      (left, right) =>
        (right.durationMs ?? 0) - (left.durationMs ?? 0) ||
        (left.startedAtMs ?? 0) - (right.startedAtMs ?? 0),
    )
    .slice(0, 5);

  return {
    rows,
    stats,
    window,
    slowest,
    statusCounts,
    totalCount: rows.length,
    p50DurationMs: stats.p50DurationMs,
    p95DurationMs: stats.p95DurationMs,
    overlapsCount: stats.overlaps.length,
    byTool: stats.byTool,
  };
}

const ACTIVE_RUN_STATUSES: ReadonlySet<OrchestrationV2RunStatus> = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
]);

export type FlowRunScope = "active" | "all";

export interface FlowScopeInfo {
  readonly scope: FlowRunScope;
  readonly runId: string | null;
  readonly runOrdinal: number | null;
  readonly runStatus: OrchestrationV2RunStatus | null;
  readonly availableRunId: string | null;
  readonly availableRunOrdinal: number | null;
  readonly runWindow: FlowRunWindow | null;
}

/** «Activo» usa el run activo o, si no hay, el último run por ordinal; «todos» no filtra. */
export function resolveFlowScope(
  projection: OrchestrationV2ThreadProjection,
  scope: FlowRunScope,
  now: number | undefined,
): FlowScopeInfo {
  const active = selectActiveRun(projection);
  let latest: OrchestrationV2ThreadProjection["runs"][number] | undefined;
  for (const run of projection.runs) {
    if (latest === undefined || run.ordinal > latest.ordinal) latest = run;
  }
  const targetId = active?.runId ?? (latest === undefined ? null : String(latest.id));
  const targetRun =
    targetId === null ? undefined : projection.runs.find((run) => String(run.id) === targetId);
  const availableRunOrdinal = active?.ordinal ?? targetRun?.ordinal ?? null;

  if (scope === "all" || targetId === null || targetRun === undefined) {
    return {
      scope: "all",
      runId: null,
      runOrdinal: null,
      runStatus: null,
      availableRunId: targetId,
      availableRunOrdinal,
      runWindow: null,
    };
  }

  const startMs = toEpochMs(targetRun.startedAt ?? targetRun.requestedAt);
  const isActive = ACTIVE_RUN_STATUSES.has(targetRun.status);
  const endMs = toEpochMs(targetRun.completedAt) ?? (isActive ? (now ?? null) : null);
  return {
    scope: "active",
    runId: targetId,
    runOrdinal: targetRun.ordinal,
    runStatus: targetRun.status,
    availableRunId: targetId,
    availableRunOrdinal: targetRun.ordinal,
    runWindow: { startMs, endMs },
  };
}

function toStepInput(item: OrchestrationV2TurnItem) {
  const record = item as unknown as Record<string, unknown>;
  const turnId =
    item.providerTurnId !== null
      ? String(item.providerTurnId)
      : item.runId !== null
        ? String(item.runId)
        : undefined;
  return {
    id: String(item.id),
    type: item.type,
    status: item.status,
    startedAt: item.startedAt,
    completedAt: item.completedAt,
    updatedAt: item.updatedAt,
    text: stringField(record, "text") ?? undefined,
    reasoning: stringField(record, "reasoning") ?? undefined,
    markdown: stringField(record, "markdown") ?? undefined,
    input: record.input,
    output: record.output,
    toolName:
      stringField(record, "toolName") ??
      stringField(record, "name") ??
      stringField(record, "tool") ??
      undefined,
    turnId,
    runId: item.runId === null ? null : String(item.runId),
    title: item.title,
    isRetry: record.isRetry === true,
    retry: record.retry,
    attempts: numberField(record, "attempts") ?? undefined,
  };
}

export type FlowStepKind = "reasoning" | "output" | "tool";

export interface FlowStepRow {
  readonly id: string;
  readonly kind: FlowStepKind;
  readonly type: string;
  readonly label: string;
  readonly status: string | null;
  readonly durationMs: number | null;
  readonly tokens: number;
  readonly tokensSource: "reported" | "estimated";
  readonly retry: boolean;
  readonly toolName: string | null;
}

export type FlowTokenSource = "measured" | "estimated" | "none";

export interface FlowStepTurn {
  readonly id: string;
  readonly kind: "provider_turn" | "run";
  readonly runId: string | null;
  readonly runOrdinal: number | null;
  readonly attemptOrdinal: number | null;
  readonly ordinal: number;
  readonly status: string;
  readonly model: ModelRef;
  readonly modelLabel: string | null;
  readonly startedAt: number | null;
  readonly endedAt: number | null;
  readonly durationMs: number | null;
  readonly ttftMs: number | null;
  readonly ttftSource: "measured" | "reported" | "estimated" | null;
  readonly tokenSource: FlowTokenSource;
  readonly tokenQuality: TokenQuality;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly reasoningRatio: number | null;
  readonly reasoningBasis: "measured" | "estimated" | null;
  readonly usageStatus: string | null;
  readonly hasSubagents: boolean;
  readonly steps: readonly FlowStepRow[];
}

export interface FlowStepsResult {
  readonly turns: readonly FlowStepTurn[];
  readonly tokenQuality: TokenQuality;
  readonly ttftP50Ms: number | null;
  readonly ttftP95Ms: number | null;
  readonly ttftSampleCount: number;
}

function stepLabel(step: BreakdownStep, rawItem: OrchestrationV2TurnItem | undefined): string {
  if (step.kind === "reasoning") return "thinking";
  if (step.kind === "output") return step.type === "proposed_plan" ? "plan" : "texto";
  if (step.toolName !== null && step.toolName.length > 0) return step.toolName;
  if (rawItem !== undefined) {
    return describeFlowToolItem(rawItem, {
      tool: step.type || "tool",
      type: step.type,
      rawStatus: step.status,
    }).name;
  }
  return step.type || "tool";
}

interface MeasuredUsage {
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly usageStatus: string | null;
  readonly hasSubagents: boolean;
}

function measuredUsageOf(step: StepView): MeasuredUsage | null {
  const turn = step.turnTokenUsage;
  if (turn !== null && turn.usageStatus !== "unavailable") {
    if (turn.inputTokens !== null || turn.outputTokens !== null || turn.reasoningTokens !== null) {
      return {
        inputTokens: turn.inputTokens,
        outputTokens: turn.outputTokens,
        reasoningTokens: turn.reasoningTokens,
        cachedInputTokens: turn.cachedInputTokens,
        usageStatus: turn.usageStatus,
        hasSubagents: turn.hasSubagents,
      };
    }
  }
  const usage = step.tokenUsage;
  if (
    usage !== null &&
    (usage.inputTokens !== null ||
      usage.outputTokens !== null ||
      usage.reasoningOutputTokens !== null)
  ) {
    return {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      reasoningTokens: usage.reasoningOutputTokens,
      cachedInputTokens: usage.cachedInputTokens,
      usageStatus: null,
      hasSubagents: false,
    };
  }
  return null;
}

function aggregateBreakdownTurns(turns: readonly BreakdownTurn[]): BreakdownTurn {
  let reasoningTokens = 0;
  let outputTokens = 0;
  let toolTokens = 0;
  let toolCallCount = 0;
  let durationMs: number | null = null;
  let startedAtMs: number | null = null;
  let endedAtMs: number | null = null;
  const qualities = new Set<TokenQuality>();
  let ttftMs: number | null = null;
  let ttftSource: BreakdownTurn["ttftSource"] = null;

  const ordered = [...turns].sort((left, right) => {
    const leftAt = left.startedAtMs ?? Number.POSITIVE_INFINITY;
    const rightAt = right.startedAtMs ?? Number.POSITIVE_INFINITY;
    return leftAt - rightAt;
  });
  for (const turn of ordered) {
    reasoningTokens += turn.reasoningTokens;
    outputTokens += turn.outputTokens;
    toolTokens += turn.toolTokens;
    toolCallCount += turn.toolCallCount;
    qualities.add(turn.tokenQuality);
    if (turn.startedAtMs !== null) {
      startedAtMs =
        startedAtMs === null ? turn.startedAtMs : Math.min(startedAtMs, turn.startedAtMs);
    }
    if (turn.endedAtMs !== null) {
      endedAtMs = endedAtMs === null ? turn.endedAtMs : Math.max(endedAtMs, turn.endedAtMs);
    }
    if (ttftMs === null && turn.ttftMs !== null) {
      ttftMs = turn.ttftMs;
      ttftSource = turn.ttftSource;
    }
  }
  if (startedAtMs !== null && endedAtMs !== null && endedAtMs >= startedAtMs) {
    durationMs = endedAtMs - startedAtMs;
  }
  const qualityValues = [...qualities];
  const tokenQuality: TokenQuality =
    qualityValues.length === 1
      ? (qualityValues[0] ?? "estimated")
      : qualityValues.length === 0
        ? "estimated"
        : "mixed";
  return {
    turnId: ordered.map((turn) => turn.turnId).join("+"),
    startedAtMs,
    endedAtMs,
    durationMs,
    ttftMs,
    ttftSource,
    tokens: reasoningTokens + outputTokens + toolTokens,
    reasoningTokens,
    outputTokens,
    toolTokens,
    reasoningRatio:
      reasoningTokens + outputTokens > 0
        ? reasoningTokens / (reasoningTokens + outputTokens)
        : null,
    tokenQuality,
    toolCallCount,
  };
}

/** Deriva turnos/steps combinando `selectSteps` (tokens medidos) con `computeStepBreakdown` (pasos y TTFT). */
export function buildStepRows(
  projection: OrchestrationV2ThreadProjection,
  options: { readonly now?: number | undefined } = {},
): FlowStepsResult {
  const steps = selectSteps(projection);
  const breakdown = computeStepBreakdown(
    projection.turnItems.map(toStepInput),
    options.now !== undefined ? { now: options.now } : {},
  );
  const breakdownTurns = new Map(breakdown.turns.map((turn) => [turn.turnId, turn]));
  const breakdownStepsByTurn = new Map<string, BreakdownStep[]>();
  for (const step of breakdown.steps) {
    const list = breakdownStepsByTurn.get(step.turnId) ?? [];
    list.push(step);
    breakdownStepsByTurn.set(step.turnId, list);
  }
  const rawItemsById = new Map<string, OrchestrationV2TurnItem>();
  const runIdByTurnKey = new Map<string, string>();
  for (const item of projection.turnItems) {
    const itemId = String(item.id);
    rawItemsById.set(itemId, item);
    const turnKey =
      item.providerTurnId !== null
        ? String(item.providerTurnId)
        : item.runId !== null
          ? String(item.runId)
          : null;
    if (turnKey !== null && item.runId !== null) {
      runIdByTurnKey.set(turnKey, String(item.runId));
    }
  }

  const turns: FlowStepTurn[] = steps.map((step) => {
    const key = step.providerTurnId ?? step.runId ?? step.id;
    let bTurn = breakdownTurns.get(key);
    let bSteps = breakdownStepsByTurn.get(key) ?? [];
    if (step.kind === "run" && step.runId !== null) {
      const runTurnIds = breakdown.turns
        .filter(
          (turn) => turn.turnId === step.runId || runIdByTurnKey.get(turn.turnId) === step.runId,
        )
        .map((turn) => turn.turnId);
      const runTurns: BreakdownTurn[] = [];
      bSteps = [];
      for (const turnId of runTurnIds) {
        const turn = breakdownTurns.get(turnId);
        if (turn !== undefined) runTurns.push(turn);
        bSteps.push(...(breakdownStepsByTurn.get(turnId) ?? []));
      }
      if (runTurns.length > 0) {
        const aggregate = aggregateBreakdownTurns(runTurns);
        const base = breakdownTurns.get(key);
        bTurn = base ?? aggregate;
      }
    }
    const measured = measuredUsageOf(step);

    let tokenSource: FlowTokenSource;
    let inputTokens: number | null;
    let outputTokens: number | null;
    let reasoningTokens: number | null;
    let cachedInputTokens: number | null;
    let reasoningRatio: number | null;
    let reasoningBasis: "measured" | "estimated" | null;
    let usageStatus: string | null = null;
    let hasSubagents = false;

    if (measured !== null) {
      tokenSource = "measured";
      inputTokens = measured.inputTokens;
      outputTokens = measured.outputTokens;
      reasoningTokens = measured.reasoningTokens;
      cachedInputTokens = measured.cachedInputTokens;
      reasoningRatio =
        measured.outputTokens !== null &&
        measured.outputTokens > 0 &&
        measured.reasoningTokens !== null
          ? Math.min(1, Math.max(0, measured.reasoningTokens / measured.outputTokens))
          : null;
      reasoningBasis = reasoningRatio !== null ? "measured" : null;
      usageStatus = measured.usageStatus;
      hasSubagents = measured.hasSubagents;
    } else if (bTurn !== undefined && bTurn.tokens > 0) {
      tokenSource = "estimated";
      inputTokens = null;
      outputTokens = bTurn.outputTokens;
      reasoningTokens = bTurn.reasoningTokens;
      cachedInputTokens = null;
      reasoningRatio = bTurn.reasoningRatio;
      reasoningBasis = bTurn.reasoningRatio !== null ? "estimated" : null;
    } else {
      tokenSource = "none";
      inputTokens = null;
      outputTokens = null;
      reasoningTokens = null;
      cachedInputTokens = null;
      reasoningRatio = null;
      reasoningBasis = null;
    }

    const tokenQuality: TokenQuality =
      tokenSource === "measured"
        ? "measured"
        : tokenSource === "estimated"
          ? (bTurn?.tokenQuality ?? "estimated")
          : "estimated";

    const modelLabel =
      step.model.model ??
      (step.turnTokenUsage !== null && step.turnTokenUsage.models.length > 0
        ? (step.turnTokenUsage.models[0] ?? null)
        : null);

    return {
      id: step.id,
      kind: step.kind,
      runId: step.runId,
      runOrdinal: step.runOrdinal,
      attemptOrdinal: step.attemptOrdinal,
      ordinal: step.ordinal,
      status: step.status,
      model: step.model,
      modelLabel,
      startedAt: step.startedAt,
      endedAt: step.completedAt ?? bTurn?.endedAtMs ?? null,
      durationMs: step.durationMs ?? bTurn?.durationMs ?? null,
      ttftMs: bTurn?.ttftMs ?? null,
      ttftSource: bTurn?.ttftSource ?? null,
      tokenSource,
      tokenQuality,
      inputTokens,
      outputTokens,
      reasoningTokens,
      cachedInputTokens,
      reasoningRatio,
      reasoningBasis,
      usageStatus,
      hasSubagents,
      steps: bSteps.map((bStep) => ({
        id: bStep.id,
        kind: bStep.kind,
        type: bStep.type,
        label: stepLabel(bStep, rawItemsById.get(bStep.id.split("#")[0] ?? bStep.id)),
        status: bStep.status,
        durationMs: bStep.durationMs,
        tokens: bStep.tokens,
        tokensSource: bStep.tokensSource,
        retry: bStep.retry,
        toolName: bStep.toolName,
      })),
    };
  });

  let measuredCount = 0;
  let estimatedCount = 0;
  for (const turn of turns) {
    if (turn.tokenSource === "measured") measuredCount += 1;
    else if (turn.tokenSource === "estimated") estimatedCount += 1;
  }
  const tokenQuality: TokenQuality =
    measuredCount > 0 && estimatedCount === 0
      ? "measured"
      : measuredCount === 0
        ? "estimated"
        : "mixed";

  return {
    turns,
    tokenQuality,
    ttftP50Ms: breakdown.ttft.p50Ms,
    ttftP95Ms: breakdown.ttft.p95Ms,
    ttftSampleCount: breakdown.ttft.sampleCount,
  };
}

export interface FlowErrorRow {
  readonly id: string;
  readonly kind: "item" | "limit";
  readonly failureClass: string | null;
  readonly failureLabel: string;
  readonly message: string;
  readonly code: string | null;
  readonly retryable: boolean | null;
  readonly resetAt: number | null;
  readonly verificationUrl: string | null;
  readonly at: number | null;
  readonly runId: string | null;
  readonly runOrdinal: number | null;
  readonly runStatus: OrchestrationV2RunStatus | null;
  readonly providerTurnId: string | null;
  readonly retry: RetryView | null;
  readonly nextRetryAt: number | null;
}

export interface FlowLimitRecovery {
  readonly runId: string;
  readonly runOrdinal: number | null;
  readonly resetAt: number | null;
  readonly autoResume: boolean;
  readonly snooze: boolean;
}

export interface FlowErrorsResult {
  readonly rows: readonly FlowErrorRow[];
  readonly summary: ErrorSummary;
  readonly limitRecovery: FlowLimitRecovery | null;
  readonly totalErrors: number;
  readonly totalRetries: number;
  readonly retryableCount: number;
  readonly nonRetryableCount: number;
  readonly unknownRetryableCount: number;
  readonly maxAttempt: number | null;
  readonly lastErrorAt: number | null;
  readonly lastRetryAt: number | null;
}

function toErrorInput(error: ErrorView): ErrorItemInput {
  return {
    id: error.id,
    type: "error",
    kind: error.kind === "limit" ? "limit" : "item",
    status: error.status,
    startedAt: error.at,
    failure: {
      class: error.failureClass ?? undefined,
      message: error.message,
      code: error.code,
      retryable: error.retryable,
      resetAt: error.resetAt,
    },
    retry:
      error.retry === null
        ? null
        : {
            attempt: error.retry.attempt,
            maxAttempts: error.retry.maxAttempts,
            retryDelayMs: error.retry.retryDelayMs,
          },
  };
}

/** Normaliza errores y reintentos del hilo con estado del run y `limitRecovery` si existe. */
export function buildErrorsPanel(projection: OrchestrationV2ThreadProjection): FlowErrorsResult {
  const errors = selectErrors(projection);
  const summary = computeErrorSummary(errors.map(toErrorInput));
  const runsById = new Map(projection.runs.map((run) => [String(run.id), run]));

  const rows: FlowErrorRow[] = errors.map((error) => {
    const run = error.runId === null ? undefined : runsById.get(error.runId);
    const nextRetryAt =
      error.at !== null && error.retry?.retryDelayMs != null
        ? error.at + error.retry.retryDelayMs
        : null;
    return {
      id: error.id,
      kind: error.kind,
      failureClass: error.failureClass,
      failureLabel: error.failureLabel,
      message: error.message,
      code: error.code,
      retryable: error.retryable,
      resetAt: error.resetAt,
      verificationUrl: error.verificationUrl,
      at: error.at,
      runId: error.runId,
      runOrdinal: run?.ordinal ?? null,
      runStatus: run?.status ?? null,
      providerTurnId: error.providerTurnId,
      retry: error.retry,
      nextRetryAt,
    };
  });

  const limit = projection.thread.limitRecovery ?? null;
  let limitRecovery: FlowLimitRecovery | null = null;
  if (limit !== null && limit !== undefined) {
    const limitRunId = String(limit.runId);
    const limitRun = runsById.get(limitRunId);
    limitRecovery = {
      runId: limitRunId,
      runOrdinal: limitRun?.ordinal ?? null,
      resetAt: toEpochMs(limit.resetAt),
      autoResume: limit.autoResume,
      snooze: limit.snooze === true,
    };
  }

  return {
    rows,
    summary,
    limitRecovery,
    totalErrors: summary.totalErrors,
    totalRetries: summary.totalRetries,
    retryableCount: summary.retryableErrorCount,
    nonRetryableCount: summary.nonRetryableErrorCount,
    unknownRetryableCount: summary.unknownRetryableErrorCount,
    maxAttempt: summary.maxAttempt,
    lastErrorAt: summary.lastErrorAtMs,
    lastRetryAt: summary.lastRetryAtMs,
  };
}

export const RUN_STATUS_LABELS: Readonly<Record<OrchestrationV2RunStatus, string>> = {
  preparing: "preparando",
  queued: "en cola",
  starting: "iniciando",
  running: "en curso",
  waiting: "esperando",
  completed: "completado",
  interrupted: "interrumpido",
  failed: "falló",
  cancelled: "cancelado",
  rolled_back: "revertido",
};

export const TURN_STATUS_LABELS: Readonly<Record<string, string>> = {
  idle: "inactivo",
  pending: "pendiente",
  running: "en curso",
  waiting: "esperando",
  completed: "completado",
  failed: "falló",
  cancelled: "cancelado",
  interrupted: "interrumpido",
};

export function flowSnapshotNow(
  projection: OrchestrationV2ThreadProjection | null,
): number | undefined {
  if (projection === null) return undefined;
  return toEpochMs(projection.updatedAt) ?? undefined;
}

export interface FlowPanelGate {
  readonly loading: boolean;
  readonly error: string | null;
  readonly stale: boolean;
  readonly onRetry?: (() => void) | undefined;
  readonly placeholder: {
    readonly title: string;
    readonly description: string;
  } | null;
}
