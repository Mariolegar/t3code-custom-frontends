// @effect-diagnostics globalTimers:off globalDate:off - This browser transport runs without an Effect runtime.
import { connectionClosedExit, exitHasDefect, FrontendKitError, RpcRemoteError } from "./errors.ts";
import {
  encodeRpcAck,
  encodeRpcInterrupt,
  encodeRpcPing,
  encodeRpcRequest,
  parseRpcFramesResult,
  type RpcExit,
} from "./protocol.ts";

const DEFAULT_PING_INTERVAL_MS = 5_000;
const DEFAULT_PING_TIMEOUT_MS = 15_000;

export type RpcConnectionState =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "closed";

export interface ReconnectOptions {
  readonly initialDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly factor?: number;
}

export interface RpcWebSocketLike {
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { readonly code?: number; readonly reason?: string }) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface RpcOpenInfo {
  readonly attempt: number;
  readonly reconnected: boolean;
}

export interface RpcCloseInfo {
  readonly code?: number;
  readonly reason?: string;
  readonly willReconnect: boolean;
}

export interface RpcClientOptions {
  readonly getSocketUrl: () => string | Promise<string>;
  readonly createWebSocket?: (url: string) => RpcWebSocketLike;
  readonly reconnect?: boolean | ReconnectOptions;
  readonly pingIntervalMs?: number;
  readonly pingTimeoutMs?: number;
  readonly onStateChange?: (state: RpcConnectionState, previous: RpcConnectionState) => void;
  readonly onOpen?: (info: RpcOpenInfo) => void;
  readonly onClose?: (info: RpcCloseInfo) => void;
  readonly onError?: (error: FrontendKitError) => void;
}

export interface RpcStreamHandlers<T = unknown> {
  readonly onValue?: (value: T) => void;
  readonly onExit?: (exit: RpcExit<T>) => void;
  readonly onDisconnect?: () => void;
}

export interface RpcSubscription {
  readonly id: string;
  readonly cancel: () => void;
}

interface PendingRequest {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  lastChunk: unknown;
}

interface ActiveStream {
  readonly onValue: ((value: unknown) => void) | undefined;
  readonly onExit: ((exit: RpcExit) => void) | undefined;
  readonly onDisconnect: (() => void) | undefined;
}

interface ConnectionWaiter {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

function createDefaultWebSocket(url: string): RpcWebSocketLike {
  const socket = new WebSocket(url);
  const adapter: RpcWebSocketLike = {
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: (data) => socket.send(data),
    close: (code, reason) => {
      if (code === undefined) socket.close();
      else if (reason === undefined) socket.close(code);
      else socket.close(code, reason);
    },
  };
  socket.onopen = (event) => adapter.onopen?.(event);
  socket.onmessage = (event) => adapter.onmessage?.({ data: event.data });
  socket.onerror = (event) => adapter.onerror?.(event);
  socket.onclose = (event) => adapter.onclose?.({ code: event.code, reason: event.reason });
  return adapter;
}

function toFrontendKitError(
  code: "connection_failed" | "protocol_error" | "connection_closed",
  message: string,
  cause: unknown,
): FrontendKitError {
  return cause instanceof FrontendKitError
    ? cause
    : new FrontendKitError(code, cause instanceof Error ? cause.message : message, cause);
}

export class T3RpcClient {
  private readonly options: RpcClientOptions;
  private stateValue: RpcConnectionState = "idle";
  private socket: RpcWebSocketLike | null = null;
  private nextIdValue = 1;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly streams = new Map<string, ActiveStream>();
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private lastInboundAt = 0;
  private closeRequested = false;
  private hasConnected = false;
  private reconnectAttempts = 0;
  private connectPromise: Promise<void> | undefined;
  private readonly connectWaiters: ConnectionWaiter[] = [];

  constructor(options: RpcClientOptions) {
    this.options = options;
  }

  get state(): RpcConnectionState {
    return this.stateValue;
  }

  get isConnected(): boolean {
    return this.stateValue === "connected" && this.socket !== null;
  }

  async connect(): Promise<void> {
    if (this.stateValue === "connected") return;
    if (this.connectPromise !== undefined) return this.connectPromise;
    if (this.stateValue === "closed") {
      this.closeRequested = false;
      this.hasConnected = false;
      this.reconnectAttempts = 0;
      this.setState("idle");
    }
    if (this.stateValue === "reconnecting") {
      const promise = new Promise<void>((resolve, reject) => {
        this.connectWaiters.push({ resolve, reject });
      });
      this.connectPromise = promise;
      try {
        await promise;
      } finally {
        if (this.connectPromise === promise) this.connectPromise = undefined;
      }
      return;
    }
    this.closeRequested = false;
    this.setState("connecting");
    const promise = this.connectSocket(false);
    this.connectPromise = promise;
    try {
      await promise;
    } finally {
      if (this.connectPromise === promise) this.connectPromise = undefined;
    }
  }

  close(): void {
    this.closeRequested = true;
    if (this.reconnectTimer !== undefined) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    this.stopPing();
    const socket = this.socket;
    this.socket = null;
    if (socket !== null) {
      for (const key of this.streams.keys()) {
        try {
          socket.send(encodeRpcInterrupt(key));
        } catch {
          // The socket may already be closing.
        }
      }
      try {
        socket.close(1000, "client closed");
      } catch {
        // Ignore close failures on an already closed socket.
      }
    }
    const error = new FrontendKitError("connection_closed", "T3 RPC client was closed.");
    this.failStreams(connectionClosedExit(error.message));
    this.failPending(error);
    const waiters = this.connectWaiters.splice(0);
    for (const waiter of waiters) waiter.reject(error);
    this.setState("closed");
  }

  request<T = unknown>(tag: string, payload: unknown): Promise<T> {
    const socket = this.socket;
    if (socket === null || this.stateValue !== "connected") {
      return Promise.reject(
        new FrontendKitError("not_connected", "T3 RPC client is not connected."),
      );
    }
    const id = this.nextId();
    let encoded: string;
    try {
      encoded = encodeRpcRequest(id, tag, payload);
    } catch (cause) {
      return Promise.reject(
        new FrontendKitError("protocol_error", "Could not encode the RPC request.", cause),
      );
    }
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        lastChunk: undefined,
      });
      try {
        socket.send(encoded);
      } catch (cause) {
        this.pending.delete(id);
        reject(new FrontendKitError("connection_closed", "Could not send the RPC request.", cause));
        try {
          socket.close();
        } catch {
          // Ignore close failures.
        }
      }
    });
  }

  subscribe<T = unknown>(
    tag: string,
    payload: unknown,
    handlers: RpcStreamHandlers<T> = {},
  ): RpcSubscription {
    const socket = this.socket;
    if (socket === null || this.stateValue !== "connected") {
      throw new FrontendKitError("not_connected", "T3 RPC client is not connected.");
    }
    const id = this.nextId();
    let encoded: string;
    try {
      encoded = encodeRpcRequest(id, tag, payload);
    } catch (cause) {
      throw new FrontendKitError("protocol_error", "Could not encode the RPC subscription.", cause);
    }
    const entry: ActiveStream = {
      onValue:
        handlers.onValue === undefined ? undefined : (value) => handlers.onValue?.(value as T),
      onExit:
        handlers.onExit === undefined ? undefined : (exit) => handlers.onExit?.(exit as RpcExit<T>),
      onDisconnect: handlers.onDisconnect,
    };
    this.streams.set(id, entry);
    try {
      socket.send(encoded);
    } catch (cause) {
      this.streams.delete(id);
      const error = new FrontendKitError(
        "connection_closed",
        "Could not send the RPC subscription.",
        cause,
      );
      this.reportError(error);
      throw error;
    }
    let cancelled = false;
    return {
      id,
      cancel: () => {
        if (cancelled) return;
        cancelled = true;
        if (this.streams.get(id) !== entry) return;
        this.streams.delete(id);
        this.sendRaw(encodeRpcInterrupt(id));
      },
    };
  }

  private nextId(): string {
    const id = String(this.nextIdValue);
    this.nextIdValue += 1;
    return id;
  }

  private setState(next: RpcConnectionState): void {
    if (this.stateValue === next) return;
    const previous = this.stateValue;
    this.stateValue = next;
    try {
      this.options.onStateChange?.(next, previous);
    } catch (cause) {
      this.reportError(cause);
    }
  }

  private reportError(cause: unknown): void {
    const error =
      cause instanceof FrontendKitError
        ? cause
        : new FrontendKitError(
            "protocol_error",
            cause instanceof Error ? cause.message : "Unexpected frontend kit error.",
            cause,
          );
    try {
      this.options.onError?.(error);
    } catch {
      // Listener failures must not break the transport.
    }
  }

  private sendRaw(data: string): boolean {
    const socket = this.socket;
    if (socket === null) return false;
    try {
      socket.send(data);
      return true;
    } catch (cause) {
      this.reportError(
        new FrontendKitError("connection_closed", "Could not send RPC frame.", cause),
      );
      return false;
    }
  }

  private failPending(error: FrontendKitError): void {
    const pending = Array.from(this.pending.values());
    this.pending.clear();
    for (const request of pending) request.reject(error);
  }

  private failStreams(exit: RpcExit): void {
    if (this.streams.size === 0) return;
    const active = Array.from(this.streams.values());
    this.streams.clear();
    for (const stream of active) {
      try {
        stream.onExit?.(exit);
      } catch (cause) {
        this.reportError(cause);
      }
    }
  }

  private disconnectStreams(): void {
    if (this.streams.size === 0) return;
    const active = Array.from(this.streams.values());
    this.streams.clear();
    for (const stream of active) {
      try {
        stream.onDisconnect?.();
      } catch (cause) {
        this.reportError(cause);
      }
    }
  }

  private connectSocket(isReconnect: boolean): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      void this.runAttempt(isReconnect, resolve, reject);
    });
  }

  private handleAttemptFailure(
    isReconnect: boolean,
    reject: (error: Error) => void,
    error: FrontendKitError,
  ): void {
    this.reportError(error);
    if (this.closeRequested) {
      if (!isReconnect) this.setState("closed");
      reject(error);
      return;
    }
    if (isReconnect) {
      this.scheduleReconnect();
      reject(error);
      return;
    }
    this.setState("disconnected");
    reject(error);
  }

  private async runAttempt(
    isReconnect: boolean,
    resolve: () => void,
    reject: (error: Error) => void,
  ): Promise<void> {
    const attempt = isReconnect ? this.reconnectAttempts + 1 : 1;
    let url: string;
    try {
      url = await this.options.getSocketUrl();
    } catch (cause) {
      this.handleAttemptFailure(
        isReconnect,
        reject,
        toFrontendKitError("connection_failed", "Could not resolve the T3 WebSocket URL.", cause),
      );
      return;
    }
    if (this.closeRequested) {
      const error = new FrontendKitError("connection_closed", "T3 RPC client was closed.");
      if (isReconnect) reject(error);
      else {
        this.setState("closed");
        reject(error);
      }
      return;
    }
    let socket: RpcWebSocketLike;
    try {
      socket = (this.options.createWebSocket ?? createDefaultWebSocket)(url);
    } catch (cause) {
      this.handleAttemptFailure(
        isReconnect,
        reject,
        toFrontendKitError("connection_failed", "Could not open the T3 WebSocket.", cause),
      );
      return;
    }
    this.socket = socket;
    let opened = false;
    let closedHandled = false;

    const handleClosed = (event?: { readonly code?: number; readonly reason?: string }): void => {
      if (closedHandled) return;
      closedHandled = true;
      if (this.socket === socket) this.socket = null;
      this.stopPing();
      const error = new FrontendKitError(
        opened ? "connection_closed" : "connection_failed",
        opened ? "T3 WebSocket connection closed." : "Could not connect to the T3 WebSocket.",
      );
      this.failPending(error);
      if (opened) {
        const willReconnect = !this.closeRequested && this.options.reconnect !== false;
        if (willReconnect) this.disconnectStreams();
        else this.failStreams(connectionClosedExit(error.message));
        try {
          this.options.onClose?.({
            ...(event?.code === undefined ? {} : { code: event.code }),
            ...(event?.reason === undefined ? {} : { reason: event.reason }),
            willReconnect,
          });
        } catch (cause) {
          this.reportError(cause);
        }
        if (this.closeRequested) {
          this.setState("closed");
          return;
        }
        if (!willReconnect) {
          this.setState("disconnected");
          return;
        }
        this.scheduleReconnect();
        return;
      }
      if (this.closeRequested) {
        this.failStreams(connectionClosedExit(error.message));
        this.setState("closed");
        reject(error);
        return;
      }
      if (isReconnect) {
        this.reportError(error);
        this.scheduleReconnect();
        reject(error);
        return;
      }
      this.setState("disconnected");
      reject(error);
    };

    socket.onopen = () => {
      if (closedHandled || this.socket !== socket || this.closeRequested) {
        try {
          socket.close();
        } catch {
          // Ignore close failures.
        }
        return;
      }
      opened = true;
      this.reconnectAttempts = 0;
      const reconnected = this.hasConnected;
      this.hasConnected = true;
      this.setState("connected");
      this.startPing(socket, () => {
        this.reportError(
          new FrontendKitError("connection_closed", "T3 WebSocket stopped responding."),
        );
        try {
          socket.close(4000, "ping timeout");
        } catch {
          // Ignore close failures.
        }
        handleClosed({ code: 4000, reason: "ping timeout" });
      });
      try {
        this.options.onOpen?.({ attempt, reconnected });
      } catch (cause) {
        this.reportError(cause);
      }
      resolve();
      const waiters = this.connectWaiters.splice(0);
      for (const waiter of waiters) waiter.resolve();
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket || closedHandled) return;
      this.lastInboundAt = Date.now();
      this.handleMessage(event.data);
    };
    socket.onerror = (event) => {
      if (opened || closedHandled) return;
      try {
        socket.close();
      } catch {
        // Ignore close failures.
      }
      handleClosed({ reason: typeof event === "string" ? event : "socket error" });
    };
    socket.onclose = (event) => {
      handleClosed(event);
    };
  }

  private scheduleReconnect(): void {
    if (this.closeRequested || this.options.reconnect === false) return;
    if (this.reconnectTimer !== undefined) return;
    this.setState("reconnecting");
    const reconnect = typeof this.options.reconnect === "object" ? this.options.reconnect : {};
    const initial = Math.max(0, reconnect.initialDelayMs ?? 250);
    const max = Math.max(initial, reconnect.maxDelayMs ?? 10_000);
    const factor = reconnect.factor ?? 2;
    const delay = Math.min(max, initial * factor ** this.reconnectAttempts);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (this.closeRequested) return;
      void this.connectSocket(true).catch(() => undefined);
    }, delay);
  }

  private startPing(socket: RpcWebSocketLike, onTimeout: () => void): void {
    this.stopPing();
    const interval = this.options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
    if (!Number.isFinite(interval) || interval <= 0) return;
    const timeout = this.options.pingTimeoutMs ?? DEFAULT_PING_TIMEOUT_MS;
    this.lastInboundAt = Date.now();
    this.pingTimer = setInterval(() => {
      if (this.socket !== socket) return;
      const now = Date.now();
      if (timeout > 0 && now - this.lastInboundAt >= timeout) {
        onTimeout();
        return;
      }
      this.sendRaw(encodeRpcPing());
    }, interval);
  }

  private stopPing(): void {
    if (this.pingTimer === undefined) return;
    clearInterval(this.pingTimer);
    this.pingTimer = undefined;
  }

  private handleMessage(data: unknown): void {
    const parsed = parseRpcFramesResult(data);
    for (const issue of parsed.issues) {
      this.reportError(new FrontendKitError("protocol_error", issue.message));
    }
    for (const frame of parsed.frames) {
      switch (frame._tag) {
        case "Pong":
        case "Ping":
        case "Ack":
        case "Request":
          break;
        case "Chunk": {
          const key = String(frame.requestId);
          const pending = this.pending.get(key);
          const stream = this.streams.get(key);
          if (pending === undefined && stream === undefined) break;
          this.sendRaw(encodeRpcAck(key));
          if (pending !== undefined && frame.values.length > 0) {
            pending.lastChunk = frame.values[frame.values.length - 1];
          }
          if (stream?.onValue !== undefined) {
            for (const value of frame.values) {
              try {
                stream.onValue(value);
              } catch (cause) {
                this.reportError(cause);
              }
            }
          }
          break;
        }
        case "Exit": {
          const key = String(frame.requestId);
          const pending = this.pending.get(key);
          if (pending !== undefined) {
            this.pending.delete(key);
            if (frame.exit._tag === "Success") {
              pending.resolve(
                frame.exit.value === undefined ? pending.lastChunk : frame.exit.value,
              );
            } else {
              pending.reject(new RpcRemoteError(frame.exit));
            }
          }
          const stream = this.streams.get(key);
          if (stream !== undefined) {
            this.streams.delete(key);
            if (exitHasDefect(frame.exit)) {
              this.reportError(
                new FrontendKitError(
                  "rpc_defect",
                  "T3 stream ended with an RPC defect.",
                  frame.exit,
                ),
              );
            }
            try {
              stream.onExit?.(frame.exit);
            } catch (cause) {
              this.reportError(cause);
            }
          }
          break;
        }
        case "Defect": {
          const error = new FrontendKitError(
            "rpc_defect",
            "T3 server reported an RPC defect.",
            frame.defect,
          );
          this.reportError(error);
          this.failPending(error);
          const active = Array.from(this.streams.values());
          this.streams.clear();
          for (const stream of active) {
            try {
              stream.onExit?.({
                _tag: "Failure",
                cause: [{ _tag: "Die", defect: frame.defect }],
              });
            } catch (cause) {
              this.reportError(cause);
            }
          }
          const socket = this.socket;
          if (socket !== null) {
            try {
              socket.close(1011, "rpc defect");
            } catch {
              // Ignore close failures.
            }
          }
          break;
        }
      }
    }
    if (parsed.issues.length > 0) {
      const socket = this.socket;
      if (socket !== null) {
        try {
          socket.close(1002, "protocol error");
        } catch {
          // Ignore close failures.
        }
      }
    }
  }
}

export function createRpcClient(options: RpcClientOptions): T3RpcClient {
  return new T3RpcClient(options);
}
