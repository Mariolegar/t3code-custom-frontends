import {
  estimateTokens,
  inferModelFamily,
  type EstimateTokensHint,
  type ModelFamily,
} from "./tokens.ts";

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

export interface MeterPoint {
  t: number;
  rate: number;
  measuredRate: number;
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
  estimated: true;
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
  estimated: true;
}

export interface MeterTracker {
  ingestTextDelta(input: IngestTextDeltaInput): number;
  tick(now: number): MeterSnapshot;
  snapshot(now: number): MeterSnapshot;
  reset(): void;
}

interface Bucket {
  tokens: number;
  lastAt: number;
}

interface SeriesState {
  modelKey: string;
  label?: string | undefined;
  family: ModelFamily;
  buckets: Map<number, Bucket>;
  lastEventAt: number | null;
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
    const currentBucket = Math.floor(now / bucketMs);
    const firstBucket = currentBucket - bucketCount + 1;
    const totalRates = new Array<number>(bucketCount).fill(0);
    const totalMeasuredRates = new Array<number>(bucketCount).fill(0);
    const models: ModelMeterSnapshot[] = [];
    let totalTokensWindow = 0;
    let totalCurrentTokPerSec = 0;

    for (const series of seriesMap.values()) {
      const points: MeterPoint[] = [];
      let previousSmooth = 0;
      let lastEventAtForQuiet: number | null = null;
      let tokensInWindow = 0;
      let peakTokPerSec = 0;
      let peakMeasuredTokPerSec = 0;
      let peakAt: number | null = null;

      for (let offset = 0; offset < bucketCount; offset += 1) {
        const bucketIndex = firstBucket + offset;
        const t = bucketIndex * bucketMs;
        const bucket = series.buckets.get(bucketIndex);
        const tokens = bucket?.tokens ?? 0;
        if (bucket !== undefined && tokens > 0) {
          lastEventAtForQuiet = bucket.lastAt;
        }
        const brute = tokens / bucketSec;
        const decayed = previousSmooth * Math.exp(-bucketSec / decayTauSec);
        const isQuiet = lastEventAtForQuiet !== null && t - lastEventAtForQuiet > quietMs;
        const smooth = isQuiet ? 0 : Math.max(decayed, brute);
        previousSmooth = smooth;
        tokensInWindow += tokens;
        if (smooth > peakTokPerSec) {
          peakTokPerSec = smooth;
          peakAt = t;
        }
        if (brute > peakMeasuredTokPerSec) peakMeasuredTokPerSec = brute;
        points.push({ t, rate: smooth, measuredRate: brute });
        totalRates[offset] = (totalRates[offset] ?? 0) + smooth;
        totalMeasuredRates[offset] = (totalMeasuredRates[offset] ?? 0) + brute;
      }

      const currentBucketData = series.buckets.get(currentBucket);
      const currentBucketTokens = currentBucketData?.tokens ?? 0;
      let currentTokPerSec = points.at(-1)?.rate ?? 0;
      if (currentBucketTokens <= 0) {
        const elapsedMs = Math.max(0, now - currentBucket * bucketMs);
        currentTokPerSec *= Math.exp(-elapsedMs / 1000 / decayTauSec);
      }
      const quietNow = series.lastEventAt !== null && now - series.lastEventAt > quietMs;
      if (quietNow) currentTokPerSec = 0;

      totalTokensWindow += tokensInWindow;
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
        estimated: true,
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
      totalPoints.push({ t, rate, measuredRate });
      if (rate > totalPeakTokPerSec) {
        totalPeakTokPerSec = rate;
        totalPeakAt = t;
      }
    }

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
      estimated: true,
    };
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
      const family = inferModelFamily(mergedHint);
      let series = seriesMap.get(input.modelKey);
      if (series === undefined) {
        series = {
          modelKey: input.modelKey,
          label: input.label,
          family,
          buckets: new Map<number, Bucket>(),
          lastEventAt: null,
        };
        seriesMap.set(input.modelKey, series);
      } else {
        if (input.label !== undefined) series.label = input.label;
        if (input.family !== undefined || input.hint?.family !== undefined) {
          series.family = family;
        }
      }

      const tokens = estimateTokens(input.text, mergedHint);
      if (tokens <= 0) {
        if (input.text.length > 0) {
          series.lastEventAt = Math.max(series.lastEventAt ?? -Infinity, input.at);
        }
        return 0;
      }
      const bucketIndex = Math.floor(input.at / bucketMs);
      const existing = series.buckets.get(bucketIndex);
      if (existing === undefined) {
        series.buckets.set(bucketIndex, { tokens, lastAt: input.at });
      } else {
        existing.tokens += tokens;
        existing.lastAt = Math.max(existing.lastAt, input.at);
      }
      series.lastEventAt = Math.max(series.lastEventAt ?? -Infinity, input.at);
      return tokens;
    },
    tick(now) {
      if (!Number.isFinite(now)) {
        throw new RangeError("now must be a finite epoch timestamp in milliseconds");
      }
      prune(now);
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
