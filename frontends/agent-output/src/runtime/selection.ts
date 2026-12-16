import type { OrchestrationV2ShellThreadStatus } from "@t3tools/contracts";

import type { ThreadSummary } from "../data/types.ts";

const ACTIVE_THREAD_STATUSES: ReadonlySet<OrchestrationV2ShellThreadStatus> = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
]);

export function selectInitialThreadId(
  threads: readonly ThreadSummary[],
  requestedThreadId: string | null = null,
): string | null {
  if (requestedThreadId !== null && requestedThreadId.length > 0) {
    const requested = threads.find((thread) => thread.id === requestedThreadId);
    if (requested !== undefined) return requested.id;
  }
  const active = threads.find(
    (thread) =>
      !thread.archived &&
      (thread.activeRunId !== null || ACTIVE_THREAD_STATUSES.has(thread.status)),
  );
  if (active !== undefined) return active.id;
  const live = threads.find((thread) => !thread.archived);
  return live?.id ?? threads[0]?.id ?? null;
}

export function reconcileSelectedThreadId(
  threads: readonly ThreadSummary[],
  requestedThreadId: string | null,
  currentThreadId: string | null,
): string | null {
  if (requestedThreadId !== null && requestedThreadId.length > 0) {
    const requested = threads.find((thread) => thread.id === requestedThreadId);
    return requested?.id ?? selectInitialThreadId(threads);
  }
  if (currentThreadId !== null && threads.some((thread) => thread.id === currentThreadId)) {
    return currentThreadId;
  }
  return selectInitialThreadId(threads);
}
