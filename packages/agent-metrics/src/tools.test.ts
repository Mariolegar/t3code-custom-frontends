import { describe, expect, it } from "vite-plus/test";

import { computeToolStats, type ToolItemInput } from "./tools.ts";

const items: ToolItemInput[] = [
  { id: "cmd", type: "command_execution", status: "completed", startedAt: 1000, completedAt: 1300 },
  { id: "file", type: "file_change", status: "failed", startedAt: 1200, completedAt: 1500 },
  { id: "mcp", type: "mcp_tool_call", status: "running", startedAt: 1400 },
  {
    id: "web",
    type: "web_search",
    status: "completed",
    startedAt: 1600,
    completedAt: 1800,
    isRetry: true,
  },
  { id: "note", type: "notification", status: "completed", startedAt: 1000, completedAt: 1100 },
  {
    id: "buscar",
    tool: "buscar",
    type: "custom",
    status: "completed",
    startedAt: 900,
    completedAt: 1100,
  },
];

describe("computeToolStats", () => {
  it("normalizes tool rows, durations, offsets, and statuses", () => {
    const stats = computeToolStats(items, { now: 1700 });
    expect(stats.totalCount).toBe(5);
    expect(stats.tools.map((tool) => tool.id)).toEqual(["buscar", "cmd", "file", "mcp", "web"]);
    expect(stats.tools.map((tool) => tool.tool)).toEqual([
      "buscar",
      "command_execution",
      "file_change",
      "mcp_tool_call",
      "web_search",
    ]);
    expect(stats.statusCounts).toEqual({ ok: 2, error: 1, retry: 1, running: 1 });

    const cmd = stats.tools.find((tool) => tool.id === "cmd");
    expect(cmd).toMatchObject({
      status: "ok",
      rawStatus: "completed",
      durationMs: 300,
      offsetMs: 100,
      spanMs: 900,
      retry: false,
    });
    const web = stats.tools.find((tool) => tool.id === "web");
    expect(web).toMatchObject({ status: "retry", retry: true, durationMs: 200 });
    const mcp = stats.tools.find((tool) => tool.id === "mcp");
    expect(mcp).toMatchObject({
      status: "running",
      completedAtMs: null,
      durationMs: 300,
      offsetMs: 500,
    });
    expect(stats.timelineStartMs).toBe(900);
    expect(stats.timelineEndMs).toBe(1800);
    expect(stats.spanMs).toBe(900);
  });

  it("computes counts and percentiles overall and by tool", () => {
    const stats = computeToolStats(items, { now: 1700 });
    expect(stats.countsByTool).toEqual({
      buscar: 1,
      command_execution: 1,
      file_change: 1,
      mcp_tool_call: 1,
      web_search: 1,
    });
    expect(stats.byTool.map((group) => group.tool)).toEqual([
      "buscar",
      "command_execution",
      "file_change",
      "mcp_tool_call",
      "web_search",
    ]);
    const buscar = stats.byTool.find((group) => group.tool === "buscar");
    expect(buscar).toMatchObject({
      count: 1,
      ok: 1,
      error: 0,
      retry: 0,
      running: 0,
      totalDurationMs: 200,
      p50DurationMs: 200,
      p95DurationMs: 200,
    });
    const mcp = stats.byTool.find((group) => group.tool === "mcp_tool_call");
    expect(mcp).toMatchObject({ count: 1, running: 1, p50DurationMs: null, p95DurationMs: null });
    expect(stats.p50DurationMs).toBe(250);
    expect(stats.p95DurationMs).toBe(300);
  });

  it("detects real interval overlaps", () => {
    const stats = computeToolStats(items, { now: 1700 });
    expect(stats.overlaps).toEqual([
      { aId: "buscar", bId: "cmd", overlapMs: 100 },
      { aId: "cmd", bId: "file", overlapMs: 100 },
      { aId: "file", bId: "mcp", overlapMs: 100 },
      { aId: "mcp", bId: "web", overlapMs: 100 },
    ]);
  });

  it("filters items with a rolling window", () => {
    const stats = computeToolStats(items, { now: 1700, windowMs: 500 });
    expect(stats.totalCount).toBe(4);
    expect(stats.tools.map((tool) => tool.id)).toEqual(["cmd", "file", "mcp", "web"]);
  });

  it("maps contract statuses and timestamps without now", () => {
    const stats = computeToolStats([
      { type: "mcp_tool_call", status: "pending" },
      {
        type: "command_execution",
        status: "completed",
        startedAt: "2026-01-01T00:00:00.000Z",
        completedAt: "2026-01-01T00:00:02.000Z",
      },
      { type: "file_change", status: "interrupted", startedAt: 500, completedAt: 700 },
      {
        type: "dynamic_tool_call",
        status: "failed",
        startedAt: 800,
        completedAt: 900,
        attempts: 2,
      },
    ]);
    expect(stats.statusCounts).toEqual({ ok: 1, error: 2, retry: 0, running: 1 });
    const pending = stats.tools.find((tool) => tool.rawStatus === "pending");
    expect(pending).toMatchObject({ status: "running", startedAtMs: null, durationMs: null });
    const completed = stats.tools.find((tool) => tool.type === "command_execution");
    expect(completed).toMatchObject({
      status: "ok",
      durationMs: 2000,
      startedAtMs: Date.parse("2026-01-01T00:00:00.000Z"),
      completedAtMs: Date.parse("2026-01-01T00:00:02.000Z"),
    });
    const retried = stats.tools.find((tool) => tool.type === "dynamic_tool_call");
    expect(retried).toMatchObject({ status: "error", retry: true, retried: true });
  });

  it("returns an empty result for unrelated items", () => {
    const stats = computeToolStats([{ type: "assistant_message", status: "completed" }]);
    expect(stats.totalCount).toBe(0);
    expect(stats.tools).toHaveLength(0);
    expect(stats.p50DurationMs).toBeNull();
    expect(stats.timelineStartMs).toBeNull();
    expect(stats.spanMs).toBe(0);
  });

  it("deduplicates repeated ids deterministically", () => {
    const stats = computeToolStats([
      { id: "same", type: "web_search", status: "completed", startedAt: 1000, completedAt: 1100 },
      { id: "same", type: "web_search", status: "completed", startedAt: 1200, completedAt: 1300 },
    ]);
    expect(stats.tools.map((tool) => tool.id)).toEqual(["same", "same#1"]);
  });

  it("counts dynamic_tool items with the real contract shape and toolName", () => {
    const stats = computeToolStats([
      {
        id: "dyn-1",
        type: "dynamic_tool",
        toolName: "read_file",
        input: { path: "src/app.ts" },
        output: { ok: true },
        status: "completed",
        startedAt: { epochMilliseconds: 1000 },
        completedAt: { epochMilliseconds: 1250 },
      },
      {
        id: "dyn-2",
        type: "dynamic_tool",
        toolName: null,
        input: {},
        status: "running",
        startedAt: 1300,
      },
    ]);
    expect(stats.totalCount).toBe(2);
    expect(stats.tools.map((tool) => tool.tool)).toEqual(["read_file", "dynamic_tool"]);
    expect(stats.tools[0]).toMatchObject({
      id: "dyn-1",
      type: "dynamic_tool",
      status: "ok",
      durationMs: 250,
    });
    expect(stats.countsByTool).toEqual({ dynamic_tool: 1, read_file: 1 });
  });

  it("keeps error counts when a failed tool was retried", () => {
    const stats = computeToolStats([
      {
        id: "flaky",
        type: "command_execution",
        status: "failed",
        attempts: 3,
        startedAt: 1000,
        completedAt: 1100,
      },
    ]);
    expect(stats.statusCounts).toEqual({ ok: 0, error: 1, retry: 0, running: 0 });
    expect(stats.tools[0]).toMatchObject({
      status: "error",
      rawStatus: "failed",
      retry: true,
      retried: true,
    });
    expect(stats.byTool[0]).toMatchObject({ count: 1, error: 1, retry: 0 });
  });
});
