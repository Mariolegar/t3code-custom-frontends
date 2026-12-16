import type {
  OrchestrationV2ProviderFailureClass,
  OrchestrationV2ProviderTurn,
  OrchestrationV2RunStatus,
  OrchestrationV2ShellThreadStatus,
  OrchestrationV2TurnItemStatus,
} from "@t3tools/contracts";

export type PanelState<T> =
  | { readonly status: "loading" }
  | { readonly status: "empty" }
  | { readonly status: "ready"; readonly data: T }
  | { readonly status: "error"; readonly message: string; readonly error?: unknown };

export type ModelResolutionSource = "provider_turn" | "run" | "thread" | "unknown";

export interface ModelRef {
  readonly providerInstanceId: string | null;
  readonly model: string | null;
  readonly family: string | null;
  readonly label: string;
  readonly source: ModelResolutionSource;
}

export interface SeriesKey {
  readonly key: string;
  readonly model: string | null;
  readonly providerInstanceId: string | null;
  readonly family: string | null;
}

export interface SeriesPoint {
  readonly modelKey: string;
  readonly model: ModelRef;
  readonly text: string;
  readonly at: number;
  readonly sequence: number;
  readonly threadId: string;
}

export interface ThreadSummary {
  readonly id: string;
  readonly title: string;
  readonly projectId: string;
  readonly projectTitle: string | null;
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly status: OrchestrationV2ShellThreadStatus;
  readonly model: ModelRef;
  readonly activeRunId: string | null;
  readonly latestRunId: string | null;
  readonly lastActivityAt: number | null;
  readonly updatedAt: number | null;
  readonly createdAt: number | null;
  readonly lastError: string | null;
  readonly lastErrorClass: OrchestrationV2ProviderFailureClass | null;
  readonly usageLimitResetAt: number | null;
  readonly pinned: boolean;
  readonly archived: boolean;
  readonly pendingRuntimeRequest: boolean;
  readonly runningSubagentCount: number;
}

export interface ActiveRunView {
  readonly runId: string;
  readonly threadId: string;
  readonly ordinal: number;
  readonly status: OrchestrationV2RunStatus;
  readonly isActive: boolean;
  readonly model: ModelRef;
  readonly providerThreadId: string | null;
  readonly requestedAt: number | null;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  readonly durationMs: number | null;
  readonly latestProviderTurnId: string | null;
  readonly compacting: boolean;
}

export interface CostView {
  readonly amount: number;
  readonly currency: string;
}

export interface UsageSummaryView {
  readonly usedTokens: number;
  readonly maxTokens: number | null;
  readonly usedPercent: number | null;
  readonly inputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly outputTokens: number | null;
  readonly reasoningOutputTokens: number | null;
  readonly lastUsedTokens: number | null;
  readonly totalProcessedTokens: number | null;
  readonly toolUses: number | null;
  readonly durationMs: number | null;
  readonly cost: CostView | null;
  readonly compactsAutomatically: boolean;
  readonly autoCompactThreshold: number | null;
}

export interface ProviderTurnTokenUsageView {
  readonly usedTokens: number;
  readonly maxTokens: number | null;
  readonly usedPercent: number | null;
  readonly inputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly outputTokens: number | null;
  readonly reasoningOutputTokens: number | null;
  readonly autoCompactThreshold: number | null;
  readonly updatedAt: number | null;
}

export interface TurnTokenUsageView {
  readonly usageStatus: "complete" | "partial" | "unavailable";
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly cacheCreationTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly hasSubagents: boolean;
  readonly models: ReadonlyArray<string>;
  readonly localCommand: boolean;
}

export interface TurnUsageView {
  readonly providerTurnId: string;
  readonly providerThreadId: string;
  readonly model: string | null;
  readonly status: OrchestrationV2ProviderTurn["status"];
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  readonly tokenUsage: ProviderTurnTokenUsageView | null;
  readonly turnTokenUsage: TurnTokenUsageView | null;
}

export interface CompactionView {
  readonly id: string;
  readonly runId: string | null;
  readonly providerTurnId: string | null;
  readonly driver: string | null;
  readonly status: OrchestrationV2TurnItemStatus;
  readonly summary: string | null;
  readonly beforeTokenCount: number | null;
  readonly afterTokenCount: number | null;
  readonly tokensSaved: number | null;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
}

export interface ContextView {
  readonly providerThreadId: string | null;
  readonly providerThreadStatus: string | null;
  readonly driver: string | null;
  readonly usage: UsageSummaryView | null;
  readonly lastTurn: TurnUsageView | null;
  readonly lastCompaction: CompactionView | null;
}

export type ToolCallKind =
  | "shell"
  | "file_change"
  | "file_search"
  | "web_search"
  | "dynamic"
  | "other";

export interface ToolCallView {
  readonly id: string;
  readonly ordinal: number;
  readonly runId: string | null;
  readonly providerTurnId: string | null;
  readonly name: string;
  readonly type: string;
  readonly kind: ToolCallKind;
  readonly status: OrchestrationV2TurnItemStatus;
  readonly title: string | null;
  readonly detail: string | null;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  readonly durationMs: number | null;
  readonly exitCode: number | null;
  readonly failed: boolean;
  readonly model: ModelRef;
}

export interface StepView {
  readonly id: string;
  readonly kind: "provider_turn" | "run";
  readonly runId: string | null;
  readonly runOrdinal: number | null;
  readonly providerTurnId: string | null;
  readonly providerThreadId: string | null;
  readonly attemptOrdinal: number | null;
  readonly ordinal: number;
  readonly status: string;
  readonly model: ModelRef;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  readonly durationMs: number | null;
  readonly tokenUsage: ProviderTurnTokenUsageView | null;
  readonly turnTokenUsage: TurnTokenUsageView | null;
}

export interface RetryView {
  readonly attempt: number;
  readonly maxAttempts: number | null;
  readonly retryDelayMs: number | null;
}

export interface ErrorView {
  readonly id: string;
  readonly kind: "item" | "limit";
  readonly threadId: string;
  readonly runId: string | null;
  readonly providerTurnId: string | null;
  readonly status: OrchestrationV2TurnItemStatus | "limit";
  readonly failureClass: OrchestrationV2ProviderFailureClass | null;
  readonly failureLabel: string;
  readonly message: string;
  readonly code: string | null;
  readonly retryable: boolean | null;
  readonly resetAt: number | null;
  readonly verificationUrl: string | null;
  readonly retry: RetryView | null;
  readonly at: number | null;
}
