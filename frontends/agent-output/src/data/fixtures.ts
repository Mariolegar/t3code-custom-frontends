/**
 * Fixtures demo de Pulso: datos sintéticos y deterministas para preview y tests.
 * No corresponden a un entorno real ni a un hilo persistido.
 */
import * as DateTime from "effect/DateTime";
import {
  MessageId,
  NodeId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  ProviderTurnId,
  RunAttemptId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationProjectShell,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2ProviderThread,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2Run,
  type OrchestrationV2RunAttempt,
  type OrchestrationV2ShellSnapshot,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2ThreadShell,
  type OrchestrationV2ThreadStreamItem,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";

export const DEMO_FIXTURE_NOTICE =
  "DEMO: datos sintéticos de Pulso para preview y tests; no provienen de un servidor real.";

export const DEMO_IDS = {
  project: "project-pulso-demo",
  thread: "thread-pulso-demo",
  claudeThread: "thread-pulso-claude-demo",
  geminiThread: "thread-pulso-gemini-demo",
  archivedThread: "thread-pulso-archivado-demo",
  providerThread: "pthread-pulso-demo",
  runCompleted: "run-pulso-demo-1",
  runActive: "run-pulso-demo-2",
  attemptCompleted: "attempt-pulso-demo-1",
  attemptActive: "attempt-pulso-demo-2",
  turnCompleted: "pturn-pulso-demo-1",
  turnActive: "pturn-pulso-demo-2",
  node: "node-pulso-demo",
  messageUser1: "msg-pulso-user-1",
  messageAssistant1: "msg-pulso-assistant-1",
  messageUser2: "msg-pulso-user-2",
  messageAssistant2: "msg-pulso-assistant-2",
  itemUser1: "item-pulso-user-1",
  itemAssistant1: "item-pulso-assistant-1",
  itemError1: "item-pulso-error-1",
  itemUser2: "item-pulso-user-2",
  itemToolCommand: "item-pulso-tool-command",
  itemToolFileChange: "item-pulso-tool-file-change",
  itemToolDynamic: "item-pulso-tool-dynamic",
  itemCompaction: "item-pulso-compaction",
  itemAssistant2: "item-pulso-assistant-2",
} as const;

const PROJECT_ID = ProjectId.make(DEMO_IDS.project);
const THREAD_ID = ThreadId.make(DEMO_IDS.thread);
const CLAUDE_THREAD_ID = ThreadId.make(DEMO_IDS.claudeThread);
const GEMINI_THREAD_ID = ThreadId.make(DEMO_IDS.geminiThread);
const ARCHIVED_THREAD_ID = ThreadId.make(DEMO_IDS.archivedThread);
const CODEX_INSTANCE = ProviderInstanceId.make("codex");
const CLAUDE_INSTANCE = ProviderInstanceId.make("claudeAgent");
const GOOGLE_INSTANCE = ProviderInstanceId.make("google");

const T0 = DateTime.makeUnsafe("2026-06-20T00:00:00.000Z");
const T1 = DateTime.makeUnsafe("2026-06-20T00:00:05.000Z");
const T2 = DateTime.makeUnsafe("2026-06-20T00:01:20.000Z");
const T4 = DateTime.makeUnsafe("2026-06-20T00:03:00.000Z");
const T5 = DateTime.makeUnsafe("2026-06-20T00:03:10.000Z");
const T6 = DateTime.makeUnsafe("2026-06-20T00:04:05.000Z");
const T7 = DateTime.makeUnsafe("2026-06-20T00:05:30.000Z");
const LIVE_LIMIT_RESET = "2026-06-20T01:00:00.000Z";

export const demoProject: OrchestrationProjectShell = {
  id: PROJECT_ID,
  title: "Pulso (demo)",
  workspaceRoot: "/workspace/pulso-demo",
  repositoryIdentity: null,
  defaultModelSelection: { instanceId: CODEX_INSTANCE, model: "gpt-5.4" },
  scripts: [],
  createdAt: "2026-06-20T00:00:00.000Z",
  updatedAt: "2026-06-20T00:00:00.000Z",
};

function demoShelfShell(overrides: {
  readonly id: ThreadId;
  readonly title: string;
  readonly providerInstanceId: ProviderInstanceId;
  readonly model: string;
  readonly branch: string | null;
  readonly status: OrchestrationV2ThreadShell["status"];
  readonly activeRunId: RunId | null;
  readonly latestRunId: RunId | null;
  readonly updatedAt: DateTime.Utc;
  readonly archivedAt?: DateTime.Utc | null;
  readonly lineageRootThreadId: ThreadId;
}): OrchestrationV2ThreadShell {
  return {
    id: overrides.id,
    projectId: PROJECT_ID,
    title: overrides.title,
    providerInstanceId: overrides.providerInstanceId,
    modelSelection: {
      instanceId: overrides.providerInstanceId,
      model: overrides.model,
    },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: overrides.branch,
    worktreePath: "/workspace/pulso-demo",
    activeProviderThreadId:
      overrides.id === THREAD_ID ? ProviderThreadId.make(DEMO_IDS.providerThread) : null,
    lineage: {
      rootThreadId: overrides.lineageRootThreadId,
      parentThreadId: null,
      relationshipToParent: null,
    },
    forkedFrom: null,
    createdBy: "user",
    creationSource: "web",
    latestRunId: overrides.latestRunId,
    activeRunId: overrides.activeRunId,
    status: overrides.status,
    pendingRuntimeRequest: null,
    latestVisibleMessage: null,
    latestUserMessageAt: null,
    hasActionableProposedPlan: false,
    itemCount: 0,
    visibleItemCount: 0,
    createdAt: T0,
    updatedAt: overrides.updatedAt,
    archivedAt: overrides.archivedAt ?? null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: null,
  };
}

const mainShell: OrchestrationV2ThreadShell = {
  ...demoShelfShell({
    id: THREAD_ID,
    title: "Instrumentar medidor de salida",
    providerInstanceId: CODEX_INSTANCE,
    model: "gpt-5.4",
    branch: "swarm/data-selectors",
    status: "running",
    activeRunId: RunId.make(DEMO_IDS.runActive),
    latestRunId: RunId.make(DEMO_IDS.runActive),
    updatedAt: T7,
    lineageRootThreadId: THREAD_ID,
  }),
  latestRunStartedAt: T5,
  latestRunRequestedAt: T4,
  activityRunStartedAt: T5,
  activityRunStatus: "running",
  latestVisibleMessage: {
    id: MessageId.make(DEMO_IDS.messageAssistant2),
    role: "assistant",
    text: "Estoy agregando el medidor con puntos por modelo.",
    updatedAt: T7,
  },
  latestUserMessageAt: T4,
  latestUserAuthoredMessageAt: T4,
  itemCount: 9,
  visibleItemCount: 9,
  runningSubagentCount: 1,
  lastError: "La conexión con el proveedor se cortó durante el turno.",
  lastErrorClass: "transport_error",
};

const claudeShell = demoShelfShell({
  id: CLAUDE_THREAD_ID,
  title: "Revisar contrato de stream",
  providerInstanceId: CLAUDE_INSTANCE,
  model: "claude-sonnet-4-5",
  branch: "main",
  status: "idle",
  activeRunId: null,
  latestRunId: null,
  updatedAt: T6,
  lineageRootThreadId: CLAUDE_THREAD_ID,
});

const geminiShell: OrchestrationV2ThreadShell = {
  ...demoShelfShell({
    id: GEMINI_THREAD_ID,
    title: "Comparar tokens por turno",
    providerInstanceId: GOOGLE_INSTANCE,
    model: "gemini-2.5-pro",
    branch: "feature/tokens",
    status: "failed",
    activeRunId: null,
    latestRunId: RunId.make("run-pulso-gemini-1"),
    updatedAt: T2,
    lineageRootThreadId: GEMINI_THREAD_ID,
  }),
  lastError: "Se alcanzó el límite de uso del proveedor.",
  lastErrorClass: "usage_limit",
  usageLimitResetAt: LIVE_LIMIT_RESET,
  limitRecovery: {
    runId: RunId.make("run-pulso-gemini-1"),
    resetAt: LIVE_LIMIT_RESET,
    autoResume: true,
  },
};

const archivedShell = demoShelfShell({
  id: ARCHIVED_THREAD_ID,
  title: "Limpieza de fixtures",
  providerInstanceId: CODEX_INSTANCE,
  model: "gpt-5.4-mini",
  branch: "chore/fixtures",
  status: "idle",
  activeRunId: null,
  latestRunId: null,
  updatedAt: T0,
  archivedAt: T2,
  lineageRootThreadId: ARCHIVED_THREAD_ID,
});

export const demoShellSnapshot: OrchestrationV2ShellSnapshot = {
  schemaVersion: 1,
  snapshotSequence: 42,
  projects: [demoProject],
  threads: [mainShell, claudeShell, geminiShell],
  archivedThreads: [archivedShell],
};

const providerThread: OrchestrationV2ProviderThread = {
  id: ProviderThreadId.make(DEMO_IDS.providerThread),
  driver: ProviderDriverKind.make("codex"),
  providerInstanceId: CODEX_INSTANCE,
  providerSessionId: null,
  appThreadId: THREAD_ID,
  ownerNodeId: null,
  nativeThreadRef: null,
  nativeConversationHeadRef: null,
  status: "active",
  firstRunOrdinal: 1,
  lastRunOrdinal: 2,
  handoffIds: [],
  forkedFrom: null,
  contextUsage: {
    usedTokens: 68_400,
    totalProcessedTokens: 142_000,
    maxTokens: 128_000,
    inputTokens: 61_000,
    cachedInputTokens: 12_000,
    outputTokens: 7_400,
    reasoningOutputTokens: 3_100,
    lastUsedTokens: 31_200,
    lastInputTokens: 27_000,
    lastCachedInputTokens: 6_000,
    lastOutputTokens: 4_200,
    lastReasoningOutputTokens: 1_800,
    toolUses: 14,
    durationMs: 185_000,
    compactsAutomatically: true,
    autoCompactThreshold: 96_000,
    cost: { amount: 1.27, currency: "USD" },
  },
  createdAt: T0,
  updatedAt: T7,
};

const runCompleted: OrchestrationV2Run = {
  id: RunId.make(DEMO_IDS.runCompleted),
  threadId: THREAD_ID,
  ordinal: 1,
  providerInstanceId: CODEX_INSTANCE,
  modelSelection: { instanceId: CODEX_INSTANCE, model: "gpt-5.4-mini" },
  providerThreadId: ProviderThreadId.make(DEMO_IDS.providerThread),
  userMessageId: MessageId.make(DEMO_IDS.messageUser1),
  rootNodeId: NodeId.make(DEMO_IDS.node),
  activeAttemptId: RunAttemptId.make(DEMO_IDS.attemptCompleted),
  status: "completed",
  requestedAt: T0,
  startedAt: T1,
  completedAt: T2,
  checkpointId: null,
  contextHandoffId: null,
};

const runActive: OrchestrationV2Run = {
  id: RunId.make(DEMO_IDS.runActive),
  threadId: THREAD_ID,
  ordinal: 2,
  providerInstanceId: CODEX_INSTANCE,
  modelSelection: { instanceId: CODEX_INSTANCE, model: "gpt-5.4" },
  providerThreadId: ProviderThreadId.make(DEMO_IDS.providerThread),
  userMessageId: MessageId.make(DEMO_IDS.messageUser2),
  rootNodeId: NodeId.make(DEMO_IDS.node),
  activeAttemptId: RunAttemptId.make(DEMO_IDS.attemptActive),
  status: "running",
  requestedAt: T4,
  startedAt: T5,
  completedAt: null,
  checkpointId: null,
  contextHandoffId: null,
};

const attemptCompleted: OrchestrationV2RunAttempt = {
  id: RunAttemptId.make(DEMO_IDS.attemptCompleted),
  runId: RunId.make(DEMO_IDS.runCompleted),
  attemptOrdinal: 1,
  rootNodeId: NodeId.make(DEMO_IDS.node),
  providerInstanceId: CODEX_INSTANCE,
  providerThreadId: ProviderThreadId.make(DEMO_IDS.providerThread),
  providerTurnId: ProviderTurnId.make(DEMO_IDS.turnCompleted),
  reason: "initial",
  status: "completed",
  startedAt: T1,
  completedAt: T2,
};

const attemptActive: OrchestrationV2RunAttempt = {
  id: RunAttemptId.make(DEMO_IDS.attemptActive),
  runId: RunId.make(DEMO_IDS.runActive),
  attemptOrdinal: 2,
  rootNodeId: NodeId.make(DEMO_IDS.node),
  providerInstanceId: CODEX_INSTANCE,
  providerThreadId: ProviderThreadId.make(DEMO_IDS.providerThread),
  providerTurnId: ProviderTurnId.make(DEMO_IDS.turnActive),
  reason: "retry",
  status: "running",
  startedAt: T5,
  completedAt: null,
};

const turnCompleted: OrchestrationV2ProviderTurn = {
  id: ProviderTurnId.make(DEMO_IDS.turnCompleted),
  providerThreadId: ProviderThreadId.make(DEMO_IDS.providerThread),
  nodeId: NodeId.make(DEMO_IDS.node),
  runAttemptId: RunAttemptId.make(DEMO_IDS.attemptCompleted),
  nativeTurnRef: null,
  ordinal: 1,
  status: "completed",
  startedAt: T1,
  completedAt: T2,
  model: "gpt-5.4-mini",
  tokenUsage: {
    usedTokens: 34_500,
    maxTokens: 128_000,
    inputTokens: 30_000,
    cachedInputTokens: 8_000,
    outputTokens: 4_500,
    reasoningOutputTokens: 1_200,
    autoCompactThreshold: 96_000,
    updatedAt: "2026-06-20T00:02:00.000Z",
  },
  turnTokenUsage: {
    usageScope: "main_agent",
    usageStatus: "complete",
    inputTokens: 30_000,
    outputTokens: 4_500,
    cachedInputTokens: 8_000,
    cacheCreationTokens: 0,
    reasoningTokens: 1_200,
    hasSubagents: false,
    models: ["gpt-5.4-mini"],
    localCommand: false,
  },
};

const turnActive: OrchestrationV2ProviderTurn = {
  id: ProviderTurnId.make(DEMO_IDS.turnActive),
  providerThreadId: ProviderThreadId.make(DEMO_IDS.providerThread),
  nodeId: NodeId.make(DEMO_IDS.node),
  runAttemptId: RunAttemptId.make(DEMO_IDS.attemptActive),
  nativeTurnRef: null,
  ordinal: 2,
  status: "running",
  startedAt: T5,
  completedAt: null,
  model: "gpt-5.4",
  tokenUsage: {
    usedTokens: 68_400,
    maxTokens: 128_000,
    inputTokens: 61_000,
    cachedInputTokens: 12_000,
    outputTokens: 7_400,
    reasoningOutputTokens: 3_100,
    autoCompactThreshold: 96_000,
    updatedAt: "2026-06-20T00:05:30.000Z",
  },
  turnTokenUsage: {
    usageScope: "main_agent",
    usageStatus: "partial",
    inputTokens: 61_000,
    outputTokens: 7_400,
    cachedInputTokens: 12_000,
    cacheCreationTokens: 2_000,
    reasoningTokens: 3_100,
    hasSubagents: true,
    models: ["gpt-5.4"],
    localCommand: false,
  },
};

function itemBase(
  id: string,
  runId: RunId,
  providerTurnId: ProviderTurnId,
  ordinal: number,
  status: OrchestrationV2TurnItem["status"],
  startedAt: DateTime.Utc,
  completedAt: DateTime.Utc | null,
): {
  readonly id: TurnItemId;
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly nodeId: NodeId;
  readonly providerThreadId: ProviderThreadId;
  readonly providerTurnId: ProviderTurnId;
  readonly nativeItemRef: null;
  readonly parentItemId: null;
  readonly ordinal: number;
  readonly status: OrchestrationV2TurnItem["status"];
  readonly title: null;
  readonly startedAt: DateTime.Utc;
  readonly completedAt: DateTime.Utc | null;
  readonly updatedAt: DateTime.Utc;
} {
  return {
    id: TurnItemId.make(id),
    threadId: THREAD_ID,
    runId,
    nodeId: NodeId.make(DEMO_IDS.node),
    providerThreadId: ProviderThreadId.make(DEMO_IDS.providerThread),
    providerTurnId,
    nativeItemRef: null,
    parentItemId: null,
    ordinal,
    status,
    title: null,
    startedAt,
    completedAt,
    updatedAt: completedAt ?? startedAt,
  };
}

const completedRunId = RunId.make(DEMO_IDS.runCompleted);
const activeRunId = RunId.make(DEMO_IDS.runActive);
const completedTurnId = ProviderTurnId.make(DEMO_IDS.turnCompleted);
const activeTurnId = ProviderTurnId.make(DEMO_IDS.turnActive);

const turnItems: OrchestrationV2TurnItem[] = [
  {
    ...itemBase(DEMO_IDS.itemUser1, completedRunId, completedTurnId, 0, "completed", T0, T0),
    type: "user_message",
    createdBy: "user",
    creationSource: "web",
    messageId: MessageId.make(DEMO_IDS.messageUser1),
    inputIntent: "turn_start",
    text: "Revisá los contratos y armá los selectores puros de Pulso.",
    attachments: [],
  },
  {
    ...itemBase(DEMO_IDS.itemAssistant1, completedRunId, completedTurnId, 1, "completed", T1, T2),
    type: "assistant_message",
    phase: "final_answer",
    messageId: MessageId.make(DEMO_IDS.messageAssistant1),
    text: "Listo: separé selectores puros y fixtures demo.",
    streaming: false,
  },
  {
    ...itemBase(DEMO_IDS.itemError1, completedRunId, completedTurnId, 2, "failed", T2, T2),
    type: "error",
    failure: {
      class: "transport_error",
      message: "La conexión con el proveedor se cortó durante el turno.",
      code: "ECONNRESET",
      retryable: true,
    },
    retry: { attempt: 1, maxAttempts: 3, retryDelayMs: 2_000 },
  },
  {
    ...itemBase(DEMO_IDS.itemUser2, activeRunId, activeTurnId, 0, "completed", T4, T4),
    type: "user_message",
    createdBy: "user",
    creationSource: "web",
    messageId: MessageId.make(DEMO_IDS.messageUser2),
    inputIntent: "turn_start",
    text: "Seguí con el medidor y probá los selectores.",
    attachments: [],
  },
  {
    ...itemBase(DEMO_IDS.itemToolCommand, activeRunId, activeTurnId, 3, "completed", T5, T6),
    type: "command_execution",
    input: "vp test run src/data/selectors.test.ts",
    output: "9 passed (demo)",
    exitCode: 0,
  },
  {
    ...itemBase(DEMO_IDS.itemToolFileChange, activeRunId, activeTurnId, 4, "running", T6, null),
    type: "file_change",
    fileName: "src/data/selectors.ts",
    additions: 180,
    deletions: 6,
  },
  {
    ...itemBase(DEMO_IDS.itemToolDynamic, activeRunId, activeTurnId, 5, "completed", T6, T6),
    type: "dynamic_tool",
    toolName: "read_file",
    input: { path: "/workspace/pulso-demo/src/data/fixtures.ts" },
    output: "export const demoProject = ...",
  },
  {
    ...itemBase(DEMO_IDS.itemCompaction, activeRunId, activeTurnId, 6, "completed", T7, T7),
    type: "compaction",
    driver: ProviderDriverKind.make("codex"),
    summary: "Historial compactado para liberar ventana de contexto.",
    beforeTokenCount: 112_000,
    afterTokenCount: 48_000,
  },
  {
    ...itemBase(DEMO_IDS.itemAssistant2, activeRunId, activeTurnId, 7, "running", T7, null),
    type: "assistant_message",
    messageId: MessageId.make(DEMO_IDS.messageAssistant2),
    text: "Estoy agregando el medidor con puntos por modelo.",
    streaming: true,
  },
];

const messages: OrchestrationV2ThreadProjection["messages"] = [
  {
    createdBy: "user",
    creationSource: "web",
    id: MessageId.make(DEMO_IDS.messageUser1),
    threadId: THREAD_ID,
    runId: completedRunId,
    nodeId: NodeId.make(DEMO_IDS.node),
    role: "user",
    text: "Revisá los contratos y armá los selectores puros de Pulso.",
    attachments: [],
    streaming: false,
    createdAt: T0,
    updatedAt: T0,
  },
  {
    createdBy: "agent",
    creationSource: "provider",
    id: MessageId.make(DEMO_IDS.messageAssistant1),
    threadId: THREAD_ID,
    runId: completedRunId,
    nodeId: NodeId.make(DEMO_IDS.node),
    role: "assistant",
    text: "Listo: separé selectores puros y fixtures demo.",
    attachments: [],
    streaming: false,
    createdAt: T1,
    updatedAt: T2,
  },
  {
    createdBy: "user",
    creationSource: "web",
    id: MessageId.make(DEMO_IDS.messageUser2),
    threadId: THREAD_ID,
    runId: activeRunId,
    nodeId: NodeId.make(DEMO_IDS.node),
    role: "user",
    text: "Seguí con el medidor y probá los selectores.",
    attachments: [],
    streaming: false,
    createdAt: T4,
    updatedAt: T4,
  },
  {
    createdBy: "agent",
    creationSource: "provider",
    id: MessageId.make(DEMO_IDS.messageAssistant2),
    threadId: THREAD_ID,
    runId: activeRunId,
    nodeId: NodeId.make(DEMO_IDS.node),
    role: "assistant",
    text: "Estoy agregando el medidor con puntos por modelo.",
    attachments: [],
    streaming: true,
    createdAt: T7,
    updatedAt: T7,
  },
];

const visibleTurnItems: OrchestrationV2ProjectedTurnItem[] = turnItems.map((item, position) => ({
  position,
  visibility: "local",
  sourceThreadId: THREAD_ID,
  sourceItemId: item.id,
  item,
}));

export const demoProjection: OrchestrationV2ThreadProjection = {
  thread: {
    id: THREAD_ID,
    projectId: PROJECT_ID,
    title: mainShell.title,
    providerInstanceId: CODEX_INSTANCE,
    modelSelection: { instanceId: CODEX_INSTANCE, model: "gpt-5.4" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: "swarm/data-selectors",
    worktreePath: "/workspace/pulso-demo",
    activeProviderThreadId: ProviderThreadId.make(DEMO_IDS.providerThread),
    lineage: {
      rootThreadId: THREAD_ID,
      parentThreadId: null,
      relationshipToParent: null,
    },
    forkedFrom: null,
    createdBy: "user",
    creationSource: "web",
    createdAt: T0,
    updatedAt: T7,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: null,
  },
  runs: [runCompleted, runActive],
  attempts: [attemptCompleted, attemptActive],
  nodes: [],
  subagents: [],
  providerSessions: [],
  providerThreads: [providerThread],
  providerTurns: [turnCompleted, turnActive],
  runtimeRequests: [],
  messages,
  plans: [],
  turnItems,
  checkpointScopes: [],
  checkpoints: [],
  contextHandoffs: [],
  contextTransfers: [],
  visibleTurnItems,
  updatedAt: T7,
};

/** Frames de ejemplo del stream: deltas válidos por turn-item/mensaje y uno huérfano. */
export const demoTextDeltas: OrchestrationV2ThreadStreamItem[] = [
  {
    kind: "text-delta",
    sequence: 101,
    target: "turn-item",
    id: TurnItemId.make(DEMO_IDS.itemAssistant2),
    offset: 0,
    chunk: "Estoy ",
    occurredAt: T7,
    updatedAt: T7,
  },
  {
    kind: "text-delta",
    sequence: 102,
    target: "message",
    id: MessageId.make(DEMO_IDS.messageAssistant2),
    mirrorItemId: TurnItemId.make(DEMO_IDS.itemAssistant2),
    offset: 0,
    chunk: "Estoy ",
    occurredAt: T7,
    updatedAt: T7,
    mirrorUpdatedAt: T7,
  },
  {
    kind: "text-delta",
    sequence: 103,
    target: "message",
    id: MessageId.make("msg-pulso-huerfano"),
    offset: 0,
    chunk: "(sin vínculo) ",
    occurredAt: T7,
  },
];

export const demoLibrary = {
  notice: DEMO_FIXTURE_NOTICE,
  shellSnapshot: demoShellSnapshot,
  projection: demoProjection,
  deltas: demoTextDeltas,
} as const;
