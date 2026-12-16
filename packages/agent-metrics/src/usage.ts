import type { TurnTokenUsage } from "@t3tools/contracts";
import { blendCalibrationFactor, normalizeCalibrationFactor } from "./tokens.ts";

export type UsageStatus = "complete" | "partial" | "unavailable" | "unknown";

export interface UsageSummaryInput {
  usedTokens?: number | undefined;
  maxTokens?: number | undefined;
  inputTokens?: number | undefined;
  cachedInputTokens?: number | undefined;
  cacheCreationTokens?: number | undefined;
  outputTokens?: number | undefined;
  reasoningTokens?: number | undefined;
  reasoningOutputTokens?: number | undefined;
  autoCompactThreshold?: number | undefined;
  compactsAutomatically?: boolean | undefined;
  cost?: { amount: number; currency: string } | null | undefined;
  usageStatus?: "complete" | "partial" | "unavailable" | undefined;
  hasSubagents?: boolean | undefined;
  localCommand?: boolean | undefined;
  cacheSavingsUsd?: number | undefined;
  inputIncludesCache?: boolean | undefined;
  otherUsage?:
    | { inputTokens?: number | undefined; outputTokens?: number | undefined }
    | null
    | undefined;
}

export interface TokenPricing {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  cacheReadUsdPerMillion?: number | undefined;
  cacheWriteUsdPerMillion?: number | undefined;
}

export interface SummarizeUsageOptions {
  pricing?: TokenPricing | undefined;
  cacheSavingsUsd?: number | undefined;
  compactMarginRatio?: number | undefined;
  inputIncludesCache?: boolean | undefined;
}

export interface UsageBreakdown {
  uncachedInputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  nonReasoningOutputTokens: number;
  otherInputTokens: number;
  otherOutputTokens: number;
  totalTokens: number;
}

export interface ContextUsageSummary {
  usedTokens: number | null;
  limitTokens: number | null;
  remainingTokens: number | null;
  usedPct: number | null;
  compactThresholdTokens: number | null;
  compactThresholdPct: number | null;
  compactionNeeded: boolean | null;
  compactsAutomatically: boolean | null;
}

export interface UsageSummary {
  breakdown: UsageBreakdown;
  cacheHitRate: number | null;
  cacheHitRatePct: number | null;
  cacheSavingsUsd: number | null;
  cacheSavingsSource: "given" | "priced" | "none";
  costUsd: number | null;
  costSource: "reported" | "priced" | "none";
  currency: string | null;
  context: ContextUsageSummary;
  usageStatus: UsageStatus;
  hasSubagents: boolean;
  localCommand: boolean;
}

function nonNegative(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) return 0;
  return value;
}

function finiteNonNegative(value: number | undefined): number | null {
  if (value === undefined || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function positive(value: number | undefined): number | null {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

export function summarizeUsage(
  input: UsageSummaryInput,
  options: SummarizeUsageOptions = {},
): UsageSummary {
  const cacheRead = nonNegative(input.cachedInputTokens);
  const cacheWrite = nonNegative(input.cacheCreationTokens);
  const inputIncludesCache = options.inputIncludesCache ?? input.inputIncludesCache ?? true;
  const explicitExtras = cacheRead + cacheWrite;
  const reportedInput = nonNegative(input.inputTokens);

  let uncachedInput: number;
  let totalInput: number;
  if (inputIncludesCache) {
    const baseInput = reportedInput > 0 || explicitExtras === 0 ? reportedInput : explicitExtras;
    uncachedInput = Math.max(0, baseInput - cacheRead - cacheWrite);
    totalInput = uncachedInput + cacheRead + cacheWrite;
  } else {
    uncachedInput = reportedInput;
    totalInput = uncachedInput + cacheRead + cacheWrite;
  }

  const outputTokens = nonNegative(input.outputTokens);
  const reasoningTokens = Math.min(
    outputTokens,
    nonNegative(input.reasoningTokens ?? input.reasoningOutputTokens),
  );
  const nonReasoningOutputTokens = Math.max(0, outputTokens - reasoningTokens);
  const otherInputTokens = nonNegative(input.otherUsage?.inputTokens);
  const otherOutputTokens = nonNegative(input.otherUsage?.outputTokens);
  const totalTokens = totalInput + outputTokens + otherInputTokens + otherOutputTokens;

  const cacheReported =
    input.cachedInputTokens !== undefined || input.cacheCreationTokens !== undefined;
  const hitDenominator = cacheRead + uncachedInput + cacheWrite;
  const cacheHitRate = cacheReported && hitDenominator > 0 ? cacheRead / hitDenominator : null;
  const cacheHitRatePct = cacheHitRate === null ? null : cacheHitRate * 100;

  const pricing = options.pricing;
  let pricedCostUsd: number | null = null;
  let pricedSavingsUsd: number | null = null;
  if (pricing !== undefined) {
    const inputPrice = nonNegative(pricing.inputUsdPerMillion);
    const outputPrice = nonNegative(pricing.outputUsdPerMillion);
    const cacheReadPrice = nonNegative(pricing.cacheReadUsdPerMillion ?? inputPrice * 0.1);
    const cacheWritePrice = nonNegative(pricing.cacheWriteUsdPerMillion ?? inputPrice * 1.25);
    pricedCostUsd =
      (uncachedInput * inputPrice +
        cacheRead * cacheReadPrice +
        cacheWrite * cacheWritePrice +
        outputTokens * outputPrice +
        otherInputTokens * inputPrice +
        otherOutputTokens * outputPrice) /
      1_000_000;
    pricedSavingsUsd = cacheReported
      ? (cacheRead * Math.max(0, inputPrice - cacheReadPrice)) / 1_000_000
      : null;
  }

  const reportedCost =
    input.cost !== undefined &&
    input.cost !== null &&
    Number.isFinite(input.cost.amount) &&
    input.cost.amount >= 0
      ? input.cost.amount
      : null;
  const costUsd = reportedCost ?? pricedCostUsd;
  const costSource =
    reportedCost !== null ? "reported" : pricedCostUsd !== null ? "priced" : "none";
  const currency =
    reportedCost !== null && input.cost !== undefined && input.cost !== null
      ? input.cost.currency
      : null;

  const givenSavings = finiteNonNegative(options.cacheSavingsUsd ?? input.cacheSavingsUsd);
  const cacheSavingsUsd = givenSavings ?? pricedSavingsUsd;
  const cacheSavingsSource =
    givenSavings !== null ? "given" : pricedSavingsUsd !== null ? "priced" : "none";

  const usedTokens = finiteNonNegative(input.usedTokens);
  const limitTokens = positive(input.maxTokens);
  const usedPct =
    usedTokens !== null && limitTokens !== null
      ? Math.min(100, Math.max(0, (usedTokens / limitTokens) * 100))
      : null;
  const remainingTokens =
    usedTokens !== null && limitTokens !== null ? Math.max(0, limitTokens - usedTokens) : null;
  const margin = Math.min(
    0.9,
    Math.max(
      0,
      Number.isFinite(options.compactMarginRatio) ? (options.compactMarginRatio ?? 0.1) : 0.1,
    ),
  );
  const explicitThreshold = positive(input.autoCompactThreshold);
  const compactThresholdTokens =
    explicitThreshold ?? (limitTokens !== null ? Math.round(limitTokens * (1 - margin)) : null);
  const compactThresholdPct =
    compactThresholdTokens !== null && limitTokens !== null
      ? Math.min(100, Math.max(0, (compactThresholdTokens / limitTokens) * 100))
      : null;
  const compactionNeeded =
    usedTokens !== null && compactThresholdTokens !== null
      ? usedTokens >= compactThresholdTokens
      : null;

  return {
    breakdown: {
      uncachedInputTokens: uncachedInput,
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
      totalInputTokens: totalInput,
      outputTokens,
      reasoningTokens,
      nonReasoningOutputTokens,
      otherInputTokens,
      otherOutputTokens,
      totalTokens,
    },
    cacheHitRate,
    cacheHitRatePct,
    cacheSavingsUsd,
    cacheSavingsSource,
    costUsd,
    costSource,
    currency,
    context: {
      usedTokens,
      limitTokens,
      remainingTokens,
      usedPct,
      compactThresholdTokens,
      compactThresholdPct,
      compactionNeeded,
      compactsAutomatically:
        input.compactsAutomatically === undefined ? null : input.compactsAutomatically,
    },
    usageStatus: input.usageStatus ?? "unknown",
    hasSubagents: input.hasSubagents === true,
    localCommand: input.localCommand === true,
  };
}

export interface TurnUsageCalibrationOptions {
  includeOther?: boolean | undefined;
  alpha?: number | undefined;
}

export function turnUsageTokens(usage: TurnTokenUsage): {
  inputTokens: number;
  outputTokens: number;
  otherInputTokens: number;
  otherOutputTokens: number;
  totalTokens: number;
} {
  const inputTokens = nonNegative(usage.inputTokens);
  const outputTokens = nonNegative(usage.outputTokens);
  const otherInputTokens = nonNegative(usage.otherUsage?.inputTokens);
  const otherOutputTokens = nonNegative(usage.otherUsage?.outputTokens);
  return {
    inputTokens,
    outputTokens,
    otherInputTokens,
    otherOutputTokens,
    totalTokens: inputTokens + outputTokens + otherInputTokens + otherOutputTokens,
  };
}

export function calibrateFromTurnUsage(
  previousFactor: number | undefined,
  estimatedTokens: number,
  usage: TurnTokenUsage,
  options: TurnUsageCalibrationOptions = {},
): number {
  if (
    typeof usage.outputTokens !== "number" ||
    !Number.isFinite(usage.outputTokens) ||
    usage.outputTokens < 0
  ) {
    return normalizeCalibrationFactor(previousFactor);
  }
  const actualOutput =
    usage.outputTokens +
    (options.includeOther === true ? nonNegative(usage.otherUsage?.outputTokens) : 0);
  return blendCalibrationFactor(previousFactor, estimatedTokens, actualOutput, options.alpha);
}
