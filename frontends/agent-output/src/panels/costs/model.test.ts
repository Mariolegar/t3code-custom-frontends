import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import { UsageSummary } from "@t3tools/contracts";

import { demoProjection } from "../../data/fixtures.ts";
import {
  breakdownToTokenTotals,
  buildCacheSegments,
  buildThreadCostsView,
  buildTokenSegments,
  computeCacheHitRate,
  costQualityLabel,
  makeUsageWindow,
  normalizeUsageSummary,
} from "./model.ts";
import { formatTokens, formatUsageCost, formatUsd } from "./format.ts";

const decodeUsageSummary = Schema.decodeUnknownSync(UsageSummary);

function bucket(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    day: "2026-06-20",
    provider: "claude",
    model: "claude-sonnet-4-5",
    sourcePath: "/tmp/usage.jsonl",
    totals: {
      uncachedInputTokens: 1000,
      cachedInputTokens: 500,
      cacheCreationTokens: 100,
      outputTokens: 200,
      reasoningTokens: 50,
    },
    costUsd: 1.2,
    cacheSavingsUsd: 0.3,
    costSource: "providerReported",
    records: 5,
    unpricedRecords: 0,
    sessions: 2,
    ...overrides,
  };
}

function summarize(rawBuckets: ReadonlyArray<Record<string, unknown>>) {
  return decodeUsageSummary({
    contractVersion: 6,
    readAt: "2026-06-20T12:00:00.000Z",
    timeZone: "UTC",
    sinceDay: "2026-06-14",
    untilDay: "2026-06-20",
    buckets: rawBuckets,
    sources: [
      {
        fingerprint: {
          hostId: "host",
          provider: "claude",
          resolvedHomePath: "/home/demo",
          volumeId: "1:2",
        },
        status: "ok",
        scannedFiles: 3,
        skippedFiles: 0,
        malformedRecords: 0,
        distinctSessions: 2,
        message: null,
      },
    ],
    pricing: {
      status: "fresh",
      source: "litellm",
      fetchedAt: "2026-06-20T00:00:00.000Z",
      knownModels: 10,
    },
    scanDurationMs: 12,
  });
}

describe("periodo de uso", () => {
  const now = new Date("2026-06-20T12:00:00.000Z");

  it("calcula hoy, semana y mes con días calendario", () => {
    const today = makeUsageWindow("today", now, "UTC");
    expect(today).toMatchObject({
      sinceDay: "2026-06-20",
      untilDay: "2026-06-20",
      timeZone: "UTC",
      resolution: "day",
    });

    const week = makeUsageWindow("week", now, "UTC");
    expect(week.sinceDay).toBe("2026-06-14");
    expect(week.untilDay).toBe("2026-06-20");

    const month = makeUsageWindow("month", now, "UTC");
    expect(month.sinceDay).toBe("2026-05-22");
    expect(month.untilDay).toBe("2026-06-20");
  });

  it("cruza el fin de mes sin saltos por husos", () => {
    const window = makeUsageWindow("week", new Date("2026-03-01T12:00:00.000Z"), "UTC");
    expect(window.sinceDay).toBe("2026-02-23");
    expect(window.untilDay).toBe("2026-03-01");
  });
});

describe("fórmulas de caché y composición", () => {
  it("cuenta cacheWrite en el denominador del acierto", () => {
    expect(
      computeCacheHitRate({
        uncachedInputTokens: 200,
        cacheReadTokens: 700,
        cacheWriteTokens: 100,
      }),
    ).toBeCloseTo(0.7);
    expect(
      computeCacheHitRate({ uncachedInputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }),
    ).toBeNull();
  });

  it("separa razonamiento de la salida sin duplicar tokens", () => {
    const tokens = breakdownToTokenTotals({
      uncachedInputTokens: 100,
      cacheReadTokens: 50,
      cacheWriteTokens: 25,
      outputTokens: 30,
      reasoningTokens: 10,
      otherInputTokens: 0,
      otherOutputTokens: 0,
      totalTokens: 205,
    });
    const segments = buildTokenSegments(tokens);
    const byId = new Map(segments.map((segment) => [segment.id, segment]));
    expect(byId.get("output")?.tokens).toBe(20);
    expect(byId.get("reasoning")?.tokens).toBe(10);
    const sum = segments.reduce((acc, segment) => acc + segment.tokens, 0);
    expect(sum).toBe(205);
    expect(segments.reduce((acc, segment) => acc + (segment.share ?? 0), 0)).toBeCloseTo(1);
  });

  it("reparte la entrada entre cacheados y no cacheados", () => {
    const tokens = breakdownToTokenTotals({
      uncachedInputTokens: 300,
      cacheReadTokens: 600,
      cacheWriteTokens: 100,
      outputTokens: 400,
      reasoningTokens: 100,
      otherInputTokens: 0,
      otherOutputTokens: 0,
      totalTokens: 1400,
    });
    const segments = buildCacheSegments(tokens);
    expect(segments.map((segment) => segment.id)).toEqual(["uncached", "cacheRead", "cacheWrite"]);
    expect(segments.map((segment) => segment.share)).toEqual([0.3, 0.6, 0.1]);
  });
});

describe("normalizeUsageSummary", () => {
  const summary = summarize([
    bucket({ day: "2026-06-19" }),
    bucket({
      day: "2026-06-20",
      provider: "codex",
      model: "gpt-5",
      totals: {
        uncachedInputTokens: 2000,
        cachedInputTokens: 800,
        cacheCreationTokens: 200,
        outputTokens: 400,
        reasoningTokens: 100,
      },
      costUsd: 0.8,
      cacheSavingsUsd: 0.2,
      costSource: "modelPriced",
      records: 3,
    }),
    bucket({
      day: "2026-06-20",
      provider: "codex",
      model: "gpt-5-mini",
      totals: {
        uncachedInputTokens: 100,
        cachedInputTokens: 0,
        cacheCreationTokens: 0,
        outputTokens: 50,
        reasoningTokens: 0,
      },
      costUsd: 0,
      cacheSavingsUsd: 0,
      costSource: "unpriced",
      records: 2,
      unpricedRecords: 2,
    }),
  ]);

  it("agrega totales, proveedores, modelos y días desde buckets", () => {
    const view = normalizeUsageSummary(summary);
    expect(view.bucketCount).toBe(3);
    expect(view.totals.tokens).toMatchObject({
      uncachedInputTokens: 3100,
      cacheReadTokens: 1300,
      cacheWriteTokens: 300,
      outputTokens: 650,
      reasoningTokens: 150,
      totalTokens: 5350,
    });
    expect(view.totals.costUsd).toBeCloseTo(2);
    expect(view.totals.cacheSavingsUsd).toBeCloseTo(0.5);
    expect(view.totals.cacheHitRate).toBeCloseTo(1300 / 4700);
    expect(view.totals.cacheHitRatePct).toBeCloseTo((1300 / 4700) * 100);
    expect(view.totals.costQuality).toBe("mixed");
    expect(view.totals.records).toBe(10);
    expect(view.totals.unpricedRecords).toBe(2);
    expect(view.totals.unpricedTokens).toBe(150);

    expect(view.byProvider.map((row) => row.provider)).toEqual(["claude", "codex"]);
    const codex = view.byProvider.find((row) => row.provider === "codex");
    expect(codex?.tokens.totalTokens).toBe(3550);
    expect(codex?.costUsd).toBeCloseTo(0.8);
    expect(codex?.costQuality).toBe("mixed");

    expect(view.byModel).toHaveLength(3);
    expect(view.byModel[0]?.model).toBe("claude-sonnet-4-5");
    expect(view.byModel.map((row) => row.model)).toContain("gpt-5-mini");
    expect(view.byDay.map((row) => row.day)).toEqual(["2026-06-19", "2026-06-20"]);
    expect(view.byDay[1]?.tokens.totalTokens).toBe(3550);
    expect(view.pricingStatus).toBe("fresh");
    expect(view.pricingSource).toBe("litellm");
  });

  it("marca unpriced cuando ningún bucket tiene precio", () => {
    const unpriced = summarize([
      bucket({
        costUsd: 0,
        cacheSavingsUsd: 0,
        costSource: "unpriced",
        records: 2,
        unpricedRecords: 2,
      }),
    ]);
    const view = normalizeUsageSummary(unpriced);
    expect(view.totals.costQuality).toBe("unpriced");
    expect(view.totals.unpricedTokens).toBe(1800);
    expect(costQualityLabel(view.totals.costQuality)).toBe("Sin precio configurado");
  });

  it("devuelve un histórico vacío honesto", () => {
    const view = normalizeUsageSummary(summarize([]));
    expect(view.bucketCount).toBe(0);
    expect(view.totals.costQuality).toBe("unpriced");
    expect(view.byProvider).toEqual([]);
    expect(view.byModel).toEqual([]);
    expect(view.byDay).toEqual([]);
  });
});

describe("buildThreadCostsView", () => {
  it("lee contexto, costo reportado, caché y compactación de la proyección demo", () => {
    const view = buildThreadCostsView(demoProjection);
    expect(view.contextUsage?.usedTokens).toBe(68_400);
    expect(view.reportedCost).toEqual({ amount: 1.27, currency: "USD" });
    expect(view.thresholdTokens).toBe(96_000);
    expect(view.thresholdPct).toBeCloseTo(75);
    expect(view.thresholdQuality).toBe("measured");
    expect(view.compactionNeeded).toBe(false);
    expect(view.compactionCount).toBe(1);
    expect(view.lastCompaction?.tokensSaved).toBe(64_000);
    expect(view.cacheWriteKnown).toBe(true);
    expect(view.tokens?.cacheWriteTokens).toBe(2_000);
    expect(view.cacheHitRatePct).toBeCloseTo((12_000 / 61_000) * 100);
    expect(view.lastTurn).toMatchObject({
      providerTurnId: "pturn-pulso-demo-2",
      model: "gpt-5.4",
      usageStatus: "partial",
      inputTokens: 61_000,
      outputTokens: 7_400,
      cachedInputTokens: 12_000,
      cacheCreationTokens: 2_000,
      totalTokens: 68_400,
      hasSubagents: true,
      source: "turnTokenUsage",
    });
  });

  it("devuelve contexto null cuando el proveedor no reporta contextUsage", () => {
    const projection = {
      ...demoProjection,
      providerThreads: demoProjection.providerThreads.map((thread) => {
        const { contextUsage: _contextUsage, ...rest } = thread;
        return rest;
      }),
    };
    const view = buildThreadCostsView(projection);
    expect(view.contextUsage).toBeNull();
    expect(view.contextSummary).toBeNull();
    expect(view.tokens).toBeNull();
    expect(view.segments).toEqual([]);
    expect(view.cacheHitRate).toBeNull();
    expect(view.thresholdTokens).toBeNull();
    expect(view.reportedCost).toBeNull();
    expect(view.lastTurn).not.toBeNull();
  });
});

describe("formato de costo", () => {
  it("marca estimados y no inventa costo sin precio", () => {
    expect(formatUsd(1.27)).toBe("$1.27");
    expect(formatUsageCost(1.27, "reported")).toBe("$1.27");
    expect(formatUsageCost(1.27, "priced")).toBe("~$1.27");
    expect(formatUsageCost(0, "unpriced")).toBe("—");
    expect(formatTokens(68_400)).toBe("68.4K");
    expect(formatTokens(null)).toBe("—");
  });
});
