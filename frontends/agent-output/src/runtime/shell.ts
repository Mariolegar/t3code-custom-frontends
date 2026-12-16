import type { OrchestrationV2ShellSnapshot, OrchestrationV2ThreadShell } from "@t3tools/contracts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

function nextSequence(
  current: OrchestrationV2ShellSnapshot,
  item: Record<string, unknown>,
): number {
  return typeof item.sequence === "number"
    ? Math.max(current.snapshotSequence, item.sequence)
    : current.snapshotSequence;
}

function replaceThreadInList(
  threads: readonly OrchestrationV2ThreadShell[],
  thread: OrchestrationV2ThreadShell,
): OrchestrationV2ThreadShell[] {
  let found = false;
  const next = threads.map((candidate) => {
    if (candidate.id !== thread.id) return candidate;
    found = true;
    return thread;
  });
  if (!found) next.push(thread);
  return next;
}

export function applyShellStreamItem(
  current: OrchestrationV2ShellSnapshot | null,
  item: unknown,
): OrchestrationV2ShellSnapshot | null {
  if (!isRecord(item) || typeof item.kind !== "string") return current;

  switch (item.kind) {
    case "snapshot": {
      const snapshot = item.snapshot;
      if (
        !isRecord(snapshot) ||
        !Array.isArray(snapshot.projects) ||
        !Array.isArray(snapshot.threads) ||
        !Array.isArray(snapshot.archivedThreads)
      ) {
        return current;
      }
      return snapshot as unknown as OrchestrationV2ShellSnapshot;
    }
    case "project.updated": {
      if (current === null || !isRecord(item.project) || typeof item.project.id !== "string") {
        return current;
      }
      const project = item.project as unknown as OrchestrationV2ShellSnapshot["projects"][number];
      const exists = current.projects.some((candidate) => candidate.id === project.id);
      const projects = exists
        ? current.projects.map((candidate) => (candidate.id === project.id ? project : candidate))
        : [...current.projects, project];
      return { ...current, projects, snapshotSequence: nextSequence(current, item) };
    }
    case "project.removed": {
      if (current === null || typeof item.projectId !== "string") return current;
      return {
        ...current,
        projects: current.projects.filter((project) => String(project.id) !== item.projectId),
        snapshotSequence: nextSequence(current, item),
      };
    }
    case "thread.updated": {
      if (current === null || !isRecord(item.thread) || typeof item.thread.id !== "string") {
        return current;
      }
      const thread = item.thread as unknown as OrchestrationV2ThreadShell;
      const id = String(thread.id);
      const active = current.threads.filter((candidate) => String(candidate.id) !== id);
      const archived = current.archivedThreads.filter((candidate) => String(candidate.id) !== id);
      const target = item.location === "archive" ? archived : active;
      const updated = replaceThreadInList(target, thread);
      return {
        ...current,
        threads: item.location === "archive" ? active : updated,
        archivedThreads: item.location === "archive" ? updated : archived,
        snapshotSequence: nextSequence(current, item),
      };
    }
    case "thread.removed": {
      if (current === null || typeof item.threadId !== "string") return current;
      return {
        ...current,
        threads: current.threads.filter((thread) => String(thread.id) !== item.threadId),
        archivedThreads: current.archivedThreads.filter(
          (thread) => String(thread.id) !== item.threadId,
        ),
        snapshotSequence: nextSequence(current, item),
      };
    }
    case "thread.patched": {
      if (current === null || typeof item.threadId !== "string" || !isRecord(item.patch)) {
        return current;
      }
      const definedPatch = Object.fromEntries(
        Object.entries(item.patch).filter(([, value]) => value !== undefined),
      );
      const patchThread = (thread: OrchestrationV2ThreadShell): OrchestrationV2ThreadShell =>
        String(thread.id) === item.threadId
          ? ({ ...thread, ...definedPatch } as OrchestrationV2ThreadShell)
          : thread;
      return {
        ...current,
        threads: current.threads.map(patchThread),
        archivedThreads: current.archivedThreads.map(patchThread),
        snapshotSequence: nextSequence(current, item),
      };
    }
    default:
      return current;
  }
}
