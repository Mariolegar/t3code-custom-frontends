import {
  estimateRawBaseTokens,
  inferModelFamily,
  tokenEstimateFactor,
  type EstimateTokensHint,
  type ModelFamily,
} from "./tokens.ts";

export type MeterTokenQuality = "estimated" | "measured" | "mixed";

export interface MeterTrackerOptions {
  windowSec?: number | undefined;
  bucketMs?: number | undefined;
  decayTauSec?: number | undefined;
  quietSec?: number | undefined;
  estimateHint?: EstimateTokensHint | undefined;
}

export interface IngestTextDeltaInput {
  modelKey: string;
  text: string;
  at: number;
  label?: string | undefined;
  family?: ModelFamily | undefined;
  hint?: EstimateTokensHint | undefined;
}

export interface IngestTokenDeltaInput {
  modelKey: string;
  tokens: number;
  at: number;
  label?: string | undefined;
  family?: ModelFamily | undefined;
  source?: string | undefined;
  quality?: "measured" | "estimated" | undefined;
  kind?: "measured" | "estimated" | undefined;
  hint?: EstimateTokensHint | undefined;
}

export interface MeterPoint {
  t: number;
  rate: number;
  measuredRate: number;
  quality: MeterTokenQuality;
  kind: MeterTokenQuality;
}

export interface ModelMeterSnapshot {
  modelKey: string;
  label?: string | undefined;
  family: ModelFamily;
  currentTokPerSec: number;
  peakTokPerSec: number;
  peakMeasuredTokPerSec: number;
  peakAt: number | null;
  tokensInWindow: number;
  points: readonly MeterPoint[];
  lastEventAt: number | null;
  lastSource: string | null;
  quality: MeterTokenQuality;
  kind: MeterTokenQuality;
  estimated: boolean;
}

export interface MeterSnapshot {
  at: number;
  windowSec: number;
  bucketMs: number;
  bucketCount: number;
  models: readonly ModelMeterSnapshot[];
  totalTokensWindow: number;
  totalCurrentTokPerSec: number;
  totalPeakTokPerSec: number;
  totalPeakAt: number | null;
  totalPoints: readonly MeterPoint[];
  quality: MeterTokenQuality;
  kind: MeterTokenQuality;
  estimated: boolean;
}

export interface MeterTracker {
  ingestTextDelta(input: IngestTextDeltaInput): number;
  ingestTokenDelta(input: IngestTokenDeltaInput): number;
  tick(now: number): MeterSnapshot;
  snapshot(now: number): MeterSnapshot;
  reset(): void;
}

interface Bucket {
  estimatedTokens: number;
  measuredTokens: number;
  lastAt: number;
}

interface SeriesState {
  modelKey: string;
  label?: string | undefined;
  family: ModelFamily;
  buckets: Map<number, Bucket>;
  lastEventAt: number | null;
  lastSource: string | null;
  pendingTail: string;
  committedBaseTokens: number;
  rawTokens: number;
  factor: number | null;
}

const OPEN_SEGMENT_REGEX = /[\p{L}\p{N}_]+$/u;

function splitOpenSegment(text: string): { closed: string; tail: string } {
  const match = OPEN_SEGMENT_REGEX.exec(text);
  if (match === null || match.index === undefined) return { closed: text, tail: "" };
  return { closed: text.slice(0, match.index), tail: text.slice(match.index) };
}

function qualityOf(estimated: number, measured: number): MeterTokenQuality {
  if (estimated > 0 && measured > 0) return "mixed";
  if (measured > 0) return "measured";
  return "estimated";
}

function positiveOption(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a finite number greater than 0`);
  }
  return value;
}

function nonNegativeOption(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite number greater than or equal to 0`);
  }
  return value;
}

export function createMeterTracker(options: MeterTrackerOptions = {}): MeterTracker {
  const windowSec = positiveOption(options.windowSec, 60, "windowSec");
  const bucketMs = positiveOption(options.bucketMs, 250, "bucketMs");
  const decayTauSec = positiveOption(options.decayTauSec, 2.5, "decayTauSec");
  const quietSec = nonNegativeOption(options.quietSec, 3, "quietSec");
  const rawBucketCount = (windowSec * 1000) / bucketMs;
  const bucketCount = Math.round(rawBucketCount);
  if (bucketCount < 1 || Math.abs(rawBucketCount - bucketCount) > 1e-9) {
    throw new RangeError("windowSec * 1000 must be an integer multiple of bucketMs");
  }
  const bucketSec = bucketMs / 1000;
  const quietMs = quietSec * 1000;
  const seriesMap = new Map<string, SeriesState>();

  const prune = (now: number) => {
    const currentBucket = Math.floor(now / bucketMs);
    const firstRetained = currentBucket - bucketCount + 1;
    for (const series of seriesMap.values()) {
      for (const index of series.buckets.keys()) {
        if (index < firstRetained) series.buckets.delete(index);
      }
    }
  };

  const snapshot = (now: number): MeterSnapshot => {
    prune(now);
    const currentBucket = Math.floor(now / bucketMs);
    const firstBucket = currentBucket - bucketCount + 1;
    const totalRates = new Array<number>(bucketCount).fill(0);
    const totalMeasuredRates = new Array<number>(bucketCount).fill(0);
    const totalEstimatedTokens = new Array<number>(bucketCount).fill(0);
    const totalMeasuredTokens = new Array<number>(bucketCount).fill(0);
    const models: ModelMeterSnapshot[] = [];
    let totalTokensWindow = 0;
    let totalEstimatedWindow = 0;
    let totalMeasuredWindow = 0;
    let totalCurrentTokPerSec = 0;

    for (const series of seriesMap.values()) {
      const points: MeterPoint[] = [];
      let previousSmooth = 0;
      let lastEventAtForQuiet: number | null = null;
      let tokensInWindow = 0;
      let estimatedInWindow = 0;
      let measuredInWindow = 0;
      let peakTokPerSec = 0;
      let peakMeasuredTokPerSec = 0;
      let peakAt: number | null = null;

      for (let offset = 0; offset < bucketCount; offset += 1) {
        const bucketIndex = firstBucket + offset;
        const t = bucketIndex * bucketMs;
        const bucket = series.buckets.get(bucketIndex);
        const estimatedTokens = bucket?.estimatedTokens ?? 0;
        const measuredTokens = bucket?.measuredTokens ?? 0;
        const tokens = estimatedTokens + measuredTokens;
        if (bucket !== undefined && tokens > 0) {
          lastEventAtForQuiet = bucket.lastAt;
        }
        const brute = tokens / bucketSec;
        const decayed = previousSmooth * Math.exp(-bucketSec / decayTauSec);
        const isQuiet = lastEventAtForQuiet !== null && t - lastEventAtForQuiet > quietMs;
        const smooth = isQuiet ? 0 : Math.max(decayed, brute);
        previousSmooth = smooth;
        tokensInWindow += tokens;
        estimatedInWindow += estimatedTokens;
        measuredInWindow += measuredTokens;
        if (smooth > peakTokPerSec) {
          peakTokPerSec = smooth;
          peakAt = t;
        }
        if (brute > peakMeasuredTokPerSec) peakMeasuredTokPerSec = brute;
        const pointQuality = qualityOf(estimatedTokens, measuredTokens);
        points.push({
          t,
          rate: smooth,
          measuredRate: brute,
          quality: pointQuality,
          kind: pointQuality,
        });
        totalRates[offset] = (totalRates[offset] ?? 0) + smooth;
        totalMeasuredRates[offset] = (totalMeasuredRates[offset] ?? 0) + brute;
        totalEstimatedTokens[offset] = (totalEstimatedTokens[offset] ?? 0) + estimatedTokens;
        totalMeasuredTokens[offset] = (totalMeasuredTokens[offset] ?? 0) + measuredTokens;
      }

      const currentBucketData = series.buckets.get(currentBucket);
      const currentBucketTokens =
        (currentBucketData?.estimatedTokens ?? 0) + (currentBucketData?.measuredTokens ?? 0);
      let currentTokPerSec = points.at(-1)?.rate ?? 0;
      if (currentBucketTokens <= 0) {
        const elapsedMs = Math.max(0, now - currentBucket * bucketMs);
        currentTokPerSec *= Math.exp(-elapsedMs / 1000 / decayTauSec);
      }
      const quietNow = series.lastEventAt !== null && now - series.lastEventAt > quietMs;
      if (quietNow) currentTokPerSec = 0;

      const quality = qualityOf(estimatedInWindow, measuredInWindow);
      totalTokensWindow += tokensInWindow;
      totalEstimatedWindow += estimatedInWindow;
      totalMeasuredWindow += measuredInWindow;
      totalCurrentTokPerSec += currentTokPerSec;
      models.push({
        modelKey: series.modelKey,
        label: series.label,
        family: series.family,
        currentTokPerSec,
        peakTokPerSec,
        peakMeasuredTokPerSec,
        peakAt,
        tokensInWindow,
        points,
        lastEventAt: series.lastEventAt,
        lastSource: series.lastSource,
        quality,
        kind: quality,
        estimated: quality !== "measured",
      });
    }

    let totalPeakTokPerSec = 0;
    let totalPeakAt: number | null = null;
    const totalPoints: MeterPoint[] = [];
    for (let offset = 0; offset < bucketCount; offset += 1) {
      const bucketIndex = firstBucket + offset;
      const t = bucketIndex * bucketMs;
      const rate = totalRates[offset] ?? 0;
      const measuredRate = totalMeasuredRates[offset] ?? 0;
      const estimatedTokens = totalEstimatedTokens[offset] ?? 0;
      const measuredTokens = totalMeasuredTokens[offset] ?? 0;
      const pointQuality = qualityOf(estimatedTokens, measuredTokens);
      totalPoints.push({
        t,
        rate,
        measuredRate,
        quality: pointQuality,
        kind: pointQuality,
      });
      if (rate > totalPeakTokPerSec) {
        totalPeakTokPerSec = rate;
        totalPeakAt = t;
      }
    }

    const quality = qualityOf(totalEstimatedWindow, totalMeasuredWindow);
    return {
      at: now,
      windowSec,
      bucketMs,
      bucketCount,
      models,
      totalTokensWindow,
      totalCurrentTokPerSec,
      totalPeakTokPerSec,
      totalPeakAt,
      totalPoints,
      quality,
      kind: quality,
      estimated: quality !== "measured",
    };
  };

  const ensureSeries = (
    modelKey: string,
    mergedHint: EstimateTokensHint,
    label: string | undefined,
    familyInput: ModelFamily | undefined,
    hintFamily: ModelFamily | undefined,
  ): SeriesState => {
    const family = inferModelFamily(mergedHint);
    let series = seriesMap.get(modelKey);
    if (series === undefined) {
      series = {
        modelKey,
        label,
        family,
        buckets: new Map<number, Bucket>(),
        lastEventAt: null,
        lastSource: null,
        pendingTail: "",
        committedBaseTokens: 0,
        rawTokens: 0,
        factor: null,
      };
      seriesMap.set(modelKey, series);
    } else {
      if (label !== undefined) series.label = label;
      if (familyInput !== undefined || hintFamily !== undefined) series.family = family;
    }
    return series;
  };

  const addToBucket = (
    series: SeriesState,
    at: number,
    tokens: number,
    quality: "estimated" | "measured",
  ) => {
    const bucketIndex = Math.floor(at / bucketMs);
    const existing = series.buckets.get(bucketIndex);
    const bucket =
      existing ?? ({ estimatedTokens: 0, measuredTokens: 0, lastAt: at } satisfies Bucket);
    if (quality === "measured") bucket.measuredTokens += tokens;
    else bucket.estimatedTokens += tokens;
    bucket.lastAt = Math.max(bucket.lastAt, at);
    if (existing === undefined) series.buckets.set(bucketIndex, bucket);
    series.lastEventAt = Math.max(series.lastEventAt ?? -Infinity, at);
  };

  return {
    ingestTextDelta(input) {
      if (!Number.isFinite(input.at)) {
        throw new RangeError("at must be a finite epoch timestamp in milliseconds");
      }
      const mergedHint: EstimateTokensHint = {
        ...options.estimateHint,
        ...input.hint,
        modelKey: input.hint?.modelKey ?? input.modelKey,
        providerInstanceId:
          input.hint?.providerInstanceId ?? options.estimateHint?.providerInstanceId,
        family: input.family ?? input.hint?.family ?? options.estimateHint?.family,
      };
      const series = ensureSeries(
        input.modelKey,
        mergedHint,
        input.label,
        input.family,
        input.hint?.family,
      );
      series.lastSource = "text_estimate";

      const combined = series.pendingTail + input.text;
      const { closed, tail } = splitOpenSegment(combined);
      series.committedBaseTokens += estimateRawBaseTokens(closed);
      series.pendingTail = tail;

      const factor = tokenEstimateFactor(mergedHint);
      if (series.factor !== null && series.factor !== factor) {
        series.rawTokens = series.rawTokens * (factor / series.factor);
      }
      series.factor = factor;
      const rawTokens = (series.committedBaseTokens + estimateRawBaseTokens(tail)) * factor;
      const tokens = Math.max(0, rawTokens - series.rawTokens);
      series.rawTokens = Math.max(series.rawTokens, rawTokens);

      if (input.text.length > 0) {
        series.lastEventAt = Math.max(series.lastEventAt ?? -Infinity, input.at);
      }
      if (tokens <= 0) return 0;
      addToBucket(series, input.at, tokens, "estimated");
      return tokens;
    },
    ingestTokenDelta(input) {
      if (!Number.isFinite(input.at)) {
        throw new RangeError("at must be a finite epoch timestamp in milliseconds");
      }
      if (!Number.isFinite(input.tokens) || input.tokens < 0) {
        throw new RangeError("tokens must be a finite number greater than or equal to 0");
      }
      const mergedHint: EstimateTokensHint = {
        ...options.estimateHint,
        ...input.hint,
        modelKey: input.hint?.modelKey ?? input.modelKey,
        providerInstanceId:
          input.hint?.providerInstanceId ?? options.estimateHint?.providerInstanceId,
        family: input.family ?? input.hint?.family ?? options.estimateHint?.family,
      };
      const series = ensureSeries(
        input.modelKey,
        mergedHint,
        input.label,
        input.family,
        input.hint?.family,
      );
      series.lastSource = input.source ?? "token_delta";
      const quality =
        input.quality ??
        input.kind ??
        (input.source === "estimated" || input.source === "text" ? "estimated" : "measured");
      if (input.tokens <= 0) return 0;
      addToBucket(series, input.at, input.tokens, quality);
      return input.tokens;
    },
    tick(now) {
      if (!Number.isFinite(now)) {
        throw new RangeError("now must be a finite epoch timestamp in milliseconds");
      }
      return snapshot(now);
    },
    snapshot(now) {
      if (!Number.isFinite(now)) {
        throw new RangeError("now must be a finite epoch timestamp in milliseconds");
      }
      return snapshot(now);
    },
    reset() {
      seriesMap.clear();
    },
  };
}
