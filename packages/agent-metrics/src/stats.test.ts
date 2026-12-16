import { describe, expect, it } from "vite-plus/test";

import { percentile } from "./stats.ts";
import { toEpochMs } from "./time.ts";

describe("percentile", () => {
  it("returns null for an empty sample", () => {
    expect(percentile([], 0.5)).toBeNull();
  });

  it("uses linear interpolation on sorted values", () => {
    expect(percentile([100, 200, 300, 400], 0.5)).toBe(250);
    expect(percentile([400, 100, 300, 200], 0.95)).toBeCloseTo(385, 6);
    expect(percentile([50], 0.95)).toBe(50);
    expect(percentile([10, 20], 0)).toBe(10);
    expect(percentile([10, 20], 1)).toBe(20);
    expect(percentile([10, 20], 2)).toBe(20);
  });
});

describe("toEpochMs", () => {
  it("parses numbers, epoch-millisecond objects, and ISO strings", () => {
    expect(toEpochMs(1234)).toBe(1234);
    expect(toEpochMs({ epochMilliseconds: 5678 })).toBe(5678);
    expect(toEpochMs({ epochMillis: 9012 })).toBe(9012);
    expect(toEpochMs("2026-01-01T00:00:01.000Z")).toBe(Date.parse("2026-01-01T00:00:01.000Z"));
  });

  it("returns null for missing or invalid values", () => {
    expect(toEpochMs(null)).toBeNull();
    expect(toEpochMs(undefined)).toBeNull();
    expect(toEpochMs("not a date")).toBeNull();
    expect(toEpochMs(Number.NaN)).toBeNull();
    expect(toEpochMs({ epochMilliseconds: Number.NaN })).toBeNull();
  });
});
