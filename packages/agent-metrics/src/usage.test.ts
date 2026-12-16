import type { ThreadTokenUsageSnapshot, TurnTokenUsage } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { summarizeUsage } from "./usage.ts";

describe("summarizeUsage", () => {
  it("summarizes a contract ThreadTokenUsageSnapshot", () => {
    const snapshot: ThreadTokenUsageSnapshot = {
      usedTokens: 60_000,
      maxTokens: 200_000,
      inputTokens: 100_000,
      cachedInputTokens: 80_000,
      outputTokens: 5_000,
      reasoningOutputTokens: 1_000,
      autoCompactThreshold: 180_000,
      compactsAutomatically: true,
      cost: { amount: 1.25, currency: "USD" },
    };

    const summary = summarizeUsage(snapshot);
    expect(summary.breakdown).toEqual({
      uncachedInputTokens: 20_000,
      cacheReadTokens: 80_000,
      cacheWriteTokens: 0,
      totalInputTokens: 100_000,
      outputTokens: 5_000,
      reasoningTokens: 1_000,
      nonReasoningOutputTokens: 4_000,
      totalTokens: 105_000,
    });
    expect(summary.cacheHitRate).toBeCloseTo(0.8, 10);
    expect(summary.cacheHitRatePct).toBeCloseTo(80, 10);
    expect(summary.costUsd).toBe(1.25);
    expect(summary.costSource).toBe("reported");
    expect(summary.currency).toBe("USD");
    expect(summary.cacheSavingsUsd).toBeNull();
    expect(summary.cacheSavingsSource).toBe("none");
    expect(summary.usageStatus).toBe("unknown");
    expect(summary.context).toEqual({
      usedTokens: 60_000,
      limitTokens: 200_000,
      remainingTokens: 140_000,
      usedPct: 30,
      compactThresholdTokens: 180_000,
      compactThresholdPct: 90,
      compactionNeeded: false,
      compactsAutomatically: true,
    });
  });

  it("handles a contract TurnTokenUsage with cache writes", () => {
    const turn: TurnTokenUsage = {
      usageScope: "main_agent",
      usageStatus: "complete",
      inputTokens: 1_000,
      cachedInputTokens: 600,
      cacheCreationTokens: 200,
      outputTokens: 300,
      reasoningTokens: 100,
      hasSubagents: true,
      models: ["claude-sonnet-4"],
    };
    const summary = summarizeUsage(turn);
    expect(summary.breakdown.uncachedInputTokens).toBe(200);
    expect(summary.breakdown.cacheReadTokens).toBe(600);
    expect(summary.breakdown.cacheWriteTokens).toBe(200);
    expect(summary.breakdown.totalInputTokens).toBe(1_000);
    expect(summary.breakdown.reasoningTokens).toBe(100);
    expect(summary.breakdown.nonReasoningOutputTokens).toBe(200);
    expect(summary.breakdown.totalTokens).toBe(1_300);
    expect(summary.cacheHitRate).toBeCloseTo(600 / 800, 10);
    expect(summary.cacheHitRatePct).toBeCloseTo(75, 10);
    expect(summary.usageStatus).toBe("complete");
    expect(summary.hasSubagents).toBe(true);
    expect(summary.context.usedTokens).toBeNull();
    expect(summary.context.usedPct).toBeNull();
    expect(summary.context.compactionNeeded).toBeNull();
  });

  it("computes cost and cache savings from pricing", () => {
    const summary = summarizeUsage(
      {
        inputTokens: 1_000,
        cachedInputTokens: 600,
        cacheCreationTokens: 200,
        outputTokens: 300,
      },
      {
        pricing: {
          inputUsdPerMillion: 3,
          outputUsdPerMillion: 15,
          cacheReadUsdPerMillion: 0.3,
          cacheWriteUsdPerMillion: 3.75,
        },
      },
    );
    expect(summary.costSource).toBe("priced");
    expect(summary.costUsd).toBeCloseTo(0.00603, 10);
    expect(summary.cacheSavingsSource).toBe("priced");
    expect(summary.cacheSavingsUsd).toBeCloseTo(0.00162, 10);
    expect(summary.breakdown.uncachedInputTokens).toBe(200);
  });

  it("uses default cache pricing multipliers when cache rates are omitted", () => {
    const summary = summarizeUsage(
      { inputTokens: 1_000, cachedInputTokens: 500, outputTokens: 100 },
      { pricing: { inputUsdPerMillion: 4, outputUsdPerMillion: 10 } },
    );
    expect(summary.costUsd).toBeCloseTo((500 * 4 + 500 * 0.4 + 100 * 10) / 1_000_000, 12);
    expect(summary.cacheSavingsUsd).toBeCloseTo((500 * (4 - 0.4)) / 1_000_000, 12);
  });

  it("prefers precomputed cache savings and reported cost", () => {
    const summary = summarizeUsage(
      {
        inputTokens: 1_000,
        cachedInputTokens: 800,
        outputTokens: 100,
        cost: { amount: 0.5, currency: "EUR" },
        cacheSavingsUsd: 0.01,
      },
      {
        cacheSavingsUsd: 0.02,
        pricing: { inputUsdPerMillion: 100, outputUsdPerMillion: 100 },
      },
    );
    expect(summary.cacheSavingsUsd).toBe(0.02);
    expect(summary.cacheSavingsSource).toBe("given");
    expect(summary.costUsd).toBe(0.5);
    expect(summary.costSource).toBe("reported");
    expect(summary.currency).toBe("EUR");
  });

  it("reports unknown cost as null, never zero", () => {
    const summary = summarizeUsage({ inputTokens: 100, outputTokens: 0 });
    expect(summary.costUsd).toBeNull();
    expect(summary.costSource).toBe("none");
    expect(summary.cacheSavingsUsd).toBeNull();
    expect(summary.cacheHitRate).toBeNull();
    expect(summary.cacheHitRatePct).toBeNull();
  });

  it("supports input excluding cache and inconsistent cache fields", () => {
    const exclusive = summarizeUsage({
      inputTokens: 1_000,
      cachedInputTokens: 200,
      cacheCreationTokens: 100,
      inputIncludesCache: false,
    });
    expect(exclusive.breakdown.uncachedInputTokens).toBe(1_000);
    expect(exclusive.breakdown.totalInputTokens).toBe(1_300);
    expect(exclusive.cacheHitRate).toBeCloseTo(200 / 1_200, 10);

    const onlyCache = summarizeUsage({ cachedInputTokens: 400, cacheCreationTokens: 100 });
    expect(onlyCache.breakdown.totalInputTokens).toBe(500);
    expect(onlyCache.breakdown.uncachedInputTokens).toBe(0);
  });

  it("derives compaction threshold from maxTokens and margin", () => {
    const summary = summarizeUsage(
      { usedTokens: 190_000, maxTokens: 200_000 },
      { compactMarginRatio: 0.05 },
    );
    expect(summary.context.compactThresholdTokens).toBe(190_000);
    expect(summary.context.compactThresholdPct).toBe(95);
    expect(summary.context.compactionNeeded).toBe(true);
    expect(summary.context.remainingTokens).toBe(10_000);
    expect(summary.context.usedPct).toBe(95);

    const defaultMargin = summarizeUsage({ usedTokens: 185_000, maxTokens: 200_000 });
    expect(defaultMargin.context.compactThresholdTokens).toBe(180_000);
    expect(defaultMargin.context.compactionNeeded).toBe(true);
  });

  it("clamps context percentage and reasoning subset", () => {
    const summary = summarizeUsage({
      usedTokens: 300,
      maxTokens: 200,
      inputTokens: 10,
      outputTokens: 5,
      reasoningTokens: 50,
    });
    expect(summary.context.usedPct).toBe(100);
    expect(summary.context.remainingTokens).toBe(0);
    expect(summary.breakdown.reasoningTokens).toBe(5);
    expect(summary.breakdown.nonReasoningOutputTokens).toBe(0);
  });
});
