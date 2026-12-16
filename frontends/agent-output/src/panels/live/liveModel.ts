import { computeStepBreakdown, type StepItemInput } from "@t3tools/agent-metrics";
import type { MeterSnapshot, ModelMeterSnapshot } from "@t3tools/agent-metrics";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import { familyColor } from "../../charts/chartMath";
import type { TimePoint } from "../../charts/chartMath";

export type LiveMeterState = "waiting" | "streaming" | "quiet";
export type LiveMeterQuality = "measured" | "estimated";

export interface LiveSeries {
  readonly id: string;
  readonly label: string;
  readonly family: string;
  readonly color: string;
  readonly estimated: boolean;
  readonly points: ReadonlyArray<TimePoint>;
  readonly currentTokPerSec: number;
  readonly tokensInWindow: number;
  readonly lastEventAt: number | null;
}

export interface TtftSummary {
  readonly p50Ms: number | null;
  readonly p95Ms: number | null;
  readonly sampleCount: number;
  readonly quality: LiveMeterQuality | null;
}

export const EMPTY_TTFT: TtftSummary = {
  p50Ms: null,
  p95Ms: null,
  sampleCount: 0,
  quality: null,
};

export function meterToSeries(snapshot: MeterSnapshot): LiveSeries[] {
  return snapshot.models.map((model) => ({
    id: model.modelKey,
    label: model.label ?? model.modelKey,
    family: model.family,
    color: familyColor(model.family),
    estimated: model.estimated,
    points: model.points.map((point) => ({ t: point.t, rate: point.rate })),
    currentTokPerSec: model.currentTokPerSec,
    tokensInWindow: model.tokensInWindow,
    lastEventAt: model.lastEventAt,
  }));
}

export function hasMeterActivity(snapshot: MeterSnapshot): boolean {
  if (snapshot.models.length === 0) return false;
  return (
    snapshot.totalTokensWindow > 0 ||
    snapshot.models.some((model) => model.currentTokPerSec > 0 || model.tokensInWindow > 0)
  );
}

export function selectLiveSeries(snapshot: MeterSnapshot): LiveSeries[] {
  return meterToSeries(snapshot).filter(
    (series) => series.tokensInWindow > 0 || series.currentTokPerSec > 0,
  );
}

export function meterState(snapshot: MeterSnapshot): LiveMeterState {
  if (!hasMeterActivity(snapshot)) return "waiting";
  return snapshot.models.some((model) => model.currentTokPerSec > 0) ? "streaming" : "quiet";
}

export function meterQuality(snapshot: MeterSnapshot): LiveMeterQuality {
  return snapshot.quality === "measured" ? "measured" : "estimated";
}

export function activeModelCount(snapshot: MeterSnapshot): number {
  return snapshot.models.filter((model) => model.currentTokPerSec > 0 || model.tokensInWindow > 0)
    .length;
}

export function activeModelNames(snapshot: MeterSnapshot): string[] {
  return snapshot.models
    .filter((model) => model.currentTokPerSec > 0 || model.tokensInWindow > 0)
    .map((model) => model.label ?? model.modelKey);
}

export function selectTopModel(snapshot: MeterSnapshot): ModelMeterSnapshot | null {
  let top: ModelMeterSnapshot | null = null;
  for (const model of snapshot.models) {
    if (top === null) {
      top = model;
      continue;
    }
    const currentDiff = model.currentTokPerSec - top.currentTokPerSec;
    if (currentDiff > 0 || (currentDiff === 0 && model.tokensInWindow > top.tokensInWindow)) {
      top = model;
    }
  }
  return top;
}

export function lastEventAt(snapshot: MeterSnapshot): number | null {
  let latest: number | null = null;
  for (const model of snapshot.models) {
    if (model.lastEventAt === null) continue;
    if (latest === null || model.lastEventAt > latest) latest = model.lastEventAt;
  }
  return latest;
}

export function formatRelativeAge(elapsedMs: number): string {
  if (!Number.isFinite(elapsedMs)) return "—";
  const safe = Math.max(0, elapsedMs);
  if (safe < 1000) return "ahora";
  if (safe < 60_000) return `hace ${Math.round(safe / 1000)} s`;
  if (safe < 3_600_000) return `hace ${Math.round(safe / 60_000)} min`;
  if (safe < 86_400_000) return `hace ${Math.round(safe / 3_600_000)} h`;
  return `hace ${Math.round(safe / 86_400_000)} d`;
}

export function formatTtftValue(ttft: TtftSummary): string {
  if (ttft.p50Ms === null && ttft.p95Ms === null) return "—";
  const format = (value: number | null) => (value === null ? "—" : String(Math.round(value)));
  return `${format(ttft.p50Ms)} / ${format(ttft.p95Ms)}`;
}

function toMillis(
  value: DateTime.Utc | DateTime.DateTime | string | null | undefined,
): number | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return DateTime.toEpochMillis(value);
}

export function deriveTtft(projection: OrchestrationV2ThreadProjection | null): TtftSummary {
  if (projection === null || projection.turnItems.length === 0) return EMPTY_TTFT;

  const items: StepItemInput[] = projection.turnItems.map((item) => ({
    id: String(item.id),
    type: item.type,
    status: item.status,
    startedAt: toMillis(item.startedAt),
    completedAt: toMillis(item.completedAt),
    turnId: item.providerTurnId !== null ? String(item.providerTurnId) : undefined,
    runId: item.runId !== null ? String(item.runId) : null,
  }));

  const turnStarts: Record<string, number> = {};
  for (const attempt of projection.attempts) {
    if (attempt.providerTurnId === null) continue;
    const run = projection.runs.find((candidate) => String(candidate.id) === String(attempt.runId));
    const at =
      (run === undefined ? null : (toMillis(run.requestedAt) ?? toMillis(run.startedAt))) ??
      toMillis(attempt.startedAt);
    if (at !== null) turnStarts[String(attempt.providerTurnId)] = at;
  }

  const breakdown = computeStepBreakdown(items, { turnStarts });
  const samples = breakdown.turns.filter((turn) => turn.ttftMs !== null);
  if (samples.length === 0) {
    return { ...EMPTY_TTFT };
  }
  const measured = samples.every(
    (turn) => turn.ttftSource === "measured" || turn.ttftSource === "reported",
  );
  return {
    p50Ms: breakdown.ttft.p50Ms,
    p95Ms: breakdown.ttft.p95Ms,
    sampleCount: samples.length,
    quality: measured ? "measured" : "estimated",
  };
}
