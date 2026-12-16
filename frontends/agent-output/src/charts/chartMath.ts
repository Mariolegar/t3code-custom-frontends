export interface TimePoint {
  t: number;
  rate: number;
}

export interface XYPoint {
  x: number;
  y: number;
}

export interface TimeTick {
  t: number;
  label: string;
  position: number;
}

export interface NiceScale {
  max: number;
  ticks: number[];
  step: number;
}

export interface NiceScaleOptions {
  hysteresis?: number;
  targetTicks?: number;
  minMax?: number;
}

export interface NormalizeSeriesOptions {
  windowMs?: number;
  nowMs?: number;
}

export type ChartFamily = "anthropic" | "openai" | "google" | "other" | "fallback";
export type ChartGlyphKind = "circle" | "square" | "triangle" | "diamond";

export const FAMILY_COLORS: Record<ChartFamily, string> = {
  anthropic: "#4DD6E8",
  openai: "#F2F5F7",
  google: "#A78BFA",
  other: "#A78BFA",
  fallback: "#F5A524",
};

export const CHART_TOKENS = {
  text: "var(--text, #E8EDF2)",
  text2: "var(--text-2, #A7B2BE)",
  text3: "var(--text-3, #74808D)",
  line: "var(--line, #252C35)",
  lineSoft: "var(--line-soft, #1B2129)",
  surface: "var(--surface, #12161B)",
  surface2: "var(--surface-2, #181D24)",
  accent: "var(--accent, #4DD6E8)",
  amber: "var(--amber, #F5A524)",
  red: "var(--red, #FF5D6C)",
  green: "var(--green, #3DDC97)",
} as const;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function normalizeFamily(family: string | undefined | null): ChartFamily {
  const value = (family ?? "").trim().toLowerCase();
  if (!value) return "fallback";
  if (value.includes("anthropic") || value.includes("claude")) return "anthropic";
  if (
    value.includes("openai") ||
    value.includes("open ai") ||
    value.includes("gpt") ||
    value.includes("codex")
  ) {
    return "openai";
  }
  if (value.includes("google") || value.includes("gemini") || value.includes("gemma")) {
    return "google";
  }
  if (value === "other" || value === "otros" || value === "otro") return "other";
  return "fallback";
}

export function familyColor(family: string | undefined | null): string {
  return FAMILY_COLORS[normalizeFamily(family)];
}

export function familyGlyph(family: string | undefined | null): ChartGlyphKind {
  const normalized = normalizeFamily(family);
  if (normalized === "anthropic") return "circle";
  if (normalized === "openai") return "square";
  if (normalized === "google" || normalized === "other") return "diamond";
  return "triangle";
}

function clampInt(value: number, min: number, max: number): number {
  return Math.round(clamp(value, min, max));
}

function roundNice(value: number): number {
  return Number.parseFloat(value.toPrecision(12));
}

function niceStep(rawStep: number): number {
  if (!Number.isFinite(rawStep) || rawStep <= 0) return 1;
  const exponent = Math.floor(Math.log10(rawStep));
  const fraction = rawStep / 10 ** exponent;
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return niceFraction * 10 ** exponent;
}

function buildNiceScale(maxValue: number, targetTicks: number): NiceScale {
  const safeMax = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 1;
  const step = niceStep(safeMax / targetTicks);
  const max = roundNice(Math.ceil(safeMax / step) * step);
  const intervals = Math.max(1, Math.round(max / step));
  const ticks: number[] = [];
  for (let i = 0; i <= intervals; i += 1) ticks.push(roundNice(i * step));
  return { max, ticks, step };
}

export function niceScale(
  dataMax: number,
  currentMax: number | null = null,
  options: NiceScaleOptions = {},
): NiceScale {
  const targetTicks = clampInt(options.targetTicks ?? 4, 2, 4);
  const hysteresis = Math.max(0, options.hysteresis ?? 0.2);
  const minMax = options.minMax !== undefined && options.minMax > 0 ? options.minMax : 4;
  const safeDataMax = Number.isFinite(dataMax) && dataMax > 0 ? dataMax : 0;
  const candidate = buildNiceScale(Math.max(safeDataMax, minMax), targetTicks);
  if (currentMax !== null && Number.isFinite(currentMax) && currentMax > 0) {
    const relativeChange = Math.abs(candidate.max - currentMax) / currentMax;
    if (relativeChange <= hysteresis && safeDataMax <= currentMax) {
      return buildNiceScale(currentMax, targetTicks);
    }
  }
  return candidate;
}

export function timeTicks(nowMs: number, windowMs: number, stepMs = 15_000): TimeTick[] {
  const safeWindow = Math.max(1, windowMs);
  const safeStep = Math.max(1, stepMs);
  const start = nowMs - safeWindow;
  const ticks: TimeTick[] = [];
  for (let offset = 0; offset <= safeWindow; offset += safeStep) {
    const t = nowMs - offset;
    if (t < start) break;
    const label = offset === 0 ? "ahora" : `-${Math.round(offset / 1000)}s`;
    ticks.unshift({ t, label, position: (t - start) / safeWindow });
  }
  const first = ticks[0];
  if (!first || first.t > start) {
    ticks.unshift({
      t: start,
      label: `-${Math.round(safeWindow / 1000)}s`,
      position: 0,
    });
  }
  return ticks;
}

export function normalizeSeries(
  points: ReadonlyArray<TimePoint>,
  options: NormalizeSeriesOptions = {},
): TimePoint[] {
  const now = options.nowMs ?? Date.now();
  const windowMs = options.windowMs;
  const start = windowMs !== undefined ? now - windowMs : Number.NEGATIVE_INFINITY;
  const end = windowMs !== undefined ? now : Number.POSITIVE_INFINITY;
  const filtered: TimePoint[] = [];
  for (const point of points) {
    if (!Number.isFinite(point.t) || !Number.isFinite(point.rate)) continue;
    if (point.t < start || point.t > end) continue;
    filtered.push({ t: point.t, rate: Math.max(0, point.rate) });
  }
  filtered.sort((a, b) => a.t - b.t);
  const result: TimePoint[] = [];
  for (const point of filtered) {
    const last = result[result.length - 1];
    if (last && last.t === point.t) result[result.length - 1] = point;
    else result.push(point);
  }
  return result;
}

export function seriesPeak(points: ReadonlyArray<TimePoint>): TimePoint | null {
  let peak: TimePoint | null = null;
  for (const point of points) {
    if (!Number.isFinite(point.t) || !Number.isFinite(point.rate)) continue;
    if (!peak || point.rate > peak.rate) peak = point;
  }
  return peak;
}

function trimFixed(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  if (!fixed.includes(".")) return fixed;
  return fixed.replace(/\.?0+$/, "");
}

export function formatCompact(value: number, fractionDigits = 1): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  const units: ReadonlyArray<{ threshold: number; suffix: string }> = [
    { threshold: 1e9, suffix: "B" },
    { threshold: 1e6, suffix: "M" },
    { threshold: 1e3, suffix: "K" },
  ];
  for (const unit of units) {
    if (abs >= unit.threshold * 0.9995) {
      return `${sign}${trimFixed(abs / unit.threshold, fractionDigits)}${unit.suffix}`;
    }
  }
  if (abs >= 100) return `${sign}${Math.round(abs)}`;
  if (Number.isInteger(abs)) return `${sign}${abs}`;
  const digits = abs < 1 ? Math.max(2, fractionDigits) : fractionDigits;
  return `${sign}${trimFixed(abs, digits)}`;
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  const safe = Math.max(0, ms);
  if (safe < 1000) return `${Math.round(safe)}ms`;
  if (safe < 60_000) {
    const seconds = safe / 1000;
    return `${trimFixed(seconds, seconds < 10 ? 1 : 0)}s`;
  }
  const totalSeconds = Math.round(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
}

function roundPath(value: number): number {
  return Math.round(value * 100) / 100;
}

export function monotonePath(points: ReadonlyArray<XYPoint>): string {
  const count = points.length;
  if (count === 0) return "";
  const first = points[0]!;
  if (count === 1) return `M ${roundPath(first.x)} ${roundPath(first.y)}`;
  const deltas: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < count - 1; i += 1) {
    const current = points[i]!;
    const next = points[i + 1]!;
    const dx = next.x - current.x;
    deltas.push(dx === 0 ? 0 : (next.y - current.y) / dx);
  }
  slopes.push(deltas[0]!);
  for (let i = 1; i < count - 1; i += 1) {
    const previous = deltas[i - 1]!;
    const current = deltas[i]!;
    if (previous * current <= 0) {
      slopes.push(0);
    } else {
      const hPrev = points[i]!.x - points[i - 1]!.x;
      const hCurr = points[i + 1]!.x - points[i]!.x;
      const w1 = 2 * hCurr + hPrev;
      const w2 = hCurr + 2 * hPrev;
      slopes.push((w1 + w2) / (w1 / previous + w2 / current));
    }
  }
  slopes.push(deltas[deltas.length - 1]!);
  for (let i = 0; i < count - 1; i += 1) {
    const delta = deltas[i]!;
    if (delta === 0) {
      slopes[i] = 0;
      slopes[i + 1] = 0;
      continue;
    }
    const alpha = slopes[i]! / delta;
    const beta = slopes[i + 1]! / delta;
    const radius = alpha * alpha + beta * beta;
    if (radius > 9) {
      const scale = 3 / Math.sqrt(radius);
      slopes[i] = scale * alpha * delta;
      slopes[i + 1] = scale * beta * delta;
    }
  }
  const segments = [`M ${roundPath(first.x)} ${roundPath(first.y)}`];
  for (let i = 0; i < count - 1; i += 1) {
    const current = points[i]!;
    const next = points[i + 1]!;
    const dx = next.x - current.x;
    const cp1x = current.x + dx / 3;
    const cp1y = current.y + (slopes[i]! * dx) / 3;
    const cp2x = next.x - dx / 3;
    const cp2y = next.y - (slopes[i + 1]! * dx) / 3;
    segments.push(
      `C ${roundPath(cp1x)} ${roundPath(cp1y)} ${roundPath(cp2x)} ${roundPath(cp2y)} ${roundPath(next.x)} ${roundPath(next.y)}`,
    );
  }
  return segments.join(" ");
}

export function linePath(points: ReadonlyArray<XYPoint>): string {
  if (points.length === 0) return "";
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${roundPath(point.x)} ${roundPath(point.y)}`)
    .join(" ");
}

export function buildAreaPath(points: ReadonlyArray<XYPoint>, baselineY: number): string {
  if (points.length === 0) return "";
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const curve = monotonePath(points);
  return `${curve} L ${roundPath(last.x)} ${roundPath(baselineY)} L ${roundPath(first.x)} ${roundPath(baselineY)} Z`;
}

export function placeBadges(
  desiredY: ReadonlyArray<number>,
  minGap: number,
  minY: number,
  maxY: number,
): number[] {
  const count = desiredY.length;
  if (count === 0) return [];
  const order = desiredY
    .map((value, index) => ({ value: clamp(value, minY, maxY), index }))
    .sort((a, b) => a.value - b.value || a.index - b.index);
  const positions = order.map((entry) => entry.value);
  for (let i = 1; i < count; i += 1) {
    if (positions[i]! < positions[i - 1]! + minGap) {
      positions[i] = positions[i - 1]! + minGap;
    }
  }
  if (positions[count - 1]! > maxY) {
    positions[count - 1] = maxY;
    for (let i = count - 2; i >= 0; i -= 1) {
      if (positions[i]! > positions[i + 1]! - minGap) {
        positions[i] = positions[i + 1]! - minGap;
      }
    }
  }
  if (positions[0]! < minY) {
    positions[0] = minY;
    for (let i = 1; i < count; i += 1) {
      if (positions[i]! < positions[i - 1]! + minGap) {
        positions[i] = positions[i - 1]! + minGap;
      }
    }
  }
  const result = new Array<number>(count);
  for (let i = 0; i < count; i += 1) {
    const entry = order[i]!;
    result[entry.index] = clamp(positions[i]!, minY, maxY);
  }
  return result;
}
