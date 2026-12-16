import type { OrchestrationV2ThreadStreamItem } from "@t3tools/contracts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export function isThreadStreamItem(value: unknown): value is OrchestrationV2ThreadStreamItem {
  if (!isRecord(value) || typeof value.kind !== "string") return false;
  switch (value.kind) {
    case "synchronized":
      return true;
    case "snapshot":
      return typeof value.snapshotSequence === "number" && isRecord(value.projection);
    case "unknown-event":
      return typeof value.sequence === "number" && typeof value.eventType === "string";
    case "event":
      return (
        typeof value.sequence === "number" &&
        isRecord(value.event) &&
        typeof value.event.type === "string"
      );
    case "text-delta":
      return (
        typeof value.sequence === "number" &&
        typeof value.offset === "number" &&
        typeof value.chunk === "string"
      );
    default:
      return false;
  }
}

export type ThreadStreamClassification =
  | { readonly action: "ignore"; readonly sequence: number | null }
  | {
      readonly action: "reset";
      readonly sequence: number;
      readonly item: OrchestrationV2ThreadStreamItem;
    }
  | {
      readonly action: "apply";
      readonly sequence: number;
      readonly item: OrchestrationV2ThreadStreamItem;
      readonly delta: boolean;
    };

export function classifyThreadStreamItem(
  currentSequence: number | null,
  raw: unknown,
): ThreadStreamClassification {
  if (!isThreadStreamItem(raw)) {
    return { action: "ignore", sequence: currentSequence };
  }
  if (raw.kind === "snapshot") {
    return { action: "reset", sequence: raw.snapshotSequence, item: raw };
  }
  if (raw.kind === "synchronized") {
    return { action: "ignore", sequence: currentSequence };
  }
  if (currentSequence !== null && raw.sequence <= currentSequence) {
    return { action: "ignore", sequence: currentSequence };
  }
  return {
    action: "apply",
    sequence: raw.sequence,
    item: raw,
    delta: raw.kind === "text-delta",
  };
}
