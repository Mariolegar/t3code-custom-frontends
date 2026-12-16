import * as DateTime from "effect/DateTime";
import { MessageId, TurnItemId, type OrchestrationV2ThreadStreamItem } from "@t3tools/contracts";

import { DEMO_IDS } from "../data/fixtures.ts";

export const DEMO_INITIAL_SEQUENCE = 100;

export const DEMO_DELTA_CHUNKS = [
  " midiendo",
  " la",
  " salida",
  " del",
  " agente",
  ",",
  " sumando",
  " tokens",
  " por",
  " modelo",
  ".",
  " ",
] as const;

export function demoChunkAt(index: number): string {
  const length = DEMO_DELTA_CHUNKS.length;
  const normalized = ((index % length) + length) % length;
  return DEMO_DELTA_CHUNKS[normalized] ?? ".";
}

export function buildDemoTextDelta(input: {
  readonly sequence: number;
  readonly offset: number;
  readonly chunk: string;
  readonly at: number;
}): OrchestrationV2ThreadStreamItem {
  const timestamp = DateTime.makeUnsafe(new Date(input.at).toISOString());
  return {
    kind: "text-delta",
    sequence: input.sequence,
    target: "message",
    id: MessageId.make(DEMO_IDS.messageAssistant2),
    mirrorItemId: TurnItemId.make(DEMO_IDS.itemAssistant2),
    offset: input.offset,
    chunk: input.chunk,
    occurredAt: timestamp,
    updatedAt: timestamp,
    mirrorUpdatedAt: timestamp,
  };
}
