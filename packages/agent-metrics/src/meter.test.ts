import { describe, expect, it } from "vite-plus/test";

import { createMeterTracker } from "./meter.ts";
import { estimateTokens } from "./tokens.ts";

const TAIL = "hola mundo";
const TAIL_TOKENS = estimateTokens(TAIL);

function near(actual: number, expected: number, digits = 6) {
  expect(actual).toBeCloseTo(expected, digits);
}

describe("createMeterTracker", () => {
  it("uses a 60 s window of 250 ms buckets by default", () => {
    const tracker = createMeterTracker();
    const snap = tracker.snapshot(0);
    expect(snap.windowSec).toBe(60);
    expect(snap.bucketMs).toBe(250);
    expect(snap.bucketCount).toBe(240);
    expect(snap.totalPoints).toHaveLength(240);
    expect(snap.models).toHaveLength(0);
    expect(snap.estimated).toBe(true);
  });

  it("rejects invalid window configurations", () => {
    expect(() => createMeterTracker({ windowSec: 0 })).toThrow(RangeError);
    expect(() => createMeterTracker({ bucketMs: -1 })).toThrow(RangeError);
    expect(() => createMeterTracker({ windowSec: 1, bucketMs: 300 })).toThrow(RangeError);
    expect(() => createMeterTracker({ decayTauSec: 0 })).toThrow(RangeError);
  });

  it("attacks immediately when tokens arrive in a bucket", () => {
    const tracker = createMeterTracker();
    const tokens = tracker.ingestTextDelta({
      modelKey: "anthropic:claude",
      text: TAIL,
      at: 1000,
      label: "Claude",
    });
    expect(tokens).toBe(TAIL_TOKENS);

    const snap = tracker.snapshot(1000);
    expect(snap.models).toHaveLength(1);
    const model = snap.models[0];
    expect(model).toMatchObject({
      modelKey: "anthropic:claude",
      label: "Claude",
      family: "anthropic",
      tokensInWindow: TAIL_TOKENS,
      estimated: true,
    });
    const brute = TAIL_TOKENS / 0.25;
    near(model?.currentTokPerSec ?? 0, brute);
    near(model?.peakTokPerSec ?? 0, brute);
    near(model?.peakMeasuredTokPerSec ?? 0, brute);
    expect(model?.peakAt).toBe(1000);
    expect(model?.points).toHaveLength(240);
    const lastPoint = model?.points.at(-1);
    expect(lastPoint?.t).toBe(1000);
    near(lastPoint?.rate ?? 0, brute);
    near(lastPoint?.measuredRate ?? 0, brute);
    expect(snap.totalTokensWindow).toBe(TAIL_TOKENS);
    near(snap.totalCurrentTokPerSec, brute);
  });

  it("decays exponentially with the configured tau on quiet buckets", () => {
    const tracker = createMeterTracker({ decayTauSec: 2.5 });
    tracker.ingestTextDelta({ modelKey: "m1", text: TAIL, at: 1000 });
    const brute = TAIL_TOKENS / 0.25;

    const at1250 = tracker.snapshot(1250).models[0];
    near(at1250?.currentTokPerSec ?? 0, brute * Math.exp(-0.25 / 2.5));

    const at2000 = tracker.snapshot(2000).models[0];
    near(at2000?.currentTokPerSec ?? 0, brute * Math.exp(-1 / 2.5));

    const at2250 = tracker.snapshot(2250).models[0];
    expect((at2250?.points.at(-1)?.rate ?? 0) < (at2000?.points.at(-1)?.rate ?? 0)).toBe(true);
    expect(at2250?.tokensInWindow).toBe(TAIL_TOKENS);
  });

  it("snaps the curve to zero after quietSec without events", () => {
    const tracker = createMeterTracker({ quietSec: 3, decayTauSec: 2.5 });
    tracker.ingestTextDelta({ modelKey: "m1", text: TAIL, at: 1000 });

    const at4000 = tracker.snapshot(4000).models[0];
    expect(at4000?.currentTokPerSec ?? 0).toBeGreaterThan(0);

    const at4250 = tracker.snapshot(4250).models[0];
    expect(at4250?.currentTokPerSec).toBe(0);
    expect(at4250?.points.at(-1)?.rate).toBe(0);
    expect(at4250?.tokensInWindow).toBe(TAIL_TOKENS);
  });

  it("tracks series per model and sums totals", () => {
    const tracker = createMeterTracker();
    tracker.ingestTextDelta({
      modelKey: "b-model",
      text: "uno dos tres",
      at: 1000,
      family: "openai",
    });
    tracker.ingestTextDelta({ modelKey: "a-model", text: TAIL, at: 1000, family: "google" });
    tracker.ingestTextDelta({ modelKey: "a-model", text: TAIL, at: 1250, family: "google" });

    const snap = tracker.snapshot(1250);
    expect(snap.models.map((m) => m.modelKey)).toEqual(["b-model", "a-model"]);
    expect(snap.models[0]?.family).toBe("openai");
    expect(snap.models[1]?.family).toBe("google");

    const totalTokens = snap.models.reduce((sum, m) => sum + m.tokensInWindow, 0);
    expect(snap.totalTokensWindow).toBe(totalTokens);
    near(
      snap.totalCurrentTokPerSec,
      snap.models.reduce((sum, m) => sum + m.currentTokPerSec, 0),
    );
    const lastTotal = snap.totalPoints.at(-1);
    near(
      lastTotal?.rate ?? 0,
      snap.models.reduce((sum, m) => sum + (m.points.at(-1)?.rate ?? 0), 0),
    );
    near(
      lastTotal?.measuredRate ?? 0,
      snap.models.reduce((sum, m) => sum + (m.points.at(-1)?.measuredRate ?? 0), 0),
    );
    expect(snap.totalPeakAt).toBe(1000);
    expect(snap.totalPeakTokPerSec).toBeGreaterThan(0);
  });

  it("drops tokens that fall out of the rolling window", () => {
    const tracker = createMeterTracker();
    tracker.ingestTextDelta({ modelKey: "m1", text: TAIL, at: 1000 });

    expect(tracker.snapshot(60000).totalTokensWindow).toBe(TAIL_TOKENS);
    expect(tracker.snapshot(60250).totalTokensWindow).toBe(TAIL_TOKENS);
    expect(tracker.snapshot(61000).totalTokensWindow).toBe(0);
    const ticked = tracker.tick(61000);
    expect(ticked.totalTokensWindow).toBe(0);
    expect(ticked.models[0]?.points.every((point) => point.rate === 0)).toBe(true);
  });

  it("supports a configurable window and bucket size", () => {
    const tracker = createMeterTracker({ windowSec: 2, bucketMs: 1000, decayTauSec: 1 });
    tracker.ingestTextDelta({ modelKey: "m1", text: TAIL, at: 1000 });
    const snap = tracker.snapshot(2000);
    expect(snap.bucketCount).toBe(2);
    expect(snap.models[0]?.points).toHaveLength(2);
    expect(snap.models[0]?.points.map((p) => p.t)).toEqual([1000, 2000]);
    near(snap.models[0]?.currentTokPerSec ?? 0, TAIL_TOKENS * Math.exp(-1));
  });

  it("resets all series", () => {
    const tracker = createMeterTracker();
    tracker.ingestTextDelta({ modelKey: "m1", text: TAIL, at: 1000 });
    tracker.reset();
    const snap = tracker.snapshot(1000);
    expect(snap.models).toHaveLength(0);
    expect(snap.totalTokensWindow).toBe(0);
    expect(snap.totalPoints.every((point) => point.rate === 0)).toBe(true);
  });

  it("validates injected timestamps", () => {
    const tracker = createMeterTracker();
    expect(() => tracker.ingestTextDelta({ modelKey: "m1", text: "x", at: Number.NaN })).toThrow(
      RangeError,
    );
    expect(() => tracker.snapshot(Number.NaN)).toThrow(RangeError);
    expect(() => tracker.tick(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
