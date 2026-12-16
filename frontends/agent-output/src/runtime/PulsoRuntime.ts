import {
  createMeterTracker,
  type MeterTracker,
  type MeterTrackerOptions,
} from "@t3tools/agent-metrics";
import {
  applyThreadStreamItem,
  initialThreadStreamState,
  type ThreadStreamState,
} from "@t3tools/client-runtime/state/thread-stream";
import type {
  OrchestrationV2ShellSnapshot,
  UsageSummary as T3UsageSummary,
  UsageSummaryInput as T3UsageSummaryInput,
} from "@t3tools/contracts";
import {
  createT3Client,
  describeRpcExit,
  getDesktopBridge,
  type RpcConnectionState,
  type T3Client,
  type T3ClientEvent,
  type T3Subscription,
} from "@t3tools/frontend-kit";

import {
  DEMO_FIXTURE_NOTICE,
  DEMO_IDS,
  demoProjection,
  demoShellSnapshot,
} from "../data/fixtures.ts";
import { selectSeriesFromDelta, selectThreadSummaries } from "../data/selectors.ts";
import type { SeriesPoint, ThreadSummary } from "../data/types.ts";
import { DEMO_INITIAL_SEQUENCE, buildDemoTextDelta, demoChunkAt } from "./demo.ts";
import { reconcileSelectedThreadId } from "./selection.ts";
import { applyShellStreamItem } from "./shell.ts";
import { classifyThreadStreamItem } from "./stream.ts";
import type { ConnectionStatus, PulsoState } from "./types.ts";
import {
  isDemoRequested,
  readRequestedThreadId,
  readRuntimeLocationParts,
  setThreadInHash,
} from "./url.ts";

const DESKTOP_MISSING_MESSAGE =
  "Sin puente de escritorio (window.desktopBridge). Abrí Pulso desde T3 Code de escritorio o agregá ?demo=1 para ver datos demo.";
const MAX_RECENT_DELTAS = 200;
const TICK_INTERVAL_MS = 250;

export interface PulsoRuntimeOptions {
  readonly createClient?: () => T3Client;
  readonly hasDesktopBridge?: () => boolean;
  readonly now?: () => number;
  readonly meterOptions?: MeterTrackerOptions;
  readonly demoDeltaMs?: number;
}

function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message.length > 0) return cause.message;
  if (typeof cause === "string" && cause.length > 0) return cause;
  return "Error desconocido de conexión.";
}

function mapClientState(state: RpcConnectionState): ConnectionStatus {
  switch (state) {
    case "connected":
      return "live";
    case "connecting":
    case "idle":
      return "connecting";
    case "reconnecting":
      return "reconnecting";
    case "disconnected":
    case "closed":
      return "offline";
    default:
      return "offline";
  }
}

export class PulsoRuntime {
  private readonly createClient: () => T3Client;
  private readonly hasDesktopBridge: () => boolean;
  private readonly now: () => number;
  private readonly demoDeltaMs: number;
  private readonly tracker: MeterTracker;
  private readonly listeners = new Set<() => void>();

  private state: PulsoState;
  private started = false;
  private generation = 0;
  private requestedThreadId: string | null = null;
  private shellSnapshot: OrchestrationV2ShellSnapshot | null = null;
  private client: T3Client | null = null;
  private offClientEvent: (() => void) | null = null;
  private shellSubscription: T3Subscription | null = null;
  private threadSubscription: T3Subscription | null = null;
  private threadCursor: number | null = null;
  private threadStream: ThreadStreamState = initialThreadStreamState;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private demoTimer: ReturnType<typeof setInterval> | null = null;
  private demoChunkIndex = 0;
  private unlistenLocation: (() => void) | null = null;

  constructor(options: PulsoRuntimeOptions = {}) {
    this.createClient = options.createClient ?? (() => createT3Client());
    this.hasDesktopBridge = options.hasDesktopBridge ?? (() => getDesktopBridge() !== undefined);
    this.now = options.now ?? (() => Date.now());
    this.demoDeltaMs = options.demoDeltaMs ?? 150;
    this.tracker = createMeterTracker(options.meterOptions ?? {});
    this.state = this.createInitialState();
  }

  getState(): PulsoState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.begin();
  }

  stop(): void {
    this.started = false;
    this.cleanup();
  }

  retry(): void {
    if (!this.started) {
      this.start();
      return;
    }
    this.begin();
  }

  selectThread(threadId: string | null): void {
    if (threadId !== null && !this.state.threads.some((thread) => thread.id === threadId)) {
      return;
    }
    this.requestedThreadId = threadId;
    const { hash } = readRuntimeLocationParts();
    const nextHash = setThreadInHash(hash, threadId);
    if (typeof window !== "undefined" && window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    const selected = reconcileSelectedThreadId(
      this.state.threads,
      this.requestedThreadId,
      this.state.selectedThreadId,
    );
    if (selected === this.state.selectedThreadId) return;
    this.update({ selectedThreadId: selected });
    this.syncThreadSubscription();
  }

  async getUsageSummary(input: T3UsageSummaryInput): Promise<T3UsageSummary> {
    if (this.state.demo) {
      throw new Error("El resumen de uso no está disponible en modo DEMO.");
    }
    const client = this.client;
    if (client === null || !client.isConnected) {
      throw new Error("Sin conexión con el servidor T3 para consultar el uso.");
    }
    return client.getUsageSummary(input);
  }

  private createInitialState(
    demo: boolean = isDemoRequested(
      readRuntimeLocationParts().search,
      readRuntimeLocationParts().hash,
    ),
  ): PulsoState {
    const bridgeAvailable = demo || this.hasDesktopBridge();
    return {
      connection: demo ? "live" : bridgeAvailable ? "connecting" : "offline",
      demo,
      demoNotice: demo ? DEMO_FIXTURE_NOTICE : null,
      threads: [],
      selectedThreadId: null,
      projection: null,
      stream: initialThreadStreamState,
      deltaCount: 0,
      recentDeltas: [],
      meter: this.tracker.snapshot(this.now()),
      error: demo || bridgeAvailable ? null : DESKTOP_MISSING_MESSAGE,
      shellSnapshot: null,
      shellLoaded: false,
    };
  }

  private begin(): void {
    const generation = this.cleanup();
    const { search, hash } = readRuntimeLocationParts();
    const demo = isDemoRequested(search, hash);
    this.requestedThreadId = readRequestedThreadId(search, hash);
    this.demoChunkIndex = 0;
    this.state = this.createInitialState(demo);
    this.notify();
    this.attachLocationListener(generation);
    if (demo) {
      this.startDemo();
      return;
    }
    this.startLive(generation);
  }

  private cleanup(): number {
    this.generation += 1;
    this.stopTick();
    this.stopDemoTimer();
    this.threadSubscription?.cancel();
    this.threadSubscription = null;
    this.shellSubscription?.cancel();
    this.shellSubscription = null;
    this.offClientEvent?.();
    this.offClientEvent = null;
    const client = this.client;
    this.client = null;
    if (client !== null) client.close();
    if (this.unlistenLocation !== null) {
      this.unlistenLocation();
      this.unlistenLocation = null;
    }
    this.threadCursor = null;
    this.threadStream = initialThreadStreamState;
    this.shellSnapshot = null;
    this.tracker.reset();
    return this.generation;
  }

  private attachLocationListener(generation: number): void {
    if (typeof window === "undefined") return;
    const onLocationChange = () => {
      if (generation !== this.generation) return;
      this.handleLocationChange();
    };
    window.addEventListener("hashchange", onLocationChange);
    window.addEventListener("popstate", onLocationChange);
    this.unlistenLocation = () => {
      window.removeEventListener("hashchange", onLocationChange);
      window.removeEventListener("popstate", onLocationChange);
    };
  }

  private handleLocationChange(): void {
    const { search, hash } = readRuntimeLocationParts();
    if (isDemoRequested(search, hash) !== this.state.demo) {
      this.begin();
      return;
    }
    const requested = readRequestedThreadId(search, hash);
    if (requested === this.requestedThreadId) return;
    this.requestedThreadId = requested;
    const selected = reconcileSelectedThreadId(
      this.state.threads,
      this.requestedThreadId,
      this.state.selectedThreadId,
    );
    if (selected === this.state.selectedThreadId) return;
    this.update({ selectedThreadId: selected });
    this.syncThreadSubscription();
  }

  private startDemo(): void {
    this.shellSnapshot = demoShellSnapshot;
    this.update({
      connection: "live",
      demo: true,
      demoNotice: DEMO_FIXTURE_NOTICE,
      error: null,
    });
    this.startTick();
    this.applyThreadSummaries(demoShellSnapshot);
  }

  private startLive(generation: number): void {
    if (!this.hasDesktopBridge()) {
      this.update({ connection: "offline", error: DESKTOP_MISSING_MESSAGE });
      return;
    }
    this.startTick();
    let client: T3Client;
    try {
      client = this.createClient();
    } catch (cause) {
      this.update({ connection: "error", error: errorMessage(cause) });
      return;
    }
    this.client = client;
    this.offClientEvent = client.onEvent((event) => {
      this.handleClientEvent(event, generation);
    });
    this.update({ connection: mapClientState(client.state), error: null });
    void this.connectClient(client, generation);
  }

  private async connectClient(client: T3Client, generation: number): Promise<void> {
    try {
      await client.connect();
    } catch (cause) {
      if (generation !== this.generation || this.client !== client) return;
      this.update({ connection: "error", error: errorMessage(cause) });
      return;
    }
    if (generation !== this.generation || this.client !== client) return;

    const shellSubscription = client.subscribeShell({
      requestCompletionMarker: true,
      onValue: (item) => {
        if (generation !== this.generation || this.client !== client) return;
        this.handleShellItem(item, generation);
      },
      onExit: (exit) => {
        if (generation !== this.generation || this.client !== client) return;
        this.update({ error: `El stream del shell terminó: ${describeRpcExit(exit)}` });
      },
    });
    if (generation !== this.generation || this.client !== client) {
      shellSubscription.cancel();
      return;
    }
    this.shellSubscription = shellSubscription;

    try {
      const snapshot = await client.getShellSnapshot();
      if (generation !== this.generation || this.client !== client) return;
      this.applyShellSnapshot(snapshot);
    } catch (cause) {
      if (generation !== this.generation || this.client !== client) return;
      this.update({
        connection: "error",
        error: `No se pudo cargar el shell: ${errorMessage(cause)}`,
      });
    }
  }

  private handleClientEvent(event: T3ClientEvent, generation: number): void {
    if (generation !== this.generation) return;
    switch (event.type) {
      case "state": {
        const connection = mapClientState(event.state);
        this.update({
          connection,
          ...(connection === "live" ? { error: null } : {}),
        });
        return;
      }
      case "connected":
        this.update({ connection: "live", error: null });
        return;
      case "disconnected":
        this.update({
          connection: event.willReconnect ? "reconnecting" : "offline",
          ...(event.willReconnect
            ? {}
            : { error: event.reason ?? "La conexión con T3 Code se cerró." }),
        });
        return;
      case "error":
        this.update({ error: event.error.message });
        return;
    }
  }

  private handleShellItem(item: unknown, generation: number): void {
    if (generation !== this.generation) return;
    const next = applyShellStreamItem(this.shellSnapshot, item);
    if (next === null || next === this.shellSnapshot) return;
    this.shellSnapshot = next;
    this.applyThreadSummaries(next);
  }

  private applyShellSnapshot(snapshot: OrchestrationV2ShellSnapshot): void {
    this.shellSnapshot = snapshot;
    this.applyThreadSummaries(snapshot);
  }

  private applyThreadSummaries(snapshot: OrchestrationV2ShellSnapshot | null): void {
    const threads = snapshot === null ? [] : selectThreadSummaries(snapshot);
    const previousSelected = this.state.selectedThreadId;
    const selected = reconcileSelectedThreadId(threads, this.requestedThreadId, previousSelected);
    this.update({
      shellSnapshot: snapshot,
      shellLoaded: snapshot !== null,
      threads,
      selectedThreadId: selected,
    });
    if (selected !== previousSelected) this.syncThreadSubscription();
  }

  private syncThreadSubscription(): void {
    this.threadSubscription?.cancel();
    this.threadSubscription = null;
    this.threadCursor = null;
    this.threadStream = initialThreadStreamState;
    this.stopDemoTimer();
    this.tracker.reset();
    this.update({
      projection: null,
      stream: initialThreadStreamState,
      deltaCount: 0,
      recentDeltas: [],
      meter: this.tracker.snapshot(this.now()),
    });

    const threadId = this.state.selectedThreadId;
    if (threadId === null) return;

    if (this.state.demo) {
      if (threadId !== DEMO_IDS.thread) return;
      this.demoChunkIndex = 0;
      this.threadStream = {
        ...initialThreadStreamState,
        projection: demoProjection,
        sequence: DEMO_INITIAL_SEQUENCE,
      };
      this.threadCursor = DEMO_INITIAL_SEQUENCE;
      this.update({ stream: this.threadStream, projection: demoProjection });
      this.startDemoTimer(threadId);
      return;
    }

    const client = this.client;
    if (client === null) return;
    const generation = this.generation;
    this.threadSubscription = client.subscribeThread(threadId, {
      acceptTextDeltas: true,
      requestCompletionMarker: true,
      onValue: (item) => {
        this.handleThreadItem(item, generation, threadId);
      },
      onExit: (exit) => {
        if (generation !== this.generation || this.state.selectedThreadId !== threadId) return;
        this.threadSubscription = null;
        this.update({ error: `El stream del hilo terminó: ${describeRpcExit(exit)}` });
      },
    });
  }

  private handleThreadItem(item: unknown, generation: number, threadId: string): void {
    if (generation !== this.generation || this.state.selectedThreadId !== threadId) return;
    const classification = classifyThreadStreamItem(this.threadCursor, item);
    if (classification.action === "ignore") return;

    if (classification.action === "reset") {
      this.tracker.reset();
      const nextStream = applyThreadStreamItem(initialThreadStreamState, classification.item);
      this.threadStream = nextStream;
      this.threadCursor = classification.sequence;
      this.update({
        stream: nextStream,
        projection: nextStream.projection,
        deltaCount: 0,
        recentDeltas: [],
        meter: this.tracker.snapshot(this.now()),
      });
      return;
    }

    const nextStream = applyThreadStreamItem(this.threadStream, classification.item);
    this.threadStream = nextStream;
    this.threadCursor = classification.sequence;
    const projection = nextStream.projection;
    const deltaItem = classification.item;

    if (classification.delta && projection !== null && deltaItem.kind === "text-delta") {
      const point = selectSeriesFromDelta(deltaItem, projection);
      if (point !== null) {
        const at = Number.isFinite(point.at) && point.at > 0 ? point.at : this.now();
        this.tracker.ingestTextDelta({
          modelKey: point.modelKey,
          text: point.text,
          at,
          label: point.model.label,
          hint: {
            model: point.model.model ?? undefined,
            providerInstanceId: point.model.providerInstanceId ?? undefined,
          },
        });
        const recentDeltas = [...this.state.recentDeltas, point].slice(-MAX_RECENT_DELTAS);
        this.update({
          stream: nextStream,
          projection,
          deltaCount: this.state.deltaCount + 1,
          recentDeltas,
        });
        return;
      }
    }

    this.update({ stream: nextStream, projection });
  }

  private startDemoTimer(threadId: string): void {
    this.stopDemoTimer();
    const generation = this.generation;
    this.demoTimer = setInterval(() => {
      if (
        generation !== this.generation ||
        !this.state.demo ||
        this.state.selectedThreadId !== threadId
      ) {
        return;
      }
      this.emitDemoDelta(generation, threadId);
    }, this.demoDeltaMs);
  }

  private stopDemoTimer(): void {
    if (this.demoTimer === null) return;
    clearInterval(this.demoTimer);
    this.demoTimer = null;
  }

  private emitDemoDelta(generation: number, threadId: string): void {
    const projection = this.threadStream.projection;
    if (projection === null) return;
    const message = projection.messages.find(
      (candidate) => String(candidate.id) === DEMO_IDS.messageAssistant2 && candidate.streaming,
    );
    if (message === undefined) return;
    const sequence = (this.threadCursor ?? DEMO_INITIAL_SEQUENCE) + 1;
    const chunkIndex = this.demoChunkIndex;
    this.demoChunkIndex += 1;
    const item = buildDemoTextDelta({
      sequence,
      offset: message.text.length,
      chunk: demoChunkAt(chunkIndex),
      at: this.now(),
    });
    this.handleThreadItem(item, generation, threadId);
  }

  private startTick(): void {
    this.stopTick();
    const generation = this.generation;
    this.tickTimer = setInterval(() => {
      if (generation !== this.generation) return;
      this.update({ meter: this.tracker.tick(this.now()) });
    }, TICK_INTERVAL_MS);
  }

  private stopTick(): void {
    if (this.tickTimer === null) return;
    clearInterval(this.tickTimer);
    this.tickTimer = null;
  }

  private update(patch: Partial<PulsoState>): void {
    let changed = false;
    for (const key of Object.keys(patch) as Array<keyof PulsoState>) {
      if (!Object.is(this.state[key], patch[key])) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    this.notify();
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener();
      } catch {
        // A listener failure must not break the runtime.
      }
    }
  }
}

export type { SeriesPoint, ThreadSummary };
