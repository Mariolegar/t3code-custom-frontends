import { familyColor } from "./chartMath";
import type { TimePoint } from "./chartMath";
import type { ChartSeries } from "./TimeSeriesChart";

export const DEMO_WINDOW_MS = 60_000;
export const DEMO_BUCKET_MS = 250;
export const DEMO_NOW = 1_767_000_000_000;

interface DemoBurst {
  startSec: number;
  durationSec: number;
  rate: number;
}

interface DemoSeriesSpec {
  id: string;
  label: string;
  family: string;
  seed: number;
  tauSec: number;
  jitter: number;
  bursts: ReadonlyArray<DemoBurst>;
}

const DEMO_SPECS: ReadonlyArray<DemoSeriesSpec> = [
  {
    id: "claude-sonnet",
    label: "Claude Sonnet 4.5",
    family: "anthropic",
    seed: 0x51a7e1,
    tauSec: 2.5,
    jitter: 0.1,
    bursts: [
      { startSec: 3, durationSec: 5, rate: 235 },
      { startSec: 16, durationSec: 3, rate: 140 },
      { startSec: 30, durationSec: 7, rate: 250 },
      { startSec: 45, durationSec: 4, rate: 180 },
      { startSec: 52, durationSec: 5, rate: 92 },
    ],
  },
  {
    id: "gpt-5-codex",
    label: "GPT-5 Codex",
    family: "openai",
    seed: 0x9c0de,
    tauSec: 2.5,
    jitter: 0.12,
    bursts: [
      { startSec: 8, durationSec: 5, rate: 112 },
      { startSec: 22, durationSec: 6, rate: 88 },
      { startSec: 37, durationSec: 5, rate: 152 },
      { startSec: 49, durationSec: 6, rate: 76 },
    ],
  },
  {
    id: "gemini-pro",
    label: "Gemini 2.5 Pro",
    family: "google",
    seed: 0x6e31a,
    tauSec: 2.5,
    jitter: 0.14,
    bursts: [
      { startSec: 1, durationSec: 4, rate: 58 },
      { startSec: 12, durationSec: 5, rate: 47 },
      { startSec: 25, durationSec: 6, rate: 74 },
      { startSec: 40, durationSec: 4, rate: 53 },
      { startSec: 55, durationSec: 3, rate: 36 },
    ],
  },
];

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function buildPoints(nowMs: number, spec: DemoSeriesSpec): TimePoint[] {
  const bucketCount = Math.round(DEMO_WINDOW_MS / DEMO_BUCKET_MS);
  const startMs = nowMs - DEMO_WINDOW_MS;
  const dtSec = DEMO_BUCKET_MS / 1000;
  const random = mulberry32(spec.seed);
  let previous = 0;
  const points: TimePoint[] = [];
  for (let index = 0; index < bucketCount; index += 1) {
    const sec = index * dtSec;
    let raw = 0;
    for (const burst of spec.bursts) {
      if (sec >= burst.startSec && sec < burst.startSec + burst.durationSec) {
        raw += burst.rate;
      }
    }
    if (raw > 0) {
      raw *= 1 - spec.jitter + random() * spec.jitter * 2;
    } else {
      random();
    }
    const decayed = previous * Math.exp(-dtSec / spec.tauSec);
    let shown = raw >= decayed ? raw : decayed;
    if (raw === 0 && shown < 0.2) shown = 0;
    previous = shown;
    points.push({
      t: startMs + (index + 1) * DEMO_BUCKET_MS,
      rate: Number(shown.toFixed(2)),
    });
  }
  return points;
}

export function createDemoSeries(nowMs: number = DEMO_NOW): ChartSeries[] {
  return DEMO_SPECS.map((spec) => ({
    id: spec.id,
    label: spec.label,
    family: spec.family,
    color: familyColor(spec.family),
    points: buildPoints(nowMs, spec),
  }));
}

export const DEMO_SERIES: ReadonlyArray<ChartSeries> = createDemoSeries(DEMO_NOW);
