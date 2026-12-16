import { summarizeUsage, type UsageSummary as MetricsUsageSummary } from "@t3tools/agent-metrics";
import {
  UsageDay,
  type OrchestrationV2ThreadProjection,
  type UsageBucket,
  type UsageProviderKind,
  type UsageSummary,
  type UsageSummaryInput,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { selectContextView, selectSteps } from "../../data/selectors.ts";
import type { CompactionView, CostView, StepView, UsageSummaryView } from "../../data/types.ts";

export type PeriodId = "today" | "week" | "month";

export const PERIOD_OPTIONS = [
  { id: "today", label: "Hoy", days: 1 },
  { id: "week", label: "Semana", days: 7 },
  { id: "month", label: "Mes", days: 30 },
] as const satisfies ReadonlyArray<{
  readonly id: PeriodId;
  readonly label: string;
  readonly days: number;
}>;

export const DEFAULT_PERIOD: PeriodId = "week";

const decodeUsageDay = Schema.decodeUnknownSync(UsageDay);

export function periodLabel(period: PeriodId): string {
  return PERIOD_OPTIONS.find((option) => option.id === period)?.label ?? "Semana";
}

export function periodDays(period: PeriodId): number {
  return PERIOD_OPTIONS.find((option) => option.id === period)?.days ?? 7;
}

function resolveTimeZone(override?: string): {
  readonly timeZone: string;
  readonly formatter: Intl.DateTimeFormat;
} {
  const create = (timeZone: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  let timeZone =
    override !== undefined && override.trim().length > 0
      ? override
      : Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  try {
    return { timeZone, formatter: create(timeZone) };
  } catch {
    timeZone = "UTC";
    return { timeZone, formatter: create("UTC") };
  }
}

/** Ventana por defecto del resumen histórico: fin en el día local y días calendario hacia atrás. */
export function makeUsageWindow(
  period: PeriodId,
  now: Date = new Date(),
  timeZone?: string,
): UsageSummaryInput {
  const days = periodDays(period);
  const resolved = resolveTimeZone(timeZone);
  const untilDay = resolved.formatter.format(now);
  const [year = 0, month = 1, dayOfMonth = 1] = untilDay
    .split("-")
    .map((part) => Number.parseInt(part, 10));
  const start = new Date(Date.UTC(year, month - 1, dayOfMonth - (days - 1)));
  const sinceDay = start.toISOString().slice(0, 10);
  return {
    sinceDay: decodeUsageDay(sinceDay),
    untilDay: decodeUsageDay(untilDay),
    timeZone: resolved.timeZone,
    resolution: "day",
  };
}

export interface TokenTotals {
  readonly uncachedInputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly outputTokens: number;
  readonly reasoningTokens: number;
  readonly otherInputTokens: number;
  readonly otherOutputTokens: number;
  readonly totalTokens: number;
}

export function emptyTokenTotals(): TokenTotals {
  return {
    uncachedInputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    otherInputTokens: 0,
    otherOutputTokens: 0,
    totalTokens: 0,
  };
}

/** Misma fórmula que summarizeUsage: las escrituras cuentan como fallo en el denominador. */
export function computeCacheHitRate(
  tokens: Pick<TokenTotals, "uncachedInputTokens" | "cacheReadTokens" | "cacheWriteTokens">,
): number | null {
  const denominator = tokens.uncachedInputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens;
  if (denominator <= 0) return null;
  return tokens.cacheReadTokens / denominator;
}

export type TokenTone = "uncached" | "cacheRead" | "cacheWrite" | "output" | "reasoning" | "other";

export interface TokenSegment {
  readonly id: TokenTone;
  readonly label: string;
  readonly tokens: number;
  readonly share: number | null;
  readonly tone: TokenTone;
}

const TOKEN_TONES: ReadonlyArray<{
  readonly id: TokenTone;
  readonly label: string;
}> = [
  { id: "uncached", label: "Entrada sin caché" },
  { id: "cacheRead", label: "Lectura de caché" },
  { id: "cacheWrite", label: "Escritura de caché" },
  { id: "output", label: "Salida" },
  { id: "reasoning", label: "Razonamiento" },
];

export function breakdownToTokenTotals(breakdown: {
  readonly uncachedInputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly outputTokens: number;
  readonly reasoningTokens: number;
  readonly otherInputTokens: number;
  readonly otherOutputTokens: number;
  readonly totalTokens: number;
}): TokenTotals {
  return {
    uncachedInputTokens: breakdown.uncachedInputTokens,
    cacheReadTokens: breakdown.cacheReadTokens,
    cacheWriteTokens: breakdown.cacheWriteTokens,
    outputTokens: breakdown.outputTokens,
    reasoningTokens: breakdown.reasoningTokens,
    otherInputTokens: breakdown.otherInputTokens,
    otherOutputTokens: breakdown.otherOutputTokens,
    totalTokens: breakdown.totalTokens,
  };
}

export function buildTokenSegments(tokens: TokenTotals): TokenSegment[] {
  const reasoning = Math.min(tokens.outputTokens, tokens.reasoningTokens);
  const nonReasoningOutput = Math.max(0, tokens.outputTokens - reasoning);
  const other = tokens.otherInputTokens + tokens.otherOutputTokens;
  const values: Record<TokenTone, number> = {
    uncached: tokens.uncachedInputTokens,
    cacheRead: tokens.cacheReadTokens,
    cacheWrite: tokens.cacheWriteTokens,
    output: nonReasoningOutput,
    reasoning,
    other,
  };
  const entries: ReadonlyArray<{ readonly id: TokenTone; readonly label: string }> =
    other > 0 ? [...TOKEN_TONES, { id: "other", label: "Otros" }] : TOKEN_TONES;
  const total = tokens.totalTokens;
  return entries.map((entry) => {
    const value = values[entry.id];
    return {
      id: entry.id,
      label: entry.label,
      tokens: value,
      share: total > 0 ? value / total : null,
      tone: entry.id,
    };
  });
}

/** Desglose de entrada para el panel de caché: cacheados vs no cacheados. */
export function buildCacheSegments(tokens: TokenTotals): TokenSegment[] {
  const inputTotal = tokens.uncachedInputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens;
  const entries = TOKEN_TONES.filter(
    (entry) => entry.id === "uncached" || entry.id === "cacheRead" || entry.id === "cacheWrite",
  );
  const values: Record<"uncached" | "cacheRead" | "cacheWrite", number> = {
    uncached: tokens.uncachedInputTokens,
    cacheRead: tokens.cacheReadTokens,
    cacheWrite: tokens.cacheWriteTokens,
  };
  return entries.map((entry) => {
    const tone = entry.id as "uncached" | "cacheRead" | "cacheWrite";
    const value = values[tone];
    return {
      id: tone,
      label: entry.label,
      tokens: value,
      share: inputTotal > 0 ? value / inputTotal : null,
      tone,
    };
  });
}

export interface LastTurnSummary {
  readonly providerTurnId: string | null;
  readonly model: string | null;
  readonly status: string | null;
  readonly usageStatus: "complete" | "partial" | "unavailable" | null;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly cacheCreationTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly totalTokens: number | null;
  readonly hasSubagents: boolean;
  readonly localCommand: boolean;
  readonly source: "turnTokenUsage" | "tokenUsage" | null;
  readonly updatedAt: number | null;
}

export interface ThreadCostsView {
  readonly contextUsage: UsageSummaryView | null;
  readonly contextSummary: MetricsUsageSummary | null;
  readonly tokens: TokenTotals | null;
  readonly segments: readonly TokenSegment[];
  readonly reportedCost: CostView | null;
  readonly cacheHitRate: number | null;
  readonly cacheHitRatePct: number | null;
  readonly cacheWriteKnown: boolean;
  readonly thresholdTokens: number | null;
  readonly thresholdPct: number | null;
  readonly thresholdQuality: "measured" | "estimated" | null;
  readonly compactionNeeded: boolean | null;
  readonly compactionCount: number;
  readonly lastCompaction: CompactionView | null;
  readonly lastTurn: LastTurnSummary | null;
}

function selectLastTurn(steps: readonly StepView[]): LastTurnSummary | null {
  let last: StepView | null = null;
  for (const step of steps) {
    if (step.kind !== "provider_turn") continue;
    if (step.tokenUsage === null && step.turnTokenUsage === null) continue;
    last = step;
  }
  if (last === null) return null;
  const turn = last.turnTokenUsage;
  const provider = last.tokenUsage;
  const inputTokens = turn?.inputTokens ?? provider?.inputTokens ?? null;
  const outputTokens = turn?.outputTokens ?? provider?.outputTokens ?? null;
  const cachedInputTokens = turn?.cachedInputTokens ?? provider?.cachedInputTokens ?? null;
  const cacheCreationTokens = turn?.cacheCreationTokens ?? null;
  const reasoningTokens = turn?.reasoningTokens ?? provider?.reasoningOutputTokens ?? null;
  const totalTokens =
    inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null;
  const hasTurnTokens =
    turn !== null &&
    (turn.inputTokens !== null ||
      turn.outputTokens !== null ||
      turn.cachedInputTokens !== null ||
      turn.cacheCreationTokens !== null);
  return {
    providerTurnId: last.providerTurnId,
    model: last.model.model,
    status: last.status,
    usageStatus: turn?.usageStatus ?? null,
    inputTokens,
    outputTokens,
    cachedInputTokens,
    cacheCreationTokens,
    reasoningTokens,
    totalTokens,
    hasSubagents: turn?.hasSubagents ?? false,
    localCommand: turn?.localCommand ?? false,
    source: hasTurnTokens ? "turnTokenUsage" : provider !== null ? "tokenUsage" : null,
    updatedAt: provider?.updatedAt ?? last.completedAt ?? last.startedAt ?? null,
  };
}

export function buildThreadCostsView(projection: OrchestrationV2ThreadProjection): ThreadCostsView {
  const contextView = selectContextView(projection);
  const contextUsage = contextView.usage;
  const steps = selectSteps(projection);
  const lastTurn = selectLastTurn(steps);
  const cacheCreationTokens = lastTurn?.cacheCreationTokens ?? null;
  const cacheWriteKnown = cacheCreationTokens !== null;

  let contextSummary: MetricsUsageSummary | null = null;
  if (contextUsage !== null) {
    contextSummary = summarizeUsage({
      usedTokens: contextUsage.usedTokens,
      maxTokens: contextUsage.maxTokens ?? undefined,
      inputTokens: contextUsage.inputTokens ?? undefined,
      cachedInputTokens: contextUsage.cachedInputTokens ?? undefined,
      cacheCreationTokens: cacheCreationTokens ?? undefined,
      outputTokens: contextUsage.outputTokens ?? undefined,
      reasoningOutputTokens: contextUsage.reasoningOutputTokens ?? undefined,
      autoCompactThreshold: contextUsage.autoCompactThreshold ?? undefined,
      compactsAutomatically: contextUsage.compactsAutomatically,
      cost: contextUsage.cost,
      usageStatus: lastTurn?.usageStatus ?? undefined,
      hasSubagents: lastTurn?.hasSubagents ?? false,
      localCommand: lastTurn?.localCommand ?? false,
    });
  }

  const tokens = contextSummary === null ? null : breakdownToTokenTotals(contextSummary.breakdown);
  const segments = tokens === null ? [] : buildTokenSegments(tokens);

  const explicitThreshold =
    contextUsage !== null &&
    contextUsage.autoCompactThreshold !== null &&
    contextUsage.autoCompactThreshold > 0
      ? contextUsage.autoCompactThreshold
      : null;
  const compactsAutomatically = contextUsage?.compactsAutomatically ?? false;
  let thresholdTokens: number | null = null;
  let thresholdPct: number | null = null;
  let thresholdQuality: "measured" | "estimated" | null = null;
  if (explicitThreshold !== null) {
    thresholdTokens = explicitThreshold;
    thresholdPct = contextSummary?.context.compactThresholdPct ?? null;
    thresholdQuality = "measured";
  } else if (
    compactsAutomatically &&
    contextSummary !== null &&
    contextSummary.context.compactThresholdTokens !== null
  ) {
    thresholdTokens = contextSummary.context.compactThresholdTokens;
    thresholdPct = contextSummary.context.compactThresholdPct;
    thresholdQuality = "estimated";
  }
  const compactionNeeded =
    thresholdTokens !== null && contextSummary !== null
      ? contextSummary.context.compactionNeeded
      : null;

  const compactionCount = projection.turnItems.filter((item) => item.type === "compaction").length;

  return {
    contextUsage,
    contextSummary,
    tokens,
    segments,
    reportedCost: contextUsage?.cost ?? null,
    cacheHitRate: contextSummary?.cacheHitRate ?? null,
    cacheHitRatePct: contextSummary?.cacheHitRatePct ?? null,
    cacheWriteKnown,
    thresholdTokens,
    thresholdPct,
    thresholdQuality,
    compactionNeeded,
    compactionCount,
    lastCompaction: contextView.lastCompaction,
    lastTurn,
  };
}

export type UsageCostQuality = "reported" | "priced" | "unpriced" | "mixed";

export function costQualityLabel(quality: UsageCostQuality): string {
  switch (quality) {
    case "reported":
      return "Reportado por el proveedor";
    case "priced":
      return "Estimado con precios de modelo";
    case "unpriced":
      return "Sin precio configurado";
    case "mixed":
      return "Mixto: reportado y estimado";
  }
}

export interface UsageTotals {
  readonly tokens: TokenTotals;
  readonly costUsd: number;
  readonly cacheSavingsUsd: number;
  readonly records: number;
  readonly unpricedRecords: number;
  readonly unpricedTokens: number;
}

export interface UsageRowTotals extends UsageTotals {
  readonly costQuality: UsageCostQuality;
  readonly cacheHitRate: number | null;
  readonly cacheHitRatePct: number | null;
}

export interface ProviderUsageRow extends UsageRowTotals {
  readonly provider: UsageProviderKind;
}

export interface ModelUsageRow extends UsageRowTotals {
  readonly provider: UsageProviderKind;
  readonly model: string;
}

export interface DayUsageRow extends UsageRowTotals {
  readonly day: string;
}

export interface HistoricalUsageView {
  readonly sinceDay: string;
  readonly untilDay: string;
  readonly timeZone: string;
  readonly bucketCount: number;
  readonly totals: UsageRowTotals;
  readonly byProvider: readonly ProviderUsageRow[];
  readonly byModel: readonly ModelUsageRow[];
  readonly byDay: readonly DayUsageRow[];
  readonly pricingStatus: UsageSummary["pricing"]["status"];
  readonly pricingSource: string;
  readonly partialSourceCount: number;
  readonly failedSourceCount: number;
}

interface TotalsAccumulator {
  tokens: {
    uncachedInputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    outputTokens: number;
    reasoningTokens: number;
    otherInputTokens: number;
    otherOutputTokens: number;
    totalTokens: number;
  };
  costUsd: number;
  cacheSavingsUsd: number;
  records: number;
  unpricedRecords: number;
  unpricedTokens: number;
  hasReported: boolean;
  hasPriced: boolean;
  hasUnpriced: boolean;
}

function createAccumulator(): TotalsAccumulator {
  return {
    tokens: {
      uncachedInputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      otherInputTokens: 0,
      otherOutputTokens: 0,
      totalTokens: 0,
    },
    costUsd: 0,
    cacheSavingsUsd: 0,
    records: 0,
    unpricedRecords: 0,
    unpricedTokens: 0,
    hasReported: false,
    hasPriced: false,
    hasUnpriced: false,
  };
}

function safeNumber(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function addBucket(accumulator: TotalsAccumulator, bucket: UsageBucket): void {
  const totals = bucket.totals;
  const bucketTokens =
    totals.uncachedInputTokens +
    totals.cachedInputTokens +
    totals.cacheCreationTokens +
    totals.outputTokens;
  accumulator.tokens.uncachedInputTokens += totals.uncachedInputTokens;
  accumulator.tokens.cacheReadTokens += totals.cachedInputTokens;
  accumulator.tokens.cacheWriteTokens += totals.cacheCreationTokens;
  accumulator.tokens.outputTokens += totals.outputTokens;
  accumulator.tokens.reasoningTokens += totals.reasoningTokens;
  accumulator.tokens.totalTokens += bucketTokens;
  accumulator.costUsd += safeNumber(bucket.costUsd);
  accumulator.cacheSavingsUsd += safeNumber(bucket.cacheSavingsUsd);
  accumulator.records += bucket.records;
  accumulator.unpricedRecords += bucket.unpricedRecords;
  const fallbackUnpriced =
    bucket.costSource === "unpriced"
      ? bucketTokens
      : bucket.records > 0
        ? Math.round((bucketTokens * bucket.unpricedRecords) / bucket.records)
        : 0;
  const unpricedTokens = bucket.unpricedTokens ?? fallbackUnpriced;
  accumulator.unpricedTokens += Math.min(bucketTokens, Math.max(0, safeNumber(unpricedTokens)));
  if (bucket.costSource === "providerReported") accumulator.hasReported = true;
  else if (bucket.costSource === "modelPriced") accumulator.hasPriced = true;
  else accumulator.hasUnpriced = true;
}

function costQualityOf(accumulator: TotalsAccumulator): UsageCostQuality {
  if (accumulator.hasReported && !accumulator.hasPriced && !accumulator.hasUnpriced) {
    return "reported";
  }
  if (accumulator.hasPriced && !accumulator.hasReported && !accumulator.hasUnpriced) {
    return "priced";
  }
  if (accumulator.hasUnpriced && !accumulator.hasReported && !accumulator.hasPriced) {
    return "unpriced";
  }
  return "mixed";
}

function finalizeRow(accumulator: TotalsAccumulator): UsageRowTotals {
  const tokens: TokenTotals = { ...accumulator.tokens };
  const cacheHitRate = computeCacheHitRate(tokens);
  return {
    tokens,
    costUsd: accumulator.costUsd,
    cacheSavingsUsd: accumulator.cacheSavingsUsd,
    records: accumulator.records,
    unpricedRecords: accumulator.unpricedRecords,
    unpricedTokens: accumulator.unpricedTokens,
    costQuality: costQualityOf(accumulator),
    cacheHitRate,
    cacheHitRatePct: cacheHitRate === null ? null : cacheHitRate * 100,
  };
}

function emptyHistorical(summary: UsageSummary): HistoricalUsageView {
  const zero = createAccumulator();
  const row = finalizeRow(zero);
  return {
    sinceDay: summary.sinceDay,
    untilDay: summary.untilDay,
    timeZone: summary.timeZone,
    bucketCount: 0,
    totals: { ...row, costQuality: "unpriced" },
    byProvider: [],
    byModel: [],
    byDay: [],
    pricingStatus: summary.pricing.status,
    pricingSource: summary.pricing.source,
    partialSourceCount: summary.sources.filter((source) => source.status === "partial").length,
    failedSourceCount: summary.sources.filter((source) => source.status === "failed").length,
  };
}

export function normalizeUsageSummary(summary: UsageSummary): HistoricalUsageView {
  if (summary.buckets.length === 0) return emptyHistorical(summary);

  const total = createAccumulator();
  const providers = new Map<UsageProviderKind, TotalsAccumulator>();
  const models = new Map<
    string,
    { provider: UsageProviderKind; model: string; totals: TotalsAccumulator }
  >();
  const days = new Map<string, TotalsAccumulator>();

  for (const bucket of summary.buckets) {
    addBucket(total, bucket);

    let providerAccumulator = providers.get(bucket.provider);
    if (providerAccumulator === undefined) {
      providerAccumulator = createAccumulator();
      providers.set(bucket.provider, providerAccumulator);
    }
    addBucket(providerAccumulator, bucket);

    const modelKey = `${bucket.provider}::${bucket.model}`;
    let modelEntry = models.get(modelKey);
    if (modelEntry === undefined) {
      modelEntry = { provider: bucket.provider, model: bucket.model, totals: createAccumulator() };
      models.set(modelKey, modelEntry);
    }
    addBucket(modelEntry.totals, bucket);

    const day = String(bucket.day);
    let dayAccumulator = days.get(day);
    if (dayAccumulator === undefined) {
      dayAccumulator = createAccumulator();
      days.set(day, dayAccumulator);
    }
    addBucket(dayAccumulator, bucket);
  }

  const byProvider: ProviderUsageRow[] = [...providers.entries()]
    .map(([provider, accumulator]) => ({ provider, ...finalizeRow(accumulator) }))
    .sort(
      (left, right) =>
        right.costUsd - left.costUsd || right.tokens.totalTokens - left.tokens.totalTokens,
    );

  const byModel: ModelUsageRow[] = [...models.values()]
    .map((entry) => ({
      provider: entry.provider,
      model: entry.model,
      ...finalizeRow(entry.totals),
    }))
    .sort(
      (left, right) =>
        right.costUsd - left.costUsd || right.tokens.totalTokens - left.tokens.totalTokens,
    );

  const byDay: DayUsageRow[] = [...days.entries()]
    .map(([day, accumulator]) => ({ day, ...finalizeRow(accumulator) }))
    .sort((left, right) => left.day.localeCompare(right.day));

  return {
    sinceDay: summary.sinceDay,
    untilDay: summary.untilDay,
    timeZone: summary.timeZone,
    bucketCount: summary.buckets.length,
    totals: finalizeRow(total),
    byProvider,
    byModel,
    byDay,
    pricingStatus: summary.pricing.status,
    pricingSource: summary.pricing.source,
    partialSourceCount: summary.sources.filter((source) => source.status === "partial").length,
    failedSourceCount: summary.sources.filter((source) => source.status === "failed").length,
  };
}
