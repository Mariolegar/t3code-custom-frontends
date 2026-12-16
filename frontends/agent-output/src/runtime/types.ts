import type { MeterSnapshot } from "@t3tools/agent-metrics";
import type { ThreadStreamState } from "@t3tools/client-runtime/state/thread-stream";
import type {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ThreadProjection,
  UsageSummary as T3UsageSummary,
  UsageSummaryInput as T3UsageSummaryInput,
} from "@t3tools/contracts";

import type { SeriesPoint, ThreadSummary } from "../data/types.ts";

export type ConnectionStatus = "connecting" | "live" | "reconnecting" | "offline" | "error";

export interface PulsoState {
  readonly connection: ConnectionStatus;
  readonly demo: boolean;
  readonly demoNotice: string | null;
  readonly threads: readonly ThreadSummary[];
  readonly selectedThreadId: string | null;
  readonly projection: OrchestrationV2ThreadProjection | null;
  readonly stream: ThreadStreamState;
  readonly deltaCount: number;
  readonly recentDeltas: readonly SeriesPoint[];
  readonly meter: MeterSnapshot;
  readonly error: string | null;
  readonly shellSnapshot: OrchestrationV2ShellSnapshot | null;
  readonly shellLoaded: boolean;
}

export interface PulsoActions {
  retry(): void;
  selectThread(threadId: string | null): void;
  getUsageSummary(input: T3UsageSummaryInput): Promise<T3UsageSummary>;
}

export interface PulsoContextValue extends PulsoState, PulsoActions {}
