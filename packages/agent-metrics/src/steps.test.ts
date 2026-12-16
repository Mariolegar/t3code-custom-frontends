import { describe, expect, it } from "vite-plus/test";

import { computeStepBreakdown, type StepItemInput } from "./steps.ts";
import { estimateTokens } from "./tokens.ts";

const piensoTokens = estimateTokens("pienso");
const respuestaTokens = estimateTokens("respuesta final");

const items: StepItemInput[] = [
  { id: "u1", type: "user_message", startedAt: 1000, completedAt: 1000, turnId: "t1" },
  { id: "r1", type: "reasoning", startedAt: 1100, completedAt: 1400, tokens: 40, turnId: "t1" },
  {
    id: "a1",
    type: "assistant_message",
    startedAt: 1500,
    completedAt: 1700,
    outputTokens: 60,
    turnId: "t1",
  },
  {
    id: "c1",
    type: "command_execution",
    startedAt: 1600,
    completedAt: 1800,
    tokens: 10,
    turnId: "t1",
  },
  { id: "u2", type: "user_message", startedAt: 5000, turnId: "t2" },
  { id: "r2", type: "reasoning", startedAt: 5200, completedAt: 5500, text: "pienso", turnId: "t2" },
  {
    id: "a2",
    type: "assistant_message",
    startedAt: 5600,
    completedAt: 5800,
    text: "respuesta final",
    turnId: "t2",
  },
  { id: "err", type: "error", startedAt: 5700, turnId: "t2" },
];

describe("computeStepBreakdown", () => {
  it("breaks down reasoning, output, and tool steps", () => {
    const result = computeStepBreakdown(items);
    expect(result.steps.map((step) => step.id)).toEqual(["r1", "a1", "c1", "r2", "a2"]);
    expect(result.steps.map((step) => step.kind)).toEqual([
      "reasoning",
      "output",
      "tool",
      "reasoning",
      "output",
    ]);
    expect(result.steps.map((step) => step.tokensSource)).toEqual([
      "reported",
      "reported",
      "reported",
      "estimated",
      "estimated",
    ]);
    expect(result.steps[3]?.tokens).toBe(piensoTokens);
    expect(result.steps[4]?.tokens).toBe(respuestaTokens);
    expect(result.tokenQuality).toBe("mixed");

    expect(result.totals.reasoningTokens).toBe(40 + piensoTokens);
    expect(result.totals.outputTokens).toBe(60 + respuestaTokens);
    expect(result.totals.toolTokens).toBe(10);
    expect(result.totals.totalTokens).toBe(110 + piensoTokens + respuestaTokens);
    expect(result.totals.toolCallCount).toBe(1);
    expect(result.totals.reasoningRatio).toBeCloseTo(
      (40 + piensoTokens) / (100 + piensoTokens + respuestaTokens),
      10,
    );
  });

  it("computes per-turn tokens, durations, and TTFT", () => {
    const result = computeStepBreakdown(items);
    expect(result.turns).toHaveLength(2);
    const [t1, t2] = result.turns;
    expect(t1).toMatchObject({
      turnId: "t1",
      tokens: 110,
      reasoningTokens: 40,
      outputTokens: 60,
      toolTokens: 10,
      reasoningRatio: 0.4,
      toolCallCount: 1,
      startedAtMs: 1000,
      endedAtMs: 1800,
      durationMs: 800,
      ttftMs: 100,
      ttftSource: "measured",
      tokenQuality: "measured",
    });
    expect(t2).toMatchObject({
      turnId: "t2",
      tokens: piensoTokens + respuestaTokens,
      reasoningTokens: piensoTokens,
      outputTokens: respuestaTokens,
      toolTokens: 0,
      toolCallCount: 0,
      startedAtMs: 5000,
      endedAtMs: 5800,
      durationMs: 800,
      ttftMs: 200,
      ttftSource: "measured",
      tokenQuality: "estimated",
    });
    expect(result.ttft).toEqual({ p50Ms: 150, p95Ms: 195, sampleCount: 2 });
    expect(result.durations).toEqual({
      reasoningMs: 600,
      outputMs: 400,
      toolMs: 200,
      totalStepMs: 1200,
    });
  });

  it("supports injected turn starts, reported TTFT, and running steps", () => {
    const result = computeStepBreakdown(
      [
        {
          id: "r",
          type: "reasoning",
          turnId: "tx",
          startedAt: 2000,
          text: "x",
          status: "running",
        },
      ],
      { now: 2500, turnStarts: { tx: 1500 }, ttftByTurn: { tx: 120 } },
    );
    const step = result.steps[0];
    expect(step).toMatchObject({
      durationMs: 500,
      completedAtMs: null,
      tokensSource: "estimated",
      tokens: estimateTokens("x"),
    });
    expect(result.turns[0]).toMatchObject({
      turnId: "tx",
      startedAtMs: 1500,
      endedAtMs: 2500,
      durationMs: 1000,
      ttftMs: 120,
      ttftSource: "reported",
      tokenQuality: "estimated",
    });
    expect(result.ttft).toEqual({ p50Ms: 120, p95Ms: 120, sampleCount: 1 });
  });

  it("prefers item ttftMs and estimates tool input tokens", () => {
    const result = computeStepBreakdown([
      { id: "u", type: "user_message", startedAt: 1000, turnId: "t" },
      {
        id: "r",
        type: "reasoning",
        startedAt: 1050,
        completedAt: 1200,
        turnId: "t",
        ttftMs: 75,
        text: "hola",
      },
      {
        id: "c",
        type: "command_execution",
        turnId: "t",
        input: "grep -R foo .",
        status: "running",
      },
    ]);
    expect(result.turns[0]?.ttftMs).toBe(75);
    expect(result.turns[0]?.ttftSource).toBe("reported");
    const toolStep = result.steps.find((step) => step.kind === "tool");
    expect(toolStep?.tokens).toBe(estimateTokens("grep -R foo ."));
    expect(toolStep?.durationMs).toBeNull();
    expect(result.turns[0]?.startedAtMs).toBe(1000);
    expect(result.turns[0]?.endedAtMs).toBe(1200);
  });

  it("returns null TTFT without timestamps or explicit data", () => {
    const result = computeStepBreakdown([
      { id: "r", type: "reasoning", runId: "run-1", text: "pienso" },
    ]);
    expect(result.turns[0]).toMatchObject({
      turnId: "run-1",
      startedAtMs: null,
      endedAtMs: null,
      durationMs: null,
      ttftMs: null,
      ttftSource: null,
      tokens: estimateTokens("pienso"),
    });
    expect(result.ttft).toEqual({ p50Ms: null, p95Ms: null, sampleCount: 0 });
  });

  it("handles empty input", () => {
    const result = computeStepBreakdown([]);
    expect(result.steps).toEqual([]);
    expect(result.turns).toEqual([]);
    expect(result.totals).toEqual({
      reasoningTokens: 0,
      outputTokens: 0,
      toolTokens: 0,
      totalTokens: 0,
      reasoningRatio: null,
      toolCallCount: 0,
    });
    expect(result.ttft).toEqual({ p50Ms: null, p95Ms: null, sampleCount: 0 });
    expect(result.tokenQuality).toBe("estimated");
  });

  it("includes a turn with only a user message for duration tracking", () => {
    const result = computeStepBreakdown([
      { type: "user_message", turnId: "solo", startedAt: 1000, completedAt: 1000 },
    ]);
    expect(result.steps).toHaveLength(0);
    expect(result.turns).toHaveLength(1);
    expect(result.turns[0]).toMatchObject({
      turnId: "solo",
      tokens: 0,
      durationMs: 0,
      ttftMs: null,
      tokenQuality: "estimated",
    });
  });
});
