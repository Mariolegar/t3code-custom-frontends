import { percentile } from "./stats.ts";
import { toEpochMs, type TimestampInput } from "./time.ts";

export type ToolCallStatus = "ok" | "error" | "retry" | "running";

export interface ToolItemInput {
  id?: string | undefined;
  type?: string | undefined;
  tool?: string | undefined;
  toolName?: string | null | undefined;
  name?: string | undefined;
  input?: unknown;
  output?: unknown;
  title?: string | null | undefined;
  status?: string | null | undefined;
  startedAt?: TimestampInput;
  completedAt?: TimestampInput;
  updatedAt?: TimestampInput;
  agent?: string | null | undefined;
  subagentId?: string | null | undefined;
  isRetry?: boolean | undefined;
  retry?: unknown;
  attempts?: number | undefined;
  parentItemId?: string | null | undefined;
}

export interface ToolStatsOptions {
  now?: number | undefined;
  windowMs?: number | undefined;
}

export interface ToolCallStat {
  id: string;
  tool: string;
  type: string;
  agent: string | null;
  status: ToolCallStatus;
  rawStatus: string | null;
  retry: boolean;
  retried: boolean;
  startedAtMs: number | null;
  completedAtMs: number | null;
  durationMs: number | null;
  offsetMs: number;
  spanMs: number;
}

export interface ToolGroupStats {
  tool: string;
  count: number;
  ok: number;
  error: number;
  retry: number;
  running: number;
  totalDurationMs: number;
  p50DurationMs: number | null;
  p95DurationMs: number | null;
}

export interface ToolOverlap {
  aId: string;
  bId: string;
  overlapMs: number;
}

export interface ToolStats {
  tools: readonly ToolCallStat[];
  countsByTool: Readonly<Record<string, number>>;
  byTool: readonly ToolGroupStats[];
  totalCount: number;
  statusCounts: {
    ok: number;
    error: number;
    retry: number;
    running: number;
  };
  p50DurationMs: number | null;
  p95DurationMs: number | null;
  timelineStartMs: number | null;
  timelineEndMs: number | null;
  spanMs: number;
  overlaps: readonly ToolOverlap[];
}

const TOOL_ITEM_TYPES = new Set([
  "command_execution",
  "file_change",
  "mcp_tool_call",
  "dynamic_tool",
  "dynamic_tool_call",
  "collab_agent_tool_call",
  "web_search",
  "image_view",
  "file_search",
  "tool_call",
  "tool",
]);

function normalizeRawStatus(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function baseStatus(rawStatus: string | null, hasCompletedAt: boolean): ToolCallStatus {
  if (rawStatus === null) return hasCompletedAt ? "ok" : "running";
  switch (rawStatus.toLowerCase()) {
    case "completed":
    case "complete":
    case "ok":
    case "success":
    case "succeeded":
      return "ok";
    case "failed":
    case "failure":
    case "error":
    case "declined":
    case "cancelled":
    case "canceled":
    case "interrupted":
      return "error";
    case "retry":
      return "retry";
    case "running":
    case "inprogress":
    case "in_progress":
    case "pending":
    case "idle":
    case "waiting":
    case "starting":
    case "queued":
      return "running";
    default:
      return hasCompletedAt ? "ok" : "running";
  }
}

function isToolItem(item: ToolItemInput): boolean {
  if (typeof item.tool === "string" && item.tool.trim().length > 0) return true;
  if (typeof item.name === "string" && item.name.trim().length > 0) return true;
  if (typeof item.type !== "string") return false;
  const type = item.type.trim().toLowerCase();
  return TOOL_ITEM_TYPES.has(type) || type.endsWith("_tool_call") || type.endsWith("_execution");
}

interface WorkingRow extends ToolCallStat {
  inputIndex: number;
  intervalEndMs: number | null;
  finalizedDurationMs: number | null;
}

function buildRow(
  item: ToolItemInput,
  inputIndex: number,
  usedIds: Set<string>,
): WorkingRow | null {
  if (!isToolItem(item)) return null;
  const type = typeof item.type === "string" && item.type.trim().length > 0 ? item.type : "tool";
  const explicitTool =
    (typeof item.tool === "string" && item.tool.trim().length > 0 ? item.tool : undefined) ??
    (typeof item.name === "string" && item.name.trim().length > 0 ? item.name : undefined) ??
    (typeof item.toolName === "string" && item.toolName.trim().length > 0
      ? item.toolName
      : undefined);
  const tool = explicitTool ?? type;
  const rawId =
    typeof item.id === "string" && item.id.trim().length > 0 ? item.id : `tool-${inputIndex}`;
  const id = usedIds.has(rawId) ? `${rawId}#${inputIndex}` : rawId;
  usedIds.add(id);

  const rawStatus = normalizeRawStatus(item.status);
  const startedAtMs = toEpochMs(item.startedAt);
  const completedAtMs = toEpochMs(item.completedAt);
  const retryFlag =
    rawStatus?.toLowerCase() === "retry" ||
    item.isRetry === true ||
    item.retry != null ||
    (typeof item.attempts === "number" && item.attempts > 1);
  const normalizedStatus = baseStatus(rawStatus, completedAtMs !== null);
  const status: ToolCallStatus =
    normalizedStatus === "error" ? "error" : retryFlag ? "retry" : normalizedStatus;
  const agent =
    (typeof item.agent === "string" && item.agent.trim().length > 0 ? item.agent : undefined) ??
    (typeof item.subagentId === "string" && item.subagentId.trim().length > 0
      ? item.subagentId
      : undefined) ??
    null;

  return {
    id,
    tool,
    type,
    agent,
    status,
    rawStatus,
    retry: retryFlag,
    retried: retryFlag,
    startedAtMs,
    completedAtMs,
    durationMs: null,
    offsetMs: 0,
    spanMs: 0,
    inputIndex,
    intervalEndMs: completedAtMs,
    finalizedDurationMs: null,
  };
}

function sortedRecord(entries: ReadonlyMap<string, number>): Record<string, number> {
  return Object.fromEntries(
    [...entries.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

export function computeToolStats(
  items: readonly ToolItemInput[],
  options: ToolStatsOptions = {},
): ToolStats {
  const usedIds = new Set<string>();
  let rows: WorkingRow[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item === undefined) continue;
    const row = buildRow(item, index, usedIds);
    if (row !== null) rows.push(row);
  }

  let anchorMs: number;
  if (options.now !== undefined && Number.isFinite(options.now)) {
    anchorMs = options.now;
  } else {
    let maxTime: number | null = null;
    for (const row of rows) {
      const candidate = row.completedAtMs ?? row.startedAtMs;
      if (candidate !== null && (maxTime === null || candidate > maxTime)) maxTime = candidate;
    }
    anchorMs = maxTime ?? 0;
  }

  if (options.windowMs !== undefined && Number.isFinite(options.windowMs) && options.windowMs > 0) {
    const windowStart = anchorMs - options.windowMs;
    rows = rows.filter((row) => {
      const rowStart = row.startedAtMs ?? row.completedAtMs ?? anchorMs;
      const rowEnd =
        row.completedAtMs ?? (row.status === "running" ? anchorMs : row.startedAtMs) ?? anchorMs;
      return rowStart <= anchorMs && rowEnd >= windowStart;
    });
  }

  let timelineStartMs: number | null = null;
  let timelineEndMs: number | null = null;
  for (const row of rows) {
    const endForInterval =
      row.completedAtMs ??
      (row.status === "running" && options.now !== undefined ? options.now : row.startedAtMs);
    row.intervalEndMs = endForInterval;
    if (
      row.startedAtMs !== null &&
      row.completedAtMs !== null &&
      row.completedAtMs >= row.startedAtMs
    ) {
      row.durationMs = row.completedAtMs - row.startedAtMs;
      if (row.status !== "running") row.finalizedDurationMs = row.durationMs;
    } else if (
      row.startedAtMs !== null &&
      row.status === "running" &&
      options.now !== undefined &&
      options.now >= row.startedAtMs
    ) {
      row.durationMs = options.now - row.startedAtMs;
    }
    if (row.startedAtMs !== null) {
      timelineStartMs =
        timelineStartMs === null ? row.startedAtMs : Math.min(timelineStartMs, row.startedAtMs);
    }
    if (endForInterval !== null) {
      timelineEndMs =
        timelineEndMs === null ? endForInterval : Math.max(timelineEndMs, endForInterval);
    }
  }
  const spanMs =
    timelineStartMs !== null && timelineEndMs !== null && timelineEndMs >= timelineStartMs
      ? timelineEndMs - timelineStartMs
      : 0;

  rows.sort((a, b) => {
    const aStart = a.startedAtMs ?? Number.POSITIVE_INFINITY;
    const bStart = b.startedAtMs ?? Number.POSITIVE_INFINITY;
    if (aStart !== bStart) return aStart - bStart;
    return a.inputIndex - b.inputIndex;
  });

  for (const row of rows) {
    row.offsetMs =
      row.startedAtMs !== null && timelineStartMs !== null
        ? Math.max(0, row.startedAtMs - timelineStartMs)
        : 0;
    row.spanMs = spanMs;
  }

  const statusCounts = { ok: 0, error: 0, retry: 0, running: 0 };
  const countsMap = new Map<string, number>();
  const groupMap = new Map<
    string,
    {
      count: number;
      ok: number;
      error: number;
      retry: number;
      running: number;
      totalDurationMs: number;
      durations: number[];
    }
  >();
  const allDurations: number[] = [];

  for (const row of rows) {
    statusCounts[row.status] += 1;
    countsMap.set(row.tool, (countsMap.get(row.tool) ?? 0) + 1);
    let group = groupMap.get(row.tool);
    if (group === undefined) {
      group = {
        count: 0,
        ok: 0,
        error: 0,
        retry: 0,
        running: 0,
        totalDurationMs: 0,
        durations: [],
      };
      groupMap.set(row.tool, group);
    }
    group.count += 1;
    group[row.status] += 1;
    if (row.durationMs !== null) group.totalDurationMs += row.durationMs;
    if (row.finalizedDurationMs !== null) {
      group.durations.push(row.finalizedDurationMs);
      allDurations.push(row.finalizedDurationMs);
    }
  }

  const byTool: ToolGroupStats[] = [...groupMap.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([tool, group]) => ({
      tool,
      count: group.count,
      ok: group.ok,
      error: group.error,
      retry: group.retry,
      running: group.running,
      totalDurationMs: group.totalDurationMs,
      p50DurationMs: percentile(group.durations, 0.5),
      p95DurationMs: percentile(group.durations, 0.95),
    }));

  const overlaps: ToolOverlap[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const a = rows[i];
    if (a === undefined || a.startedAtMs === null || a.intervalEndMs === null) continue;
    for (let j = i + 1; j < rows.length; j += 1) {
      const b = rows[j];
      if (b === undefined || b.startedAtMs === null || b.intervalEndMs === null) continue;
      const start = Math.max(a.startedAtMs, b.startedAtMs);
      const end = Math.min(a.intervalEndMs, b.intervalEndMs);
      if (end > start) overlaps.push({ aId: a.id, bId: b.id, overlapMs: end - start });
    }
  }

  const tools: ToolCallStat[] = rows.map(
    ({
      inputIndex: _inputIndex,
      intervalEndMs: _intervalEndMs,
      finalizedDurationMs: _finalized,
      ...row
    }) => row,
  );

  return {
    tools,
    countsByTool: sortedRecord(countsMap),
    byTool,
    totalCount: rows.length,
    statusCounts,
    p50DurationMs: percentile(allDurations, 0.5),
    p95DurationMs: percentile(allDurations, 0.95),
    timelineStartMs,
    timelineEndMs,
    spanMs,
    overlaps,
  };
}
