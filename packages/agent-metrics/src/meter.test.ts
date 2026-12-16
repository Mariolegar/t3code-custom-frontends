import { describe, expect, it } from "vite-plus/test";

import { createMeterTracker } from "./meter.ts";
import { estimateTokens, estimateTokensDetailed } from "./tokens.ts";

const TAIL = "hola mundo";
const TAIL_RAW = estimateTokensDetailed(TAIL, { modelKey: "m1" }).rawTokens;
const ANTHROPIC_TAIL_RAW = estimateTokensDetailed(TAIL, { family: "anthropic" }).rawTokens;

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
    expect(tokens).toBe(ANTHROPIC_TAIL_RAW);

    const snap = tracker.snapshot(1000);
    expect(snap.models).toHaveLength(1);
    const model = snap.models[0];
    expect(model).toMatchObject({
      modelKey: "anthropic:claude",
      label: "Claude",
      family: "anthropic",
      tokensInWindow: ANTHROPIC_TAIL_RAW,
      estimated: true,
    });
    const brute = ANTHROPIC_TAIL_RAW / 0.25;
    near(model?.currentTokPerSec ?? 0, brute);
    near(model?.peakTokPerSec ?? 0, brute);
    near(model?.peakMeasuredTokPerSec ?? 0, brute);
    expect(model?.peakAt).toBe(1000);
    expect(model?.points).toHaveLength(240);
    const lastPoint = model?.points.at(-1);
    expect(lastPoint?.t).toBe(1000);
    near(lastPoint?.rate ?? 0, brute);
    near(lastPoint?.measuredRate ?? 0, brute);
    expect(snap.totalTokensWindow).toBe(ANTHROPIC_TAIL_RAW);
    near(snap.totalCurrentTokPerSec, brute);
  });

  it("decays exponentially with the configured tau on quiet buckets", () => {
    const tracker = createMeterTracker({ decayTauSec: 2.5 });
    tracker.ingestTextDelta({ modelKey: "m1", text: TAIL, at: 1000 });
    const brute = TAIL_RAW / 0.25;

    const at1250 = tracker.snapshot(1250).models[0];
    near(at1250?.currentTokPerSec ?? 0, brute * Math.exp(-0.25 / 2.5));

    const at2000 = tracker.snapshot(2000).models[0];
    near(at2000?.currentTokPerSec ?? 0, brute * Math.exp(-1 / 2.5));

    const at2250 = tracker.snapshot(2250).models[0];
    expect((at2250?.points.at(-1)?.rate ?? 0) < (at2000?.points.at(-1)?.rate ?? 0)).toBe(true);
    expect(at2250?.tokensInWindow).toBe(TAIL_RAW);
  });

  it("snaps the curve to zero after quietSec without events", () => {
    const tracker = createMeterTracker({ quietSec: 3, decayTauSec: 2.5 });
    tracker.ingestTextDelta({ modelKey: "m1", text: TAIL, at: 1000 });

    const at4000 = tracker.snapshot(4000).models[0];
    expect(at4000?.currentTokPerSec ?? 0).toBeGreaterThan(0);

    const at4250 = tracker.snapshot(4250).models[0];
    expect(at4250?.currentTokPerSec).toBe(0);
    expect(at4250?.points.at(-1)?.rate).toBe(0);
    expect(at4250?.tokensInWindow).toBe(TAIL_RAW);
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

    expect(tracker.snapshot(60000).totalTokensWindow).toBe(TAIL_RAW);
    expect(tracker.snapshot(60250).totalTokensWindow).toBe(TAIL_RAW);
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
    near(snap.models[0]?.currentTokPerSec ?? 0, TAIL_RAW * Math.exp(-1));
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

  it("does not inflate estimates when streaming text in small fragments", () => {
    const text =
      "El agente está escribiendo una respuesta larga con espacios, números 123 y puntuación.";
    const full = createMeterTracker();
    const fullTokens = full.ingestTextDelta({ modelKey: "m1", text, at: 1000 });
    expect(fullTokens).toBeCloseTo(estimateTokensDetailed(text, { modelKey: "m1" }).rawTokens, 10);

    const chunkings: string[][] = [
      Array.from(text),
      Array.from({ length: Math.ceil(text.length / 2) }, (_, i) => text.slice(i * 2, i * 2 + 2)),
      text.split(" ").map((part, index, parts) => (index < parts.length - 1 ? `${part} ` : part)),
      [" ", " ", " ", " ", " ", " ", " ", " ", " "],
    ];
    for (const chunks of chunkings) {
      const tracker = createMeterTracker();
      let returned = 0;
      chunks.forEach((chunk, index) => {
        const added = tracker.ingestTextDelta({
          modelKey: "m1",
          text: chunk,
          at: 1000 + index,
        });
        expect(added).toBeGreaterThanOrEqual(0);
        returned += added;
      });
      const snapshot = tracker.snapshot(1000 + chunks.length);
      const expected = estimateTokensDetailed(chunks.join(""), { modelKey: "m1" }).rawTokens;
      expect(snapshot.totalTokensWindow).toBeCloseTo(expected, 10);
      expect(returned).toBeCloseTo(expected, 10);
    }

    const onlySpaces = createMeterTracker();
    const spaceTokens = onlySpaces.ingestTextDelta({ modelKey: "m1", text: "     ", at: 1000 });
    const splitSpaces = createMeterTracker();
    let splitSpaceTokens = 0;
    for (let i = 0; i < 5; i += 1) {
      splitSpaceTokens += splitSpaces.ingestTextDelta({
        modelKey: "m1",
        text: " ",
        at: 1000 + i,
      });
    }
    expect(spaceTokens).toBeCloseTo(splitSpaceTokens, 10);
    expect(spaceTokens).toBeLessThanOrEqual(estimateTokens("     "));
  });

  it("supports measured token deltas and reports quality per series and point", () => {
    const tracker = createMeterTracker();
    tracker.ingestTextDelta({ modelKey: "estimated", text: "hola mundo", at: 1000 });
    tracker.ingestTokenDelta({
      modelKey: "measured",
      tokens: 42,
      at: 1000,
      source: "turn_token_usage",
    });
    tracker.ingestTokenDelta({
      modelKey: "mixed",
      tokens: 10,
      at: 1000,
      quality: "estimated",
    });
    tracker.ingestTokenDelta({ modelKey: "mixed", tokens: 20, at: 1000 });

    const snap = tracker.snapshot(1000);
    const estimated = snap.models.find((model) => model.modelKey === "estimated");
    expect(estimated).toMatchObject({
      quality: "estimated",
      estimated: true,
      lastSource: "text_estimate",
    });
    expect(estimated?.points.at(-1)?.quality).toBe("estimated");

    const measured = snap.models.find((model) => model.modelKey === "measured");
    expect(measured).toMatchObject({
      quality: "measured",
      estimated: false,
      lastSource: "turn_token_usage",
    });
    expect(measured?.points.at(-1)?.quality).toBe("measured");

    const mixed = snap.models.find((model) => model.modelKey === "mixed");
    expect(mixed).toMatchObject({ quality: "mixed", estimated: true });
    expect(mixed?.points.at(-1)?.quality).toBe("mixed");
    expect(snap).toMatchObject({ quality: "mixed", estimated: true });

    const onlyMeasured = createMeterTracker();
    onlyMeasured.ingestTokenDelta({ modelKey: "m", tokens: 5, at: 1000 });
    const measuredSnap = onlyMeasured.snapshot(1000);
    expect(measuredSnap).toMatchObject({ quality: "measured", estimated: false });
    expect(measuredSnap.totalPoints.at(-1)?.quality).toBe("measured");
  });

  it("prunes buckets outside the window on snapshot", () => {
    const tracker = createMeterTracker({ windowSec: 1, bucketMs: 100 });
    for (let i = 0; i < 200; i += 1) {
      tracker.ingestTextDelta({ modelKey: "m1", text: "x", at: i * 100 });
    }
    tracker.snapshot(1_000_000);
    const rewound = tracker.snapshot(0);
    expect(rewound.totalTokensWindow).toBe(0);
    expect(rewound.models.every((model) => model.tokensInWindow === 0)).toBe(true);
  });

  it("validates measured token deltas", () => {
    const tracker = createMeterTracker();
    expect(() => tracker.ingestTokenDelta({ modelKey: "m", tokens: -1, at: 1000 })).toThrow(
      RangeError,
    );
    expect(() => tracker.ingestTokenDelta({ modelKey: "m", tokens: Number.NaN, at: 1000 })).toThrow(
      RangeError,
    );
    expect(() =>
      tracker.ingestTokenDelta({ modelKey: "m", tokens: 1, at: Number.POSITIVE_INFINITY }),
    ).toThrow(RangeError);
  });
});
