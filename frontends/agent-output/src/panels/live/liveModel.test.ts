import { describe, expect, it } from "vite-plus/test";
import { createMeterTracker } from "@t3tools/agent-metrics";

import { demoProjection } from "../../data/fixtures.ts";
import {
  activeModelCount,
  activeModelNames,
  deriveTtft,
  formatRelativeAge,
  formatTtftValue,
  hasMeterActivity,
  lastEventAt,
  meterQuality,
  meterState,
  meterToSeries,
  selectLiveSeries,
  selectTopModel,
} from "./liveModel.ts";

describe("mapeo de meter a series", () => {
  it("sin ingestas queda en espera, sin series ni actividad", () => {
    const tracker = createMeterTracker();
    const snapshot = tracker.snapshot(1_000);
    expect(meterState(snapshot)).toBe("waiting");
    expect(hasMeterActivity(snapshot)).toBe(false);
    expect(meterToSeries(snapshot)).toEqual([]);
    expect(selectTopModel(snapshot)).toBeNull();
    expect(lastEventAt(snapshot)).toBeNull();
  });

  it("mapea solo modelos con actividad a series con color y puntos suavizados", () => {
    const tracker = createMeterTracker();
    tracker.ingestTextDelta({
      modelKey: "codex::gpt-5",
      text: "Estoy midiendo la salida del agente",
      at: 1_000,
      label: "gpt-5",
      family: "openai",
    });
    const snapshot = tracker.snapshot(1_000);

    expect(meterState(snapshot)).toBe("streaming");
    expect(meterQuality(snapshot)).toBe("estimated");

    const allSeries = meterToSeries(snapshot);
    expect(allSeries).toHaveLength(1);
    expect(allSeries[0]).toMatchObject({
      id: "codex::gpt-5",
      label: "gpt-5",
      family: "openai",
      color: "#F2F5F7",
      estimated: true,
    });
    expect(allSeries[0]?.points.every((point) => Number.isFinite(point.rate))).toBe(true);
    expect(selectLiveSeries(snapshot)).toHaveLength(1);
    expect(activeModelCount(snapshot)).toBe(1);
    expect(activeModelNames(snapshot)).toEqual(["gpt-5"]);
    expect(selectTopModel(snapshot)?.modelKey).toBe("codex::gpt-5");
    expect(lastEventAt(snapshot)).toBe(1_000);
  });

  it("separa streaming de inactividad reciente y de calidad medida", () => {
    const tracker = createMeterTracker();
    tracker.ingestTokenDelta({
      modelKey: "claude::sonnet",
      tokens: 120,
      at: 5_000,
      label: "claude-sonnet",
      family: "anthropic",
      quality: "measured",
      source: "turn_token_usage",
    });

    const streaming = tracker.snapshot(5_000);
    expect(meterState(streaming)).toBe("streaming");
    expect(meterQuality(streaming)).toBe("measured");
    expect(selectTopModel(streaming)?.family).toBe("anthropic");

    const quiet = tracker.snapshot(9_000);
    expect(meterState(quiet)).toBe("quiet");
    expect(activeModelCount(quiet)).toBe(1);
  });
});

describe("TTFT derivado de projection", () => {
  it("estima p50/p95 desde los timestamps de los turnos demo", () => {
    const ttft = deriveTtft(demoProjection);
    expect(ttft).toEqual({
      p50Ms: 7_500,
      p95Ms: 9_750,
      sampleCount: 2,
      quality: "estimated",
    });
    expect(formatTtftValue(ttft)).toBe("7500 / 9750");
  });

  it("devuelve vacío honesto sin proyección o sin turnos", () => {
    const empty = deriveTtft(null);
    expect(empty).toEqual({ p50Ms: null, p95Ms: null, sampleCount: 0, quality: null });
    expect(formatTtftValue(empty)).toBe("—");
  });
});

describe("formato de edad y TTFT", () => {
  it("redondea edades a la unidad legible más cercana", () => {
    expect(formatRelativeAge(0)).toBe("ahora");
    expect(formatRelativeAge(400)).toBe("ahora");
    expect(formatRelativeAge(2_400)).toBe("hace 2 s");
    expect(formatRelativeAge(121_000)).toBe("hace 2 min");
    expect(formatRelativeAge(7_200_000)).toBe("hace 2 h");
    expect(formatRelativeAge(Number.NaN)).toBe("—");
  });

  it("formatea p50/p95 con guion cuando falta un lado", () => {
    expect(formatTtftValue({ p50Ms: 420, p95Ms: 890, sampleCount: 2, quality: "measured" })).toBe(
      "420 / 890",
    );
    expect(formatTtftValue({ p50Ms: null, p95Ms: 890, sampleCount: 1, quality: "estimated" })).toBe(
      "— / 890",
    );
  });
});
