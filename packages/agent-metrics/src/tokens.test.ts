import { describe, expect, it } from "vite-plus/test";

import {
  blendCalibrationFactor,
  computeCalibrationFactor,
  estimateTokens,
  estimateTokensDetailed,
  inferModelFamily,
  normalizeCalibrationFactor,
} from "./tokens.ts";

describe("estimateTokens", () => {
  it("returns zero for empty text", () => {
    expect(estimateTokens("")).toBe(0);
    const detail = estimateTokensDetailed("");
    expect(detail).toMatchObject({ tokens: 0, rawTokens: 0, characters: 0, estimated: true });
  });

  it("estimates Spanish prose with a plausible order of magnitude", () => {
    const text =
      "El agente está escribiendo una respuesta larga en español sobre telemetría de tokens.";
    const tokens = estimateTokens(text);
    expect(tokens).toBeGreaterThan(10);
    expect(tokens).toBeLessThan(text.length);
    expect(estimateTokens(text + " " + text)).toBeGreaterThan(tokens);
  });

  it("estimates code and JSON with more punctuation density", () => {
    const code = "const total = items.reduce((sum, item) => sum + item.tokens, 0);";
    const json = '{"model":"claude-sonnet-4","tokens":1234,"ok":true,"items":[1,2,3]}';
    expect(estimateTokens(code)).toBeGreaterThan(5);
    expect(estimateTokens(json)).toBeGreaterThan(10);
    expect(estimateTokens(json)).toBeLessThanOrEqual(json.length);
  });

  it("handles whitespace-only text and unicode safely", () => {
    expect(estimateTokens("   ")).toBe(1);
    expect(estimateTokens("\n\n")).toBe(1);
    expect(estimateTokens("hola 🌍 你好")).toBeGreaterThan(0);
  });

  it("infers family from hint fields and applies family factors", () => {
    expect(inferModelFamily({ model: "claude-sonnet-4" })).toBe("anthropic");
    expect(inferModelFamily({ providerInstanceId: "openai-main" })).toBe("openai");
    expect(inferModelFamily({ modelKey: "gemini-2.5-pro" })).toBe("google");
    expect(inferModelFamily({ model: "grok-4" })).toBe("other");
    expect(inferModelFamily(undefined)).toBe("unknown");
    expect(inferModelFamily({ model: "x", family: "google" })).toBe("google");

    const text = "hola mundo";
    const unknown = estimateTokensDetailed(text);
    const google = estimateTokensDetailed(text, { family: "google" });
    expect(google.familyFactor).toBeGreaterThan(unknown.familyFactor);
    expect(google.rawTokens).toBeGreaterThan(unknown.rawTokens);
  });

  it("applies and calibrates a calibration factor", () => {
    const text = "const answer = 42;\nconsole.log(answer);";
    const base = estimateTokensDetailed(text);
    const calibrated = estimateTokensDetailed(text, { calibrationFactor: 2 });
    expect(calibrated.rawTokens).toBeCloseTo(base.rawTokens * 2, 6);
    expect(calibrated.calibrationFactor).toBe(2);
    expect(calibrated.tokens).toBe(Math.max(1, Math.round(base.rawTokens * 2)));

    expect(normalizeCalibrationFactor(undefined)).toBe(1);
    expect(normalizeCalibrationFactor(Number.NaN)).toBe(1);
    expect(normalizeCalibrationFactor(-3)).toBe(1);
    expect(normalizeCalibrationFactor(99)).toBe(4);
    expect(normalizeCalibrationFactor(0.01)).toBe(0.25);

    expect(computeCalibrationFactor(100, 120)).toBeCloseTo(1.2, 6);
    expect(computeCalibrationFactor(0, 120)).toBeNull();
    expect(computeCalibrationFactor(100, -1)).toBeNull();

    expect(blendCalibrationFactor(1, 100, 150, 0.2)).toBeCloseTo(1.1, 6);
    expect(blendCalibrationFactor(1.1, 0, 0, 0.2)).toBe(1.1);
    expect(blendCalibrationFactor(undefined, 100, 100)).toBe(1);
  });

  it("marks every estimate as estimated", () => {
    const detail = estimateTokensDetailed("texto de prueba");
    expect(detail.estimated).toBe(true);
    expect(detail.characters).toBe("texto de prueba".length);
  });
});
