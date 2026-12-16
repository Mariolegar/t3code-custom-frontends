import * as DateTime from "effect/DateTime";
import type {
  ModelSelection,
  OrchestrationV2DomainEvent,
  OrchestrationV2ProviderFailureClass,
  OrchestrationV2ProviderThread,
  OrchestrationV2ProviderTurn,
  OrchestrationV2Run,
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ThreadProjection,
  OrchestrationV2ThreadStreamItem,
  OrchestrationV2TurnItem,
  ThreadTokenUsageSnapshot,
  TurnTokenUsage,
} from "@t3tools/contracts";

import type {
  ActiveRunView,
  CompactionView,
  ContextView,
  ErrorView,
  ModelRef,
  ModelResolutionSource,
  ProviderTurnTokenUsageView,
  RetryView,
  SeriesPoint,
  StepView,
  ThreadSummary,
  ToolCallKind,
  ToolCallView,
  TurnTokenUsageView,
  TurnUsageView,
  UsageSummaryView,
} from "./types.ts";

export type ThreadTextDelta = Extract<OrchestrationV2ThreadStreamItem, { kind: "text-delta" }>;

export type ModelResolvableInput =
  | ThreadTextDelta
  | OrchestrationV2TurnItem
  | OrchestrationV2DomainEvent;

const UNKNOWN_MODEL_LABEL = "Sin modelo";

const ACTIVE_RUN_STATUSES: ReadonlySet<OrchestrationV2Run["status"]> = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
]);

const TOOL_ITEM_TYPES: ReadonlySet<string> = new Set([
  "command_execution",
  "file_change",
  "file_search",
  "web_search",
  "dynamic_tool",
]);

export const PROVIDER_FAILURE_LABELS: Record<OrchestrationV2ProviderFailureClass, string> = {
  usage_limit: "Límite de uso",
  provider_error: "Error del proveedor",
  transport_error: "Error de transporte",
  permission_error: "Permiso denegado",
  validation_error: "Error de validación",
  unknown: "Error desconocido",
};

const DEFAULT_FAILURE_LABEL = PROVIDER_FAILURE_LABELS.unknown;

function toMillis(value: DateTime.DateTime | string | null | undefined): number | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return DateTime.toEpochMillis(value);
}

function durationBetween(
  startedAt: DateTime.DateTime | string | null | undefined,
  completedAt: DateTime.DateTime | string | null | undefined,
): number | null {
  const start = toMillis(startedAt);
  const end = toMillis(completedAt);
  if (start === null || end === null) return null;
  return Math.max(0, end - start);
}

function maxOf(values: ReadonlyArray<number | null>): number | null {
  let max: number | null = null;
  for (const value of values) {
    if (value === null) continue;
    if (max === null || value > max) max = value;
  }
  return max;
}

function percentOf(used: number, max: number | null): number | null {
  if (max === null || max <= 0) return null;
  return Math.min(100, Math.max(0, (used / max) * 100));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function stringField(record: Record<string, unknown> | null, key: string): string | null {
  const value = record?.[key];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

/** Deriva una familia legible del slug del modelo sin depender de catálogos remotos. */
export function modelFamily(model: string | null | undefined): string | null {
  if (model == null) return null;
  const slug = model.trim().toLowerCase();
  if (slug.length === 0) return null;
  if (slug.startsWith("claude")) return "claude";
  if (slug.startsWith("gpt")) return "gpt";
  if (/^o\d/.test(slug)) return "openai-o";
  if (slug.startsWith("gemini")) return "gemini";
  if (slug.startsWith("grok")) return "grok";
  if (slug.startsWith("deepseek")) return "deepseek";
  if (slug.startsWith("cursor")) return "cursor";
  return slug.split(/[-_.:/ ]/u)[0] ?? slug;
}

function makeModelRef(
  providerInstanceId: string | null | undefined,
  model: string | null | undefined,
  source: ModelResolutionSource,
): ModelRef {
  const normalizedModel = model?.trim() || null;
  const normalizedProvider = providerInstanceId?.trim() || null;
  return {
    providerInstanceId: normalizedProvider,
    model: normalizedModel,
    family: modelFamily(normalizedModel),
    label: normalizedModel ?? UNKNOWN_MODEL_LABEL,
    source: normalizedModel === null ? "unknown" : source,
  };
}

function modelRefFromSelection(
  selection: ModelSelection | null | undefined,
  providerInstanceId: string | null | undefined,
  source: ModelResolutionSource,
): ModelRef {
  return makeModelRef(
    selection?.instanceId ?? providerInstanceId ?? null,
    selection?.model ?? null,
    source,
  );
}

/** Clave estable para agrupar series por proveedor y modelo. */
export function modelKeyOf(model: ModelRef): string {
  return `${model.providerInstanceId ?? "unknown"}::${model.model ?? "unknown"}`;
}

function findTurnItem(
  projection: OrchestrationV2ThreadProjection,
  id: string | null,
): OrchestrationV2TurnItem | undefined {
  if (id === null) return undefined;
  const direct = projection.turnItems.find((item) => String(item.id) === id);
  if (direct !== undefined) return direct;
  return projection.visibleTurnItems.find(
    (row) => String(row.sourceItemId) === id || String(row.item.id) === id,
  )?.item;
}

function findProviderTurn(
  projection: OrchestrationV2ThreadProjection,
  id: string | null,
): OrchestrationV2ProviderTurn | undefined {
  if (id === null) return undefined;
  return projection.providerTurns.find((turn) => String(turn.id) === id);
}

function findRun(
  projection: OrchestrationV2ThreadProjection,
  id: string | null,
): OrchestrationV2Run | undefined {
  if (id === null) return undefined;
  return projection.runs.find((run) => String(run.id) === id);
}

function providerThreadForTurn(
  projection: OrchestrationV2ThreadProjection,
  turn: OrchestrationV2ProviderTurn | undefined,
): OrchestrationV2ProviderThread | undefined {
  if (turn === undefined) return undefined;
  return projection.providerThreads.find(
    (thread) => String(thread.id) === String(turn.providerThreadId),
  );
}

function resolveModelForTurn(
  projection: OrchestrationV2ThreadProjection,
  turn: OrchestrationV2ProviderTurn,
): ModelRef {
  const attempt =
    turn.runAttemptId === null
      ? undefined
      : projection.attempts.find((candidate) => String(candidate.id) === String(turn.runAttemptId));
  const run = attempt === undefined ? undefined : findRun(projection, String(attempt.runId));
  const providerThread = providerThreadForTurn(projection, turn);
  const providerInstanceId =
    providerThread?.providerInstanceId ??
    run?.providerInstanceId ??
    projection.thread.providerInstanceId;
  if (typeof turn.model === "string" && turn.model.trim().length > 0) {
    return makeModelRef(providerInstanceId, turn.model, "provider_turn");
  }
  if (run !== undefined) {
    return makeModelRef(providerInstanceId, run.modelSelection.model, "run");
  }
  return modelRefFromSelection(projection.thread.modelSelection, providerInstanceId, "thread");
}

function findLatestTurnForThread(
  projection: OrchestrationV2ThreadProjection,
  providerThreadId: string | null,
): OrchestrationV2ProviderTurn | undefined {
  const candidates =
    providerThreadId === null
      ? projection.providerTurns
      : projection.providerTurns.filter(
          (turn) => String(turn.providerThreadId) === providerThreadId,
        );
  let latest: OrchestrationV2ProviderTurn | undefined;
  for (const turn of candidates) {
    if (latest === undefined || turn.ordinal > latest.ordinal) latest = turn;
  }
  return latest;
}

function findLatestTurnForRun(
  projection: OrchestrationV2ThreadProjection,
  run: OrchestrationV2Run,
): OrchestrationV2ProviderTurn | undefined {
  const attemptIds = new Set(
    projection.attempts
      .filter((attempt) => String(attempt.runId) === String(run.id))
      .map((attempt) => String(attempt.id)),
  );
  const candidates = projection.providerTurns.filter((turn) => {
    if (turn.runAttemptId !== null && attemptIds.has(String(turn.runAttemptId))) return true;
    return (
      run.providerThreadId !== null &&
      String(turn.providerThreadId) === String(run.providerThreadId)
    );
  });
  let latest: OrchestrationV2ProviderTurn | undefined;
  for (const turn of candidates) {
    if (latest === undefined || turn.ordinal > latest.ordinal) latest = turn;
  }
  return latest;
}

function mapProviderTurnTokenUsage(
  usage: OrchestrationV2ProviderTurn["tokenUsage"] | undefined,
): ProviderTurnTokenUsageView | null {
  if (usage === undefined) return null;
  const maxTokens = usage.maxTokens ?? null;
  return {
    usedTokens: usage.usedTokens,
    maxTokens,
    usedPercent: percentOf(usage.usedTokens, maxTokens),
    inputTokens: usage.inputTokens ?? null,
    cachedInputTokens: usage.cachedInputTokens ?? null,
    outputTokens: usage.outputTokens ?? null,
    reasoningOutputTokens: usage.reasoningOutputTokens ?? null,
    autoCompactThreshold: usage.autoCompactThreshold ?? null,
    updatedAt: toMillis(usage.updatedAt),
  };
}

function mapTurnTokenUsage(usage: TurnTokenUsage | undefined): TurnTokenUsageView | null {
  if (usage === undefined) return null;
  return {
    usageStatus: usage.usageStatus,
    inputTokens: usage.inputTokens ?? null,
    outputTokens: usage.outputTokens ?? null,
    cachedInputTokens: usage.cachedInputTokens ?? null,
    cacheCreationTokens: usage.cacheCreationTokens ?? null,
    reasoningTokens: usage.reasoningTokens ?? null,
    hasSubagents: usage.hasSubagents,
    models: usage.models === undefined ? [] : [...usage.models],
    localCommand: usage.localCommand ?? false,
  };
}

function mapContextUsage(
  usage: ThreadTokenUsageSnapshot | null | undefined,
): UsageSummaryView | null {
  if (usage == null) return null;
  const maxTokens = usage.maxTokens ?? null;
  return {
    usedTokens: usage.usedTokens,
    maxTokens,
    usedPercent: percentOf(usage.usedTokens, maxTokens),
    inputTokens: usage.inputTokens ?? null,
    cachedInputTokens: usage.cachedInputTokens ?? null,
    outputTokens: usage.outputTokens ?? null,
    reasoningOutputTokens: usage.reasoningOutputTokens ?? null,
    lastUsedTokens: usage.lastUsedTokens ?? null,
    totalProcessedTokens: usage.totalProcessedTokens ?? null,
    toolUses: usage.toolUses ?? null,
    durationMs: usage.durationMs ?? null,
    cost:
      usage.cost === undefined
        ? null
        : { amount: usage.cost.amount, currency: usage.cost.currency },
    compactsAutomatically: usage.compactsAutomatically ?? false,
    autoCompactThreshold: usage.autoCompactThreshold ?? null,
  };
}

function mapCompaction(
  item: Extract<OrchestrationV2TurnItem, { type: "compaction" }>,
): CompactionView {
  const before = item.beforeTokenCount ?? null;
  const after = item.afterTokenCount ?? null;
  return {
    id: String(item.id),
    runId: item.runId === null ? null : String(item.runId),
    providerTurnId: item.providerTurnId === null ? null : String(item.providerTurnId),
    driver: item.driver === null ? null : String(item.driver),
    status: item.status,
    summary: item.summary ?? null,
    beforeTokenCount: before,
    afterTokenCount: after,
    tokensSaved: before !== null && after !== null ? Math.max(0, before - after) : null,
    startedAt: toMillis(item.startedAt),
    completedAt: toMillis(item.completedAt),
  };
}

/**
 * Normaliza el snapshot de shells a filas de vista ordenadas por última actividad.
 * Incluye hilos activos y archivados (marcados con `archived`) y omite eliminados.
 */
export function selectThreadSummaries(
  shellSnapshot: OrchestrationV2ShellSnapshot,
): ThreadSummary[] {
  const projectTitles = new Map<string, string>();
  for (const project of shellSnapshot.projects) {
    projectTitles.set(String(project.id), project.title);
  }

  const rows: ThreadSummary[] = [];
  const ingest = (thread: OrchestrationV2ShellSnapshot["threads"][number], archived: boolean) => {
    if (thread.deletedAt !== null) return;
    const updatedAt = toMillis(thread.updatedAt);
    const lastActivityAt = maxOf([
      updatedAt,
      toMillis(thread.latestRunStartedAt),
      toMillis(thread.latestRunCompletedAt),
      toMillis(thread.latestRunRequestedAt),
      toMillis(thread.activityRunStartedAt),
      toMillis(thread.latestVisibleMessage?.updatedAt),
      toMillis(thread.latestUserMessageAt),
      toMillis(thread.latestUserAuthoredMessageAt),
    ]);
    rows.push({
      id: String(thread.id),
      title: thread.title,
      projectId: String(thread.projectId),
      projectTitle: projectTitles.get(String(thread.projectId)) ?? null,
      branch: thread.branch,
      worktreePath: thread.worktreePath,
      status: thread.status,
      model: modelRefFromSelection(thread.modelSelection, thread.providerInstanceId, "thread"),
      activeRunId: thread.activeRunId === null ? null : String(thread.activeRunId),
      latestRunId: thread.latestRunId === null ? null : String(thread.latestRunId),
      lastActivityAt,
      updatedAt,
      createdAt: toMillis(thread.createdAt),
      lastError: thread.lastError ?? null,
      lastErrorClass: thread.lastErrorClass ?? null,
      usageLimitResetAt: toMillis(thread.usageLimitResetAt),
      pinned: thread.pinnedAt != null,
      archived: archived || thread.archivedAt !== null,
      pendingRuntimeRequest: thread.pendingRuntimeRequest !== null,
      runningSubagentCount: thread.runningSubagentCount ?? 0,
    });
  };

  for (const thread of shellSnapshot.threads) ingest(thread, false);
  for (const thread of shellSnapshot.archivedThreads) ingest(thread, true);

  return rows.sort((left, right) => {
    return (
      (right.lastActivityAt ?? right.updatedAt ?? 0) - (left.lastActivityAt ?? left.updatedAt ?? 0)
    );
  });
}

function extractTargetFromDelta(
  delta: ThreadTextDelta,
  projection: OrchestrationV2ThreadProjection,
): {
  readonly runId: string | null;
  readonly providerTurnId: string | null;
  readonly providerInstanceId: string | null;
  readonly directModel: string | null;
} {
  if (delta.target === "message") {
    const id = String(delta.id);
    const message = projection.messages.find((candidate) => String(candidate.id) === id);
    const mirror = findTurnItem(
      projection,
      delta.mirrorItemId === undefined ? null : String(delta.mirrorItemId),
    );
    return {
      runId:
        message?.runId != null
          ? String(message.runId)
          : mirror?.runId != null
            ? String(mirror.runId)
            : null,
      providerTurnId: mirror?.providerTurnId != null ? String(mirror.providerTurnId) : null,
      providerInstanceId: null,
      directModel: null,
    };
  }
  if (delta.target === "turn-item") {
    const item = findTurnItem(projection, String(delta.id));
    return {
      runId: item?.runId != null ? String(item.runId) : null,
      providerTurnId: item?.providerTurnId != null ? String(item.providerTurnId) : null,
      providerInstanceId: null,
      directModel: null,
    };
  }
  const id = String(delta.id);
  const plan = projection.plans.find((candidate) => String(candidate.id) === id);
  const mirror = findTurnItem(
    projection,
    delta.mirrorItemId === undefined ? null : String(delta.mirrorItemId),
  );
  return {
    runId:
      plan?.runId != null
        ? String(plan.runId)
        : mirror?.runId != null
          ? String(mirror.runId)
          : null,
    providerTurnId: mirror?.providerTurnId != null ? String(mirror.providerTurnId) : null,
    providerInstanceId: null,
    directModel: null,
  };
}

function extractTargetFromEvent(event: OrchestrationV2DomainEvent): {
  readonly runId: string | null;
  readonly providerTurnId: string | null;
  readonly providerInstanceId: string | null;
  readonly directModel: string | null;
} {
  const payload = asRecord((event as { readonly payload?: unknown }).payload);
  let runId = event.runId === undefined ? null : String(event.runId);
  let providerTurnId: string | null = null;
  let providerInstanceId =
    event.providerInstanceId === undefined ? null : String(event.providerInstanceId);
  let directModel: string | null = null;

  if (event.type === "provider-turn.updated") {
    providerTurnId = stringField(payload, "id");
    directModel = stringField(payload, "model");
  } else if (event.type === "run.created" || event.type === "run.updated") {
    runId = stringField(payload, "id") ?? runId;
    const selection = asRecord(payload?.modelSelection);
    directModel = stringField(selection, "model");
    providerInstanceId = stringField(payload, "providerInstanceId") ?? providerInstanceId;
  } else if (event.type === "turn-item.updated" || event.type === "message.updated") {
    runId = stringField(payload, "runId") ?? runId;
    providerTurnId = stringField(payload, "providerTurnId") ?? providerTurnId;
  } else if (event.type === "provider-thread.updated") {
    providerInstanceId = stringField(payload, "providerInstanceId") ?? providerInstanceId;
  } else if (event.type === "thread.created" || event.type.endsWith("-updated")) {
    const selection = asRecord(payload?.modelSelection);
    const payloadModel = stringField(selection, "model");
    if (payloadModel !== null) {
      directModel = payloadModel;
      providerInstanceId = stringField(payload, "providerInstanceId") ?? providerInstanceId;
    }
  }

  if (providerTurnId === null && payload !== null && event.type === "provider-turn.updated") {
    providerTurnId = stringField(payload, "id");
  }
  if (runId === null && event.type === "run.created") {
    runId = stringField(payload, "id");
  }
  return { runId, providerTurnId, providerInstanceId, directModel };
}

/**
 * Atribuye un `text-delta` (o un turn-item/evento) a modelo, proveedor y familia.
 * Sigue id→mensaje/turn-item→runId/providerTurnId→Run/ProviderTurn/ProviderThread y,
 * si falta todo, cae al modelo del hilo o devuelve un `ModelRef` sin modelo (source `unknown`).
 */
function isThreadTextDelta(item: ModelResolvableInput): item is ThreadTextDelta {
  return "kind" in item && item.kind === "text-delta";
}

function isDomainEvent(item: ModelResolvableInput): item is OrchestrationV2DomainEvent {
  return "payload" in item;
}

export function resolveModelForDelta(
  item: ModelResolvableInput,
  projection: OrchestrationV2ThreadProjection,
): ModelRef {
  let target: {
    readonly runId: string | null;
    readonly providerTurnId: string | null;
    readonly providerInstanceId: string | null;
    readonly directModel: string | null;
  };

  if (isThreadTextDelta(item)) {
    target = extractTargetFromDelta(item, projection);
  } else if (isDomainEvent(item)) {
    target = extractTargetFromEvent(item);
  } else {
    target = {
      runId: item.runId === null ? null : String(item.runId),
      providerTurnId: item.providerTurnId === null ? null : String(item.providerTurnId),
      providerInstanceId: null,
      directModel: null,
    };
  }

  let runId = target.runId;
  const turn = findProviderTurn(projection, target.providerTurnId);
  if (runId === null && turn !== undefined && turn.runAttemptId !== null) {
    const attempt = projection.attempts.find(
      (candidate) => String(candidate.id) === String(turn.runAttemptId),
    );
    runId = attempt === undefined ? null : String(attempt.runId);
  }
  const run = findRun(projection, runId);
  const providerThread = providerThreadForTurn(projection, turn);

  let resolvedModel: string | null = null;
  let source: ModelResolutionSource = "unknown";

  if (target.directModel !== null) {
    resolvedModel = target.directModel;
    source = "provider_turn";
  }
  if (
    resolvedModel === null &&
    turn !== undefined &&
    turn.model !== undefined &&
    turn.model.trim() !== ""
  ) {
    resolvedModel = turn.model;
    source = "provider_turn";
  }
  if (resolvedModel === null && run !== undefined) {
    resolvedModel = run.modelSelection.model;
    source = "run";
  }

  let providerInstanceId =
    target.providerInstanceId ??
    providerThread?.providerInstanceId ??
    run?.providerInstanceId ??
    null;

  if (resolvedModel === null) {
    const thread = projection.thread;
    if (providerInstanceId === null) providerInstanceId = String(thread.providerInstanceId);
    if (providerInstanceId === String(thread.providerInstanceId) && turn?.model === undefined) {
      resolvedModel = thread.modelSelection.model;
      source = "thread";
    }
  }

  return makeModelRef(providerInstanceId, resolvedModel, source);
}

/** Devuelve el run activo más reciente del hilo, o `null` si no hay ninguno en curso. */
export function selectActiveRun(
  projection: OrchestrationV2ThreadProjection,
  threadId?: string,
): ActiveRunView | null {
  if (threadId !== undefined && threadId !== String(projection.thread.id)) return null;

  let active: OrchestrationV2Run | undefined;
  for (const run of projection.runs) {
    if (!ACTIVE_RUN_STATUSES.has(run.status)) continue;
    if (active === undefined || run.ordinal > active.ordinal) active = run;
  }
  if (active === undefined) return null;

  const latestTurn = findLatestTurnForRun(projection, active);
  const compacting = projection.turnItems.some(
    (item) =>
      item.type === "compaction" &&
      (item.status === "pending" || item.status === "running" || item.status === "waiting") &&
      (item.runId === null || String(item.runId) === String(active.id)),
  );
  const latestTurnProviderInstance =
    latestTurn === undefined
      ? undefined
      : (providerThreadForTurn(projection, latestTurn)?.providerInstanceId ??
        active.providerInstanceId);
  const model =
    latestTurn?.model !== undefined && latestTurn.model.trim() !== ""
      ? makeModelRef(
          latestTurnProviderInstance ?? active.providerInstanceId,
          latestTurn.model,
          "provider_turn",
        )
      : modelRefFromSelection(active.modelSelection, active.providerInstanceId, "run");

  return {
    runId: String(active.id),
    threadId: String(active.threadId),
    ordinal: active.ordinal,
    status: active.status,
    isActive: true,
    model,
    providerThreadId: active.providerThreadId === null ? null : String(active.providerThreadId),
    requestedAt: toMillis(active.requestedAt),
    startedAt: toMillis(active.startedAt),
    completedAt: toMillis(active.completedAt),
    durationMs: durationBetween(active.startedAt, active.completedAt),
    latestProviderTurnId: latestTurn === undefined ? null : String(latestTurn.id),
    compacting,
  };
}

/**
 * Resume el contexto del hilo: `contextUsage` del provider thread activo (usado, máximo,
 * porcentaje, costo, autocontracción), tokens del último provider turn y última compactación.
 */
export function selectContextView(projection: OrchestrationV2ThreadProjection): ContextView {
  const activeRun = selectActiveRun(projection);
  let providerThread: OrchestrationV2ProviderThread | undefined;

  const preferredThreadId =
    projection.thread.activeProviderThreadId ??
    (activeRun?.providerThreadId === null || activeRun?.providerThreadId === undefined
      ? null
      : activeRun.providerThreadId);
  if (preferredThreadId !== null) {
    providerThread = projection.providerThreads.find(
      (candidate) => String(candidate.id) === String(preferredThreadId),
    );
  }
  if (providerThread === undefined) {
    let latestThread: OrchestrationV2ProviderThread | undefined;
    for (const candidate of projection.providerThreads) {
      if (latestThread === undefined) {
        latestThread = candidate;
        continue;
      }
      const candidateAt = toMillis(candidate.updatedAt) ?? 0;
      const latestAt = toMillis(latestThread.updatedAt) ?? 0;
      if (candidateAt > latestAt) latestThread = candidate;
    }
    providerThread = latestThread;
  }

  const lastTurn =
    findLatestTurnForThread(
      projection,
      providerThread === undefined ? null : String(providerThread.id),
    ) ?? findLatestTurnForThread(projection, null);

  let lastTurnUsage: TurnUsageView | null = null;
  if (lastTurn !== undefined) {
    lastTurnUsage = {
      providerTurnId: String(lastTurn.id),
      providerThreadId: String(lastTurn.providerThreadId),
      model: lastTurn.model ?? null,
      status: lastTurn.status,
      startedAt: toMillis(lastTurn.startedAt),
      completedAt: toMillis(lastTurn.completedAt),
      tokenUsage: mapProviderTurnTokenUsage(lastTurn.tokenUsage),
      turnTokenUsage: mapTurnTokenUsage(lastTurn.turnTokenUsage),
    };
  }

  let lastCompactionItem: Extract<OrchestrationV2TurnItem, { type: "compaction" }> | undefined;
  for (const item of projection.turnItems) {
    if (item.type !== "compaction") continue;
    if (lastCompactionItem === undefined) {
      lastCompactionItem = item;
      continue;
    }
    const candidateAt = toMillis(item.completedAt) ?? toMillis(item.updatedAt) ?? 0;
    const currentAt =
      toMillis(lastCompactionItem.completedAt) ?? toMillis(lastCompactionItem.updatedAt) ?? 0;
    if (candidateAt >= currentAt) lastCompactionItem = item;
  }

  return {
    providerThreadId: providerThread === undefined ? null : String(providerThread.id),
    providerThreadStatus: providerThread?.status ?? null,
    driver: providerThread === undefined ? null : String(providerThread.driver),
    usage: mapContextUsage(providerThread?.contextUsage),
    lastTurn: lastTurnUsage,
    lastCompaction: lastCompactionItem === undefined ? null : mapCompaction(lastCompactionItem),
  };
}

function toolKindFor(type: string): ToolCallKind {
  switch (type) {
    case "command_execution":
      return "shell";
    case "file_change":
      return "file_change";
    case "file_search":
      return "file_search";
    case "web_search":
      return "web_search";
    case "dynamic_tool":
      return "dynamic";
    default:
      return "other";
  }
}

function truncate(value: string, maxChars: number): string {
  const normalized = value.replace(/\s+/gu, " ").trim();
  return normalized.length <= maxChars ? normalized : `${normalized.slice(0, maxChars - 1)}…`;
}

function describeToolItem(item: OrchestrationV2TurnItem): {
  readonly name: string;
  readonly detail: string | null;
  readonly exitCode: number | null;
  readonly failed: boolean;
} {
  switch (item.type) {
    case "command_execution": {
      const firstLine = item.input.split("\n")[0] ?? item.input;
      const failed =
        item.status === "failed" ||
        item.outputIndicatesFailure === true ||
        (item.exitCode !== undefined && item.exitCode !== 0);
      return {
        name: item.title ?? truncate(firstLine, 80),
        detail: item.output === undefined ? item.input : truncate(item.output, 160),
        exitCode: item.exitCode ?? null,
        failed,
      };
    }
    case "file_change": {
      const stats = [
        item.additions === undefined ? null : `+${item.additions}`,
        item.deletions === undefined ? null : `-${item.deletions}`,
      ]
        .filter((part) => part !== null)
        .join(" ");
      return {
        name: item.title ?? item.fileName,
        detail: stats.length > 0 ? `${item.fileName} (${stats})` : item.fileName,
        exitCode: null,
        failed: item.status === "failed",
      };
    }
    case "file_search":
      return {
        name: item.title ?? item.pattern ?? "file_search",
        detail: item.pattern ?? null,
        exitCode: null,
        failed: item.status === "failed",
      };
    case "web_search":
      return {
        name: item.title ?? "web_search",
        detail:
          item.patterns !== undefined && item.patterns.length > 0
            ? truncate(item.patterns.join(", "), 160)
            : null,
        exitCode: null,
        failed: item.status === "failed",
      };
    case "dynamic_tool": {
      const inputText =
        typeof item.input === "string" ? item.input : JSON.stringify(item.input ?? null);
      return {
        name: item.title ?? item.toolName ?? "dynamic_tool",
        detail:
          item.output !== undefined
            ? truncate(
                typeof item.output === "string" ? item.output : JSON.stringify(item.output),
                160,
              )
            : inputText === undefined
              ? null
              : truncate(inputText, 160),
        exitCode: null,
        failed: item.status === "failed",
      };
    }
    default:
      return {
        name: item.title ?? item.type,
        detail: null,
        exitCode: null,
        failed: item.status === "failed",
      };
  }
}

function isToolItem(item: OrchestrationV2TurnItem): boolean {
  return TOOL_ITEM_TYPES.has(item.type);
}

/** Normaliza los turn-items de herramientas a una lista estable con duración y modelo. */
export function selectToolCalls(
  projection: OrchestrationV2ThreadProjection,
  runId?: string,
): ToolCallView[] {
  const tools: ToolCallView[] = [];
  for (const item of projection.turnItems) {
    if (!isToolItem(item)) continue;
    if (runId !== undefined && (item.runId === null || String(item.runId) !== runId)) continue;
    const description = describeToolItem(item);
    const startedAt = toMillis(item.startedAt);
    const completedAt = toMillis(item.completedAt);
    tools.push({
      id: String(item.id),
      ordinal: item.ordinal,
      runId: item.runId === null ? null : String(item.runId),
      providerTurnId: item.providerTurnId === null ? null : String(item.providerTurnId),
      name: description.name,
      type: item.type,
      kind: toolKindFor(item.type),
      status: item.status,
      title: item.title,
      detail: description.detail,
      startedAt,
      completedAt,
      durationMs: durationBetween(item.startedAt, item.completedAt),
      exitCode: description.exitCode,
      failed: description.failed,
      model: resolveModelForDelta(item, projection),
    });
  }
  return tools.sort((left, right) => {
    const leftAt = left.startedAt ?? left.completedAt ?? 0;
    const rightAt = right.startedAt ?? right.completedAt ?? 0;
    return leftAt - rightAt || left.ordinal - right.ordinal;
  });
}

/** Lista los provider turns con sus tokens; si no hay turns, cae a los runs del hilo. */
export function selectSteps(projection: OrchestrationV2ThreadProjection): StepView[] {
  if (projection.providerTurns.length > 0) {
    return projection.providerTurns
      .map((turn): StepView => {
        const attempt =
          turn.runAttemptId === null
            ? undefined
            : projection.attempts.find(
                (candidate) => String(candidate.id) === String(turn.runAttemptId),
              );
        const run = attempt === undefined ? undefined : findRun(projection, String(attempt.runId));
        return {
          id: String(turn.id),
          kind: "provider_turn",
          runId: run === undefined ? null : String(run.id),
          runOrdinal: run?.ordinal ?? null,
          providerTurnId: String(turn.id),
          providerThreadId: String(turn.providerThreadId),
          attemptOrdinal: attempt?.attemptOrdinal ?? null,
          ordinal: turn.ordinal,
          status: turn.status,
          model: resolveModelForTurn(projection, turn),
          startedAt: toMillis(turn.startedAt),
          completedAt: toMillis(turn.completedAt),
          durationMs: durationBetween(turn.startedAt, turn.completedAt),
          tokenUsage: mapProviderTurnTokenUsage(turn.tokenUsage),
          turnTokenUsage: mapTurnTokenUsage(turn.turnTokenUsage),
        };
      })
      .sort((left, right) => {
        const leftAt = left.startedAt ?? 0;
        const rightAt = right.startedAt ?? 0;
        return leftAt - rightAt || left.ordinal - right.ordinal;
      });
  }

  return projection.runs
    .map((run): StepView => ({
      id: String(run.id),
      kind: "run",
      runId: String(run.id),
      runOrdinal: run.ordinal,
      providerTurnId: null,
      providerThreadId: run.providerThreadId === null ? null : String(run.providerThreadId),
      attemptOrdinal: null,
      ordinal: run.ordinal,
      status: run.status,
      model: modelRefFromSelection(run.modelSelection, run.providerInstanceId, "run"),
      startedAt: toMillis(run.startedAt),
      completedAt: toMillis(run.completedAt),
      durationMs: durationBetween(run.startedAt, run.completedAt),
      tokenUsage: null,
      turnTokenUsage: null,
    }))
    .sort((left, right) => left.ordinal - right.ordinal);
}

function mapRetry(
  retry: Extract<OrchestrationV2TurnItem, { type: "error" }>["retry"],
): RetryView | null {
  if (retry === undefined) return null;
  return {
    attempt: retry.attempt,
    maxAttempts: retry.maxAttempts,
    retryDelayMs: retry.retryDelayMs,
  };
}

/** Reúne errores de turn-items (con reintentos) y el límite de uso del hilo si existe. */
export function selectErrors(projection: OrchestrationV2ThreadProjection): ErrorView[] {
  const errors: ErrorView[] = [];

  for (const item of projection.turnItems) {
    if (item.type !== "error") continue;
    const failureClass = item.failure.class;
    errors.push({
      id: String(item.id),
      kind: "item",
      threadId: String(item.threadId),
      runId: item.runId === null ? null : String(item.runId),
      providerTurnId: item.providerTurnId === null ? null : String(item.providerTurnId),
      status: item.status,
      failureClass,
      failureLabel: PROVIDER_FAILURE_LABELS[failureClass] ?? DEFAULT_FAILURE_LABEL,
      message: item.failure.message,
      code: item.failure.code,
      retryable: item.failure.retryable,
      resetAt: toMillis(item.failure.resetAt),
      verificationUrl: item.failure.verificationUrl ?? null,
      retry: mapRetry(item.retry),
      at: toMillis(item.startedAt) ?? toMillis(item.updatedAt),
    });
  }

  const limitRecovery = projection.thread.limitRecovery;
  if (limitRecovery != null) {
    errors.push({
      id: `limit:${String(limitRecovery.runId)}:${limitRecovery.resetAt}`,
      kind: "limit",
      threadId: String(projection.thread.id),
      runId: String(limitRecovery.runId),
      providerTurnId: null,
      status: "limit",
      failureClass: "usage_limit",
      failureLabel: PROVIDER_FAILURE_LABELS.usage_limit,
      message: `Límite de uso alcanzado; se recupera en ${limitRecovery.resetAt}`,
      code: null,
      retryable: true,
      resetAt: toMillis(limitRecovery.resetAt),
      verificationUrl: null,
      retry: null,
      at: toMillis(limitRecovery.resetAt),
    });
  }

  return errors.sort((left, right) => (right.at ?? 0) - (left.at ?? 0));
}

/** Extrae un punto `{ modelKey, text, at }` de un único `text-delta`, si aplica. */
export function selectSeriesFromDelta(
  delta: ThreadTextDelta,
  projection: OrchestrationV2ThreadProjection,
  resolveModel: (
    item: ModelResolvableInput,
    projection: OrchestrationV2ThreadProjection,
  ) => ModelRef = resolveModelForDelta,
): SeriesPoint | null {
  if (delta.chunk.length === 0) return null;
  const model = resolveModel(delta, projection);
  return {
    modelKey: modelKeyOf(model),
    model,
    text: delta.chunk,
    at: toMillis(delta.occurredAt) ?? 0,
    sequence: delta.sequence,
    threadId: String(projection.thread.id),
  };
}

/** Convierte una secuencia de frames del stream en puntos de serie para el medidor. */
export function selectSeriesFromDeltas(
  items: ReadonlyArray<OrchestrationV2ThreadStreamItem>,
  projection: OrchestrationV2ThreadProjection,
  resolveModel: (
    item: ModelResolvableInput,
    projection: OrchestrationV2ThreadProjection,
  ) => ModelRef = resolveModelForDelta,
): SeriesPoint[] {
  const points: SeriesPoint[] = [];
  for (const item of items) {
    if (item.kind !== "text-delta") continue;
    const point = selectSeriesFromDelta(item, projection, resolveModel);
    if (point !== null) points.push(point);
  }
  return points;
}
