import {
  ORCHESTRATION_V2_WS_METHODS,
  WS_METHODS,
  type DesktopBridge,
  type OrchestrationV2ShellSnapshot,
  type OrchestrationV2ShellStreamItem,
  type OrchestrationV2SubscribeShellInput,
  type OrchestrationV2SubscribeThreadInput,
  type OrchestrationV2ThreadStreamItem,
  type UsageSummary,
  type UsageSummaryInput,
} from "@t3tools/contracts";

import { resolveDesktopConnection, type FetchLike } from "./bootstrap.ts";
import { decodeShellStreamItem, decodeThreadStreamItem, decodeUsageSummary } from "./codecs.ts";
import { connectionClosedExit, exitHasDefect, exitToError, FrontendKitError } from "./errors.ts";
import type { RpcExit } from "./protocol.ts";
import {
  createRpcClient,
  type ReconnectOptions,
  type RpcConnectionState,
  type RpcSubscription,
  type RpcWebSocketLike,
} from "./rpc-client.ts";
import {
  advanceStreamSequence,
  shellStreamItemSequenceUpdate,
  threadStreamItemSequenceUpdate,
} from "./sequences.ts";

export interface ShellSubscribeInput extends Omit<
  OrchestrationV2SubscribeShellInput,
  "afterSequence" | "requestCompletionMarker"
> {
  readonly afterSequence?: number;
  readonly requestCompletionMarker?: boolean;
}

export interface ThreadSubscribeInput extends Omit<
  OrchestrationV2SubscribeThreadInput,
  "threadId" | "afterSequence" | "requestCompletionMarker"
> {
  readonly afterSequence?: number;
  readonly requestCompletionMarker?: boolean;
}

export interface ShellSubscribeOptions extends ShellSubscribeInput {
  readonly onValue?: (item: OrchestrationV2ShellStreamItem) => void;
  readonly onExit?: (exit: RpcExit) => void;
}

export interface ThreadSubscribeOptions extends ThreadSubscribeInput {
  readonly onValue?: (item: OrchestrationV2ThreadStreamItem) => void;
  readonly onExit?: (exit: RpcExit) => void;
}

export interface T3Subscription {
  readonly id: number;
  readonly cancel: () => void;
  readonly isActive: () => boolean;
  /** Cancels and reopens the stream; omitting afterSequence forces a fresh snapshot. */
  readonly resync: (afterSequence?: number) => void;
}

export type T3ClientEvent =
  | {
      readonly type: "state";
      readonly state: RpcConnectionState;
      readonly previous: RpcConnectionState;
    }
  | { readonly type: "connected"; readonly reconnected: boolean }
  | {
      readonly type: "disconnected";
      readonly code?: number;
      readonly reason?: string;
      readonly willReconnect: boolean;
    }
  | { readonly type: "error"; readonly error: FrontendKitError };

export interface T3ClientOptions {
  readonly bridge?: DesktopBridge;
  readonly fetchImpl?: FetchLike;
  readonly createWebSocket?: (url: string) => RpcWebSocketLike;
  readonly resolveSocketUrl?: () => string | Promise<string>;
  readonly reconnect?: boolean | ReconnectOptions;
  readonly pingIntervalMs?: number;
  readonly pingTimeoutMs?: number;
}

export interface T3Client {
  readonly state: RpcConnectionState;
  readonly isConnected: boolean;
  connect(): Promise<void>;
  close(): void;
  onEvent(listener: (event: T3ClientEvent) => void): () => void;
  onStateChange(listener: (state: RpcConnectionState) => void): () => void;
  request<T = unknown>(tag: string, payload: unknown): Promise<T>;
  getUsageSummary(input: UsageSummaryInput): Promise<UsageSummary>;
  subscribeShell(options?: ShellSubscribeOptions): T3Subscription;
  getShellSnapshot(options?: ShellSubscribeInput): Promise<OrchestrationV2ShellSnapshot>;
  subscribeThread(threadId: string, options?: ThreadSubscribeOptions): T3Subscription;
}

interface SubscriptionDescriptor {
  readonly id: number;
  readonly tag: string;
  readonly payloadForAttempt: () => unknown;
  readonly handleValue: (raw: unknown) => void;
  readonly handleExit: (exit: RpcExit) => void;
  readonly setSequence: (sequence: number | undefined) => void;
  currentHandle: RpcSubscription | undefined;
  closed: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

class T3ClientImpl implements T3Client {
  private readonly listeners = new Set<(event: T3ClientEvent) => void>();
  private readonly subscriptions = new Map<number, SubscriptionDescriptor>();
  private readonly rpc: ReturnType<typeof createRpcClient>;
  private nextSubscriptionId = 1;

  constructor(options: T3ClientOptions) {
    const resolveSocketUrl =
      options.resolveSocketUrl ??
      (async () => {
        const connection = await resolveDesktopConnection({
          ...(options.bridge === undefined ? {} : { bridge: options.bridge }),
          ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
        });
        return connection.wsUrl;
      });
    this.rpc = createRpcClient({
      getSocketUrl: resolveSocketUrl,
      ...(options.createWebSocket === undefined
        ? {}
        : { createWebSocket: options.createWebSocket }),
      ...(options.reconnect === undefined ? {} : { reconnect: options.reconnect }),
      ...(options.pingIntervalMs === undefined ? {} : { pingIntervalMs: options.pingIntervalMs }),
      ...(options.pingTimeoutMs === undefined ? {} : { pingTimeoutMs: options.pingTimeoutMs }),
      onStateChange: (state, previous) => this.emit({ type: "state", state, previous }),
      onOpen: ({ reconnected }) => {
        this.emit({ type: "connected", reconnected });
        for (const descriptor of Array.from(this.subscriptions.values())) {
          this.startDescriptor(descriptor);
        }
      },
      onClose: ({ code, reason, willReconnect }) => {
        this.emit({
          type: "disconnected",
          ...(code === undefined ? {} : { code }),
          ...(reason === undefined ? {} : { reason }),
          willReconnect,
        });
      },
      onError: (error) => this.emit({ type: "error", error }),
    });
  }

  get state(): RpcConnectionState {
    return this.rpc.state;
  }

  get isConnected(): boolean {
    return this.rpc.isConnected;
  }

  connect(): Promise<void> {
    if (this.rpc.isConnected) return Promise.resolve();
    return this.rpc.connect();
  }

  close(): void {
    const exit = connectionClosedExit("T3 client was closed.");
    for (const descriptor of Array.from(this.subscriptions.values())) {
      descriptor.closed = true;
      descriptor.currentHandle = undefined;
      try {
        descriptor.handleExit(exit);
      } catch (cause) {
        this.reportListenerError(cause);
      }
    }
    this.subscriptions.clear();
    this.rpc.close();
  }

  onEvent(listener: (event: T3ClientEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onStateChange(listener: (state: RpcConnectionState) => void): () => void {
    return this.onEvent((event) => {
      if (event.type === "state") listener(event.state);
    });
  }

  request<T = unknown>(tag: string, payload: unknown): Promise<T> {
    return this.rpc.request<T>(tag, payload);
  }

  async getUsageSummary(input: UsageSummaryInput): Promise<UsageSummary> {
    const raw = await this.rpc.request<unknown>(WS_METHODS.serverGetUsageSummary, input);
    const decoded = decodeUsageSummary(raw);
    if (decoded === null) {
      throw new FrontendKitError("protocol_error", "T3 server returned an invalid usage summary.");
    }
    return decoded;
  }

  subscribeShell(options: ShellSubscribeOptions = {}): T3Subscription {
    const { onValue, onExit, afterSequence, requestCompletionMarker, ...input } = options;
    const id = this.nextSubscriptionId;
    this.nextSubscriptionId += 1;
    let lastSequence = afterSequence;
    let descriptor: SubscriptionDescriptor;
    descriptor = {
      id,
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeShell,
      payloadForAttempt: () => ({
        ...input,
        requestCompletionMarker: requestCompletionMarker ?? true,
        ...(lastSequence === undefined ? {} : { afterSequence: lastSequence }),
      }),
      handleValue: (raw) => {
        const snapshotRequired = isRecord(raw) && raw.kind === "snapshot-required";
        if (snapshotRequired) {
          lastSequence = undefined;
          const current = descriptor.currentHandle;
          descriptor.currentHandle = undefined;
          current?.cancel();
        } else {
          lastSequence = advanceStreamSequence(lastSequence, shellStreamItemSequenceUpdate(raw));
        }
        const item = decodeShellStreamItem(raw) ?? (raw as OrchestrationV2ShellStreamItem);
        try {
          onValue?.(item);
        } catch (cause) {
          this.reportListenerError(cause);
        }
        if (snapshotRequired) this.startDescriptor(descriptor);
      },
      handleExit: (exit) => {
        onExit?.(exit);
      },
      setSequence: (sequence) => {
        lastSequence = sequence;
      },
      currentHandle: undefined,
      closed: false,
    };
    this.subscriptions.set(id, descriptor);
    if (this.rpc.isConnected) this.startDescriptor(descriptor);
    return {
      id,
      cancel: () => this.cancelSubscription(id),
      isActive: () => this.subscriptions.has(id),
      resync: (afterSequence) => this.resyncSubscription(id, afterSequence),
    };
  }

  getShellSnapshot(options: ShellSubscribeInput = {}): Promise<OrchestrationV2ShellSnapshot> {
    return new Promise<OrchestrationV2ShellSnapshot>((resolve, reject) => {
      let settled = false;
      let subscription: T3Subscription | undefined;
      const finish = (action: () => void): void => {
        if (settled) return;
        settled = true;
        subscription?.cancel();
        action();
      };
      subscription = this.subscribeShell({
        ...options,
        onValue: (item) => {
          if (item.kind === "snapshot") finish(() => resolve(item.snapshot));
        },
        onExit: (exit) => finish(() => reject(exitToError(exit))),
      });
      if (settled) subscription.cancel();
    });
  }

  subscribeThread(threadId: string, options: ThreadSubscribeOptions = {}): T3Subscription {
    const { onValue, onExit, afterSequence, requestCompletionMarker, ...input } = options;
    const id = this.nextSubscriptionId;
    this.nextSubscriptionId += 1;
    let lastSequence = afterSequence;
    const descriptor: SubscriptionDescriptor = {
      id,
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeThread,
      payloadForAttempt: () => ({
        ...input,
        threadId,
        requestCompletionMarker: requestCompletionMarker ?? true,
        ...(lastSequence === undefined ? {} : { afterSequence: lastSequence }),
      }),
      handleValue: (raw) => {
        lastSequence = advanceStreamSequence(lastSequence, threadStreamItemSequenceUpdate(raw));
        const item = decodeThreadStreamItem(raw) ?? (raw as OrchestrationV2ThreadStreamItem);
        try {
          onValue?.(item);
        } catch (cause) {
          this.reportListenerError(cause);
        }
      },
      handleExit: (exit) => {
        onExit?.(exit);
      },
      setSequence: (sequence) => {
        lastSequence = sequence;
      },
      currentHandle: undefined,
      closed: false,
    };
    this.subscriptions.set(id, descriptor);
    if (this.rpc.isConnected) this.startDescriptor(descriptor);
    return {
      id,
      cancel: () => this.cancelSubscription(id),
      isActive: () => this.subscriptions.has(id),
      resync: (afterSequence) => this.resyncSubscription(id, afterSequence),
    };
  }

  private startDescriptor(descriptor: SubscriptionDescriptor): void {
    if (descriptor.closed || descriptor.currentHandle !== undefined || !this.rpc.isConnected) {
      return;
    }
    let handle: RpcSubscription | undefined;
    try {
      handle = this.rpc.subscribe(descriptor.tag, descriptor.payloadForAttempt(), {
        onValue: (raw) => {
          if (descriptor.closed) return;
          descriptor.handleValue(raw);
        },
        onExit: (exit) => {
          if (descriptor.closed) return;
          if (descriptor.currentHandle === handle) descriptor.currentHandle = undefined;
          if (exitHasDefect(exit)) {
            this.scheduleResubscribe(descriptor);
            return;
          }
          descriptor.closed = true;
          this.subscriptions.delete(descriptor.id);
          try {
            descriptor.handleExit(exit);
          } catch (cause) {
            this.reportListenerError(cause);
          }
        },
        onDisconnect: () => {
          if (descriptor.currentHandle === handle) descriptor.currentHandle = undefined;
        },
      });
    } catch (cause) {
      this.reportListenerError(cause);
      return;
    }
    if (descriptor.closed) handle.cancel();
    else descriptor.currentHandle = handle;
  }

  private scheduleResubscribe(descriptor: SubscriptionDescriptor): void {
    queueMicrotask(() => {
      if (descriptor.closed) return;
      if (descriptor.currentHandle !== undefined) return;
      if (!this.rpc.isConnected) return;
      this.startDescriptor(descriptor);
    });
  }

  private resyncSubscription(id: number, afterSequence: number | undefined): void {
    const descriptor = this.subscriptions.get(id);
    if (descriptor === undefined || descriptor.closed) return;
    descriptor.setSequence(afterSequence);
    const handle = descriptor.currentHandle;
    descriptor.currentHandle = undefined;
    handle?.cancel();
    if (this.rpc.isConnected) this.startDescriptor(descriptor);
  }

  private cancelSubscription(id: number): void {
    const descriptor = this.subscriptions.get(id);
    if (descriptor === undefined) return;
    descriptor.closed = true;
    this.subscriptions.delete(id);
    const handle = descriptor.currentHandle;
    descriptor.currentHandle = undefined;
    handle?.cancel();
  }

  private reportListenerError(cause: unknown): void {
    const error =
      cause instanceof FrontendKitError
        ? cause
        : new FrontendKitError(
            "protocol_error",
            cause instanceof Error ? cause.message : "Frontend kit listener failed.",
            cause,
          );
    this.emit({ type: "error", error });
  }

  private emit(event: T3ClientEvent): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(event);
      } catch {
        // Listener failures must not break the client.
      }
    }
  }
}

export function createT3Client(options: T3ClientOptions = {}): T3Client {
  return new T3ClientImpl(options);
}
