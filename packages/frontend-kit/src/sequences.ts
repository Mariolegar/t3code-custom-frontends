import type {
  OrchestrationV2ShellStreamItem,
  OrchestrationV2ThreadStreamItem,
} from "@t3tools/contracts";

export interface StreamSequenceUpdate {
  readonly sequence: number | undefined;
  readonly reset?: true;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export function threadStreamItemSequenceUpdate(raw: unknown): StreamSequenceUpdate {
  if (!isRecord(raw)) return { sequence: undefined };
  if (raw.kind === "snapshot" && typeof raw.snapshotSequence === "number") {
    return { sequence: raw.snapshotSequence, reset: true };
  }
  if (raw.kind !== "synchronized" && typeof raw.sequence === "number") {
    return { sequence: raw.sequence };
  }
  return { sequence: undefined };
}

export function shellStreamItemSequenceUpdate(raw: unknown): StreamSequenceUpdate {
  if (!isRecord(raw)) return { sequence: undefined };
  if (raw.kind === "snapshot") {
    // Enrichment refreshes are partial snapshots carrying the latest application sequence;
    // they must leave the resume cursor alone (see ShellStream.ts / shellReducer.ts).
    if (raw.resolvedRepositoryIdentityRoots !== undefined) return { sequence: undefined };
    const snapshot = raw.snapshot;
    if (isRecord(snapshot) && typeof snapshot.snapshotSequence === "number") {
      return { sequence: snapshot.snapshotSequence, reset: true };
    }
    return { sequence: undefined };
  }
  if (typeof raw.sequence === "number") {
    return { sequence: raw.sequence };
  }
  if (raw.kind === "synchronized" && typeof raw.throughSequence === "number") {
    return { sequence: raw.throughSequence };
  }
  return { sequence: undefined };
}

export function advanceStreamSequence(
  current: number | undefined,
  update: StreamSequenceUpdate,
): number | undefined {
  if (update.sequence === undefined) return current;
  if (update.reset === true || current === undefined) return update.sequence;
  return Math.max(current, update.sequence);
}

export function threadStreamItemSequence(
  item: OrchestrationV2ThreadStreamItem,
): number | undefined {
  return threadStreamItemSequenceUpdate(item).sequence;
}

export function shellStreamItemSequence(item: OrchestrationV2ShellStreamItem): number | undefined {
  return shellStreamItemSequenceUpdate(item).sequence;
}
