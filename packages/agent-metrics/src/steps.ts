import { percentile } from "./stats.ts";
import { toEpochMs, type TimestampInput } from "./time.ts";
import { estimateTokens, type EstimateTokensHint } from "./tokens.ts";

export type StepKind = "reasoning" | "output" | "tool";
export type TokenSource = "reported" | "estimated";
export type TokenQuality = "measured" | "estimated" | "mixed";

export interface StepItemInput {
  id?: string | undefined;
  type?: string | undefined;
  status?: string | null | undefined;
  startedAt?: TimestampInput;
  completedAt?: TimestampInput;
  updatedAt?: TimestampInput;
  text?: string | undefined;
  reasoning?: string | undefined;
  markdown?: string | undefined;
  input?: unknown;
  output?: unknown;
  toolName?: string | null | undefined;
  tokens?: number | undefined;
  reasoningTokens?: number | undefined;
  outputTokens?: number | undefined;
  turnId?: string | undefined;
  turnIndex?: number | undefined;
  runId?: string | null | undefined;
  turnStartedAt?: TimestampInput;
  ttftMs?: number | undefined;
  firstTokenAt?: TimestampInput;
  title?: string | null | undefined;
  agent?: string | null | undefined;
  isRetry?: boolean | undefined;
  retry?: unknown;
  attempts?: number | undefined;
}

export interface StepBreakdownOptions {
  tokenHint?: EstimateTokensHint | undefined;
  turnStarts?:
    | Readonly<Record<string, TimestampInput>>
    | ReadonlyMap<string, TimestampInput>
    | undefined;
  ttftByTurn?:
    | Readonly<Record<string, number | undefined>>
    | ReadonlyMap<string, number | undefined>
    | undefined;
  firstTokenAtByTurn?:
    | Readonly<Record<string, TimestampInput>>
    | ReadonlyMap<string, TimestampInput>
    | undefined;
  now?: number | undefined;
}

export interface BreakdownStep {
  id: string;
  turnId: string;
  type: string;
  kind: StepKind;
  status: string | null;
  startedAtMs: number | null;
  completedAtMs: number | null;
  durationMs: number | null;
  tokens: number;
  tokensSource: TokenSource;
  retry: boolean;
  toolName: string | null;
}

export interface BreakdownTurn {
  turnId: string;
  startedAtMs: number | null;
  endedAtMs: number | null;
  durationMs: number | null;
  ttftMs: number | null;
  ttftSource: "measured" | "reported" | "estimated" | null;
  tokens: number;
  reasoningTokens: number;
  outputTokens: number;
  toolTokens: number;
  reasoningRatio: number | null;
  tokenQuality: TokenQuality;
  toolCallCount: number;
}

export interface StepBreakdown {
  steps: readonly BreakdownStep[];
  turns: readonly BreakdownTurn[];
  totals: {
    reasoningTokens: number;
    outputTokens: number;
    toolTokens: number;
    totalTokens: number;
    reasoningRatio: number | null;
    toolCallCount: number;
  };
  durations: {
    reasoningMs: number;
    outputMs: number;
    toolMs: number;
    totalStepMs: number;
  };
  ttft: {
    p50Ms: number | null;
    p95Ms: number | null;
    sampleCount: number;
  };
  tokenQuality: TokenQuality;
}

const TOOL_TYPES = new Set([
  "command_execution",
  "file_change",
  "mcp_tool_call",
  "dynamic_tool",
  "dynamic_tool_call",
  "collab_agent_tool_call",
  "web_search",
  "image_view",
  "file_search",
  "tool_call",
  "tool",
]);

const USER_MESSAGE_TYPES = new Set(["user_message", "user", "prompt"]);

function normalizeType(value: string | undefined): string {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase();
}

function classifyStep(type: string): StepKind | null {
  if (type === "reasoning" || type === "thinking" || type === "thought") return "reasoning";
  if (
    type === "assistant_message" ||
    type === "output" ||
    type === "text" ||
    type === "proposed_plan"
  ) {
    return "output";
  }
  if (TOOL_TYPES.has(type) || type.endsWith("_tool_call") || type.endsWith("_execution")) {
    return "tool";
  }
  return null;
}

function lookupTime(
  source:
    | Readonly<Record<string, TimestampInput>>
    | ReadonlyMap<string, TimestampInput>
    | undefined,
  key: string,
): number | null {
  if (source === undefined) return null;
  if (source instanceof Map) return toEpochMs(source.get(key));
  return toEpochMs((source as Readonly<Record<string, TimestampInput>>)[key]);
}

function lookupNumber(
  source:
    | Readonly<Record<string, number | undefined>>
    | ReadonlyMap<string, number | undefined>
    | undefined,
  key: string,
): number | null {
  if (source === undefined) return null;
  const value =
    source instanceof Map
      ? source.get(key)
      : (source as Readonly<Record<string, number | undefined>>)[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function turnKeyOf(item: StepItemInput): string {
  if (typeof item.turnId === "string" && item.turnId.length > 0) return item.turnId;
  if (typeof item.runId === "string" && item.runId.length > 0) return item.runId;
  if (typeof item.turnIndex === "number" && Number.isFinite(item.turnIndex)) {
    return `turn-${item.turnIndex}`;
  }
  return "current";
}

function reportedNumber(value: number | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function qualityOf(sources: readonly TokenSource[]): TokenQuality {
  if (sources.length === 0) return "estimated";
  const reported = sources.filter((source) => source === "reported").length;
  if (reported === 0) return "estimated";
  if (reported === sources.length) return "measured";
  return "mixed";
}

function ratioOrNull(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

export function computeStepBreakdown(
  items: readonly StepItemInput[],
  options: StepBreakdownOptions = {},
): StepBreakdown {
  const steps: BreakdownStep[] = [];
  const turnGroups = new Map<
    string,
    {
      turnId: string;
      order: number;
      stepIds: string[];
      sendAtMs: number | null;
      turnStartedAtMs: number | null;
      reportedTtftMs: number | null;
      itemStarts: number[];
      itemEnds: number[];
      firstTokenAts: number[];
      toolCallCount: number;
    }
  >();
  const usedIds = new Set<string>();

  const ensureGroup = (turnId: string, order: number) => {
    let group = turnGroups.get(turnId);
    if (group === undefined) {
      group = {
        turnId,
        order,
        stepIds: [],
        sendAtMs: null,
        turnStartedAtMs: null,
        reportedTtftMs: null,
        itemStarts: [],
        itemEnds: [],
        firstTokenAts: [],
        toolCallCount: 0,
      };
      turnGroups.set(turnId, group);
    }
    return group;
  };

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item === undefined) continue;
    const type = normalizeType(item.type);
    const turnId = turnKeyOf(item);
    const group = ensureGroup(turnId, index);

    const itemStart = toEpochMs(item.startedAt);
    const itemCompleted = toEpochMs(item.completedAt);
    const itemTurnStart = toEpochMs(item.turnStartedAt);
    if (itemTurnStart !== null && group.turnStartedAtMs === null) {
      group.turnStartedAtMs = itemTurnStart;
    }
    const itemTtft = reportedNumber(item.ttftMs);
    if (itemTtft !== null && group.reportedTtftMs === null) group.reportedTtftMs = itemTtft;
    if (itemStart !== null) group.itemStarts.push(itemStart);
    if (itemCompleted !== null) group.itemEnds.push(itemCompleted);
    const itemFirstTokenAt = toEpochMs(item.firstTokenAt);
    if (itemFirstTokenAt !== null) group.firstTokenAts.push(itemFirstTokenAt);
    if (USER_MESSAGE_TYPES.has(type) && itemStart !== null) {
      group.sendAtMs = group.sendAtMs === null ? itemStart : Math.min(group.sendAtMs, itemStart);
    }

    const kind = classifyStep(type);
    if (kind === null) continue;

    const retryFlag =
      statusLooksRetry(item) ||
      item.isRetry === true ||
      (item.retry !== undefined && item.retry !== null) ||
      (typeof item.attempts === "number" && item.attempts > 1);

    let tokens: number;
    let tokensSource: TokenSource;
    if (kind === "reasoning") {
      const explicit = reportedNumber(item.reasoningTokens) ?? reportedNumber(item.tokens);
      if (explicit !== null) {
        tokens = explicit;
        tokensSource = "reported";
      } else {
        tokens = estimateTokens(item.text ?? item.reasoning ?? "", options.tokenHint);
        tokensSource = "estimated";
      }
    } else if (kind === "output") {
      const explicit = reportedNumber(item.outputTokens) ?? reportedNumber(item.tokens);
      if (explicit !== null) {
        tokens = explicit;
        tokensSource = "reported";
      } else {
        tokens = estimateTokens(item.markdown ?? item.text ?? "", options.tokenHint);
        tokensSource = "estimated";
      }
    } else {
      const explicit = reportedNumber(item.tokens);
      if (explicit !== null) {
        tokens = explicit;
        tokensSource = "reported";
      } else {
        const inputText =
          item.input === undefined || item.input === null
            ? (item.text ?? "")
            : stringifyToolInput(item.input);
        tokens = estimateTokens(inputText, options.tokenHint);
        tokensSource = "estimated";
      }
    }

    let durationMs: number | null = null;
    if (itemStart !== null && itemCompleted !== null && itemCompleted >= itemStart) {
      durationMs = itemCompleted - itemStart;
    } else if (
      itemStart !== null &&
      itemCompleted === null &&
      options.now !== undefined &&
      options.now >= itemStart
    ) {
      durationMs = options.now - itemStart;
    }

    const rawId =
      typeof item.id === "string" && item.id.trim().length > 0 ? item.id : `step-${index}`;
    const id = usedIds.has(rawId) ? `${rawId}#${index}` : rawId;
    usedIds.add(id);

    if (
      itemCompleted === null &&
      itemStart !== null &&
      options.now !== undefined &&
      options.now >= itemStart
    ) {
      group.itemEnds.push(options.now);
    }
    if (kind === "tool") group.toolCallCount += 1;
    group.stepIds.push(id);

    steps.push({
      id,
      turnId,
      type: item.type ?? "",
      kind,
      status: typeof item.status === "string" ? item.status : null,
      startedAtMs: itemStart,
      completedAtMs: itemCompleted,
      durationMs,
      tokens,
      tokensSource,
      retry: retryFlag,
      toolName:
        kind === "tool" && typeof item.toolName === "string" && item.toolName.trim().length > 0
          ? item.toolName
          : null,
    });
  }

  const stepById = new Map(steps.map((step) => [step.id, step]));
  const turns: Array<BreakdownTurn & { order: number }> = [];

  for (const group of turnGroups.values()) {
    const groupSteps = group.stepIds
      .map((id) => stepById.get(id))
      .filter((step): step is BreakdownStep => step !== undefined);
    if (groupSteps.length === 0 && group.sendAtMs === null && group.turnStartedAtMs === null) {
      continue;
    }
    let reasoningTokens = 0;
    let outputTokens = 0;
    let toolTokens = 0;
    for (const step of groupSteps) {
      if (step.kind === "reasoning") reasoningTokens += step.tokens;
      else if (step.kind === "output") outputTokens += step.tokens;
      else toolTokens += step.tokens;
    }
    const tokens = reasoningTokens + outputTokens + toolTokens;
    const sendAtMs =
      lookupTime(options.turnStarts, group.turnId) ?? group.turnStartedAtMs ?? group.sendAtMs;
    const minItemStart = group.itemStarts.length > 0 ? Math.min(...group.itemStarts) : null;
    const maxItemEnd = group.itemEnds.length > 0 ? Math.max(...group.itemEnds) : null;
    let turnStart = sendAtMs ?? minItemStart;
    if (sendAtMs !== null && minItemStart !== null) turnStart = Math.min(sendAtMs, minItemStart);
    const turnEnd = maxItemEnd;
    const durationMs =
      turnStart !== null && turnEnd !== null && turnEnd >= turnStart ? turnEnd - turnStart : null;

    const firstTokenAtCandidates = groupSteps
      .map((step) => step.startedAtMs)
      .filter((value): value is number => value !== null);
    const firstTokenAt =
      firstTokenAtCandidates.length > 0 ? Math.min(...firstTokenAtCandidates) : null;

    const optionFirstTokenAt = lookupTime(options.firstTokenAtByTurn, group.turnId);
    const explicitFirstTokenAt =
      optionFirstTokenAt ??
      (group.firstTokenAts.length > 0 ? Math.min(...group.firstTokenAts) : null);
    const reportedTtft = lookupNumber(options.ttftByTurn, group.turnId) ?? group.reportedTtftMs;
    let ttftMs: number | null = null;
    let ttftSource: "measured" | "reported" | "estimated" | null = null;
    if (reportedTtft !== null) {
      ttftMs = reportedTtft;
      ttftSource = "reported";
    } else if (sendAtMs !== null && explicitFirstTokenAt !== null) {
      ttftMs = Math.max(0, explicitFirstTokenAt - sendAtMs);
      ttftSource = "measured";
    } else if (sendAtMs !== null && firstTokenAt !== null) {
      ttftMs = Math.max(0, firstTokenAt - sendAtMs);
      ttftSource = "estimated";
    }

    turns.push({
      order: group.order,
      turnId: group.turnId,
      startedAtMs: turnStart,
      endedAtMs: turnEnd,
      durationMs,
      ttftMs,
      ttftSource,
      tokens,
      reasoningTokens,
      outputTokens,
      toolTokens,
      reasoningRatio: ratioOrNull(reasoningTokens, reasoningTokens + outputTokens),
      tokenQuality: qualityOf(groupSteps.map((step) => step.tokensSource)),
      toolCallCount: group.toolCallCount,
    });
  }

  turns.sort((a, b) => {
    const aStart = a.startedAtMs ?? Number.POSITIVE_INFINITY;
    const bStart = b.startedAtMs ?? Number.POSITIVE_INFINITY;
    if (aStart !== bStart) return aStart - bStart;
    if (a.order !== b.order) return a.order - b.order;
    return a.turnId < b.turnId ? -1 : a.turnId > b.turnId ? 1 : 0;
  });

  let reasoningTokens = 0;
  let outputTokens = 0;
  let toolTokens = 0;
  let toolCallCount = 0;
  const durations = { reasoningMs: 0, outputMs: 0, toolMs: 0, totalStepMs: 0 };
  for (const step of steps) {
    if (step.kind === "reasoning") {
      reasoningTokens += step.tokens;
      durations.reasoningMs += step.durationMs ?? 0;
    } else if (step.kind === "output") {
      outputTokens += step.tokens;
      durations.outputMs += step.durationMs ?? 0;
    } else {
      toolTokens += step.tokens;
      toolCallCount += 1;
      durations.toolMs += step.durationMs ?? 0;
    }
    durations.totalStepMs += step.durationMs ?? 0;
  }

  const ttftValues = turns
    .map((turn) => turn.ttftMs)
    .filter((value): value is number => value !== null);

  return {
    steps,
    turns: turns.map(({ order: _order, ...turn }) => turn),
    totals: {
      reasoningTokens,
      outputTokens,
      toolTokens,
      totalTokens: reasoningTokens + outputTokens + toolTokens,
      reasoningRatio: ratioOrNull(reasoningTokens, reasoningTokens + outputTokens),
      toolCallCount,
    },
    durations,
    ttft: {
      p50Ms: percentile(ttftValues, 0.5),
      p95Ms: percentile(ttftValues, 0.95),
      sampleCount: ttftValues.length,
    },
    tokenQuality: qualityOf(steps.map((step) => step.tokensSource)),
  };
}

function stringifyToolInput(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === "string" ? serialized : "";
  } catch {
    return String(value);
  }
}

function statusLooksRetry(item: StepItemInput): boolean {
  return typeof item.status === "string" && item.status.trim().toLowerCase() === "retry";
}
