import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  ORCHESTRATION_V2_WS_METHODS,
  PRIMARY_LOCAL_ENVIRONMENT_ID,
  WS_METHODS,
  type DesktopBridge,
} from "@t3tools/contracts";

import { createT3Client } from "../src/client.ts";
import type { RpcWebSocketLike } from "../src/rpc-client.ts";
import { advanceStreamSequence, shellStreamItemSequenceUpdate } from "../src/sequences.ts";

class FakeSocket implements RpcWebSocketLike {
  readonly url: string;
  readonly sent: string[] = [];
  closed = false;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: { readonly code?: number; readonly reason?: string }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
  }

  send(data: string): void {
    expect(this.closed).toBe(false);
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    if (this.closed) return;
    this.closed = true;
    this.onclose?.({
      ...(code === undefined ? {} : { code }),
      ...(reason === undefined ? {} : { reason }),
    });
  }

  open(): void {
    this.onopen?.(undefined);
  }

  receive(frame: unknown): void {
    this.onmessage?.({ data: typeof frame === "string" ? frame : JSON.stringify(frame) });
  }

  serverClose(code = 1006, reason = "lost"): void {
    this.closed = true;
    this.onclose?.({ code, reason });
  }

  frames(): Array<Record<string, unknown>> {
    return this.sent.map((data) => JSON.parse(data) as Record<string, unknown>);
  }
}

function createSocketQueue() {
  const created: FakeSocket[] = [];
  const waiters: Array<(socket: FakeSocket) => void> = [];
  return {
    created,
    create: (url: string): FakeSocket => {
      const socket = new FakeSocket(url);
      created.push(socket);
      const waiter = waiters.shift();
      if (waiter !== undefined) waiter(socket);
      return socket;
    },
    next: (index = 0): Promise<FakeSocket> => {
      const existing = created[index];
      if (existing !== undefined) return Promise.resolve(existing);
      return new Promise<FakeSocket>((resolve) => {
        const check = (socket: FakeSocket): void => {
          const target = created[index] ?? socket;
          if (created[index] !== undefined) resolve(target);
          else waiters.push(check);
        };
        waiters.push(check);
      });
    },
  };
}

const fakeBridge = (): DesktopBridge =>
  ({
    getLocalEnvironmentEnabled: () => true,
    getLocalEnvironmentBootstraps: () => [
      {
        id: PRIMARY_LOCAL_ENVIRONMENT_ID,
        label: "Local",
        httpBaseUrl: "http://127.0.0.1:3773/",
        wsBaseUrl: "ws://127.0.0.1:3773/",
      },
    ],
    getLocalEnvironmentBearerToken: async () => "bearer-token",
  }) as unknown as DesktopBridge;

afterEach(() => {
  vi.useRealTimers();
});

describe("frontend-kit high-level client", () => {
  it("correlates requests and exposes shell snapshots", async () => {
    const sockets = createSocketQueue();
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: false,
    });
    const connected = client.connect();
    const socket = await sockets.next();
    socket.open();
    await connected;
    expect(client.isConnected).toBe(true);

    const pending = client.request<{ ok: boolean }>("server.probe", {});
    const request = socket.frames()[0];
    expect(request).toMatchObject({
      _tag: "Request",
      tag: "server.probe",
      payload: {},
      headers: [],
    });
    socket.receive({
      _tag: "Exit",
      requestId: request?.id,
      exit: { _tag: "Success", value: { ok: true } },
    });
    await expect(pending).resolves.toEqual({ ok: true });

    const snapshotPromise = client.getShellSnapshot();
    const shellRequest = socket.frames().at(-1);
    expect(shellRequest).toMatchObject({
      _tag: "Request",
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeShell,
    });
    expect(shellRequest?.payload).toMatchObject({ requestCompletionMarker: true });
    socket.receive({
      _tag: "Chunk",
      requestId: shellRequest?.id,
      values: [
        {
          kind: "snapshot",
          snapshot: {
            schemaVersion: 1,
            snapshotSequence: 3,
            projects: [],
            threads: [],
            archivedThreads: [],
          },
        },
      ],
    });
    await expect(snapshotPromise).resolves.toMatchObject({ snapshotSequence: 3 });
    expect(socket.frames().at(-1)).toEqual({
      _tag: "Interrupt",
      requestId: shellRequest?.id,
    });
    client.close();
  });

  it("acks chunks, renews the ticket and resyncs threads with afterSequence after reconnect", async () => {
    vi.useFakeTimers();
    const sockets = createSocketQueue();
    let ticketCounter = 0;
    const fetchImpl = async (): Promise<Response> => {
      ticketCounter += 1;
      return new Response(JSON.stringify({ ticket: `ticket-${ticketCounter}`, expiresAt: "" }), {
        status: 200,
      });
    };
    const client = createT3Client({
      bridge: fakeBridge(),
      fetchImpl,
      createWebSocket: sockets.create,
      reconnect: { initialDelayMs: 10, maxDelayMs: 100, factor: 2 },
    });
    const connected = client.connect();
    const firstSocket = await sockets.next();
    firstSocket.open();
    await connected;
    expect(new URL(firstSocket.url).searchParams.get("wsTicket")).toBe("ticket-1");

    const received: unknown[] = [];
    const subscription = client.subscribeThread("thread-1", {
      acceptTextDeltas: true,
      onValue: (item) => received.push(item),
    });
    const initialRequest = firstSocket.frames()[0];
    expect(initialRequest).toMatchObject({
      _tag: "Request",
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeThread,
    });
    expect(initialRequest?.payload).toEqual({
      threadId: "thread-1",
      acceptTextDeltas: true,
      requestCompletionMarker: true,
    });

    firstSocket.receive({
      _tag: "Chunk",
      requestId: initialRequest?.id,
      values: [{ kind: "snapshot", snapshotSequence: 5 }],
    });
    expect(received).toHaveLength(1);
    expect(firstSocket.frames()[1]).toEqual({ _tag: "Ack", requestId: initialRequest?.id });

    firstSocket.serverClose();
    expect(client.state).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(9);
    expect(sockets.created).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    const secondSocket = await sockets.next(1);
    expect(new URL(secondSocket.url).searchParams.get("wsTicket")).toBe("ticket-2");
    secondSocket.open();

    const resyncRequest = secondSocket.frames()[0];
    expect(resyncRequest).toMatchObject({
      _tag: "Request",
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeThread,
    });
    expect(resyncRequest?.payload).toEqual({
      threadId: "thread-1",
      acceptTextDeltas: true,
      requestCompletionMarker: true,
      afterSequence: 5,
    });

    const cancelTarget = client.subscribeThread("thread-2", { onValue: () => undefined });
    const cancelRequest = secondSocket.frames().at(-1);
    expect(cancelRequest).toMatchObject({
      _tag: "Request",
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeThread,
    });
    cancelTarget.cancel();
    expect(cancelTarget.isActive()).toBe(false);
    expect(secondSocket.frames().at(-1)).toEqual({
      _tag: "Interrupt",
      requestId: cancelRequest?.id,
    });
    const countAfterCancel = received.length;
    secondSocket.receive({
      _tag: "Chunk",
      requestId: cancelRequest?.id,
      values: [{ kind: "event", sequence: 6, event: {} }],
    });
    expect(received).toHaveLength(countAfterCancel);

    subscription.cancel();
    client.close();
  });

  it("ignores enrichment shell snapshots when tracking the resume cursor", () => {
    const authoritative = { kind: "snapshot", snapshot: { snapshotSequence: 10 } };
    expect(shellStreamItemSequenceUpdate(authoritative)).toEqual({ sequence: 10, reset: true });

    const enrichment = {
      kind: "snapshot",
      snapshot: { snapshotSequence: 15 },
      resolvedRepositoryIdentityRoots: ["/repo"],
    };
    expect(shellStreamItemSequenceUpdate(enrichment)).toEqual({ sequence: undefined });
    expect(advanceStreamSequence(10, shellStreamItemSequenceUpdate(enrichment))).toBe(10);
  });

  it("subscribes once when a connected listener subscribes and cancels cleanly", async () => {
    const sockets = createSocketQueue();
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: false,
    });
    const received: unknown[] = [];
    let subscription: ReturnType<typeof client.subscribeThread> | undefined;
    client.onStateChange((state) => {
      if (state === "connected" && subscription === undefined) {
        subscription = client.subscribeThread("thread-1", {
          onValue: (item) => received.push(item),
        });
      }
    });
    const connected = client.connect();
    const socket = await sockets.next();
    socket.open();
    await connected;

    const subscribeRequests = socket
      .frames()
      .filter((frame) => frame.tag === ORCHESTRATION_V2_WS_METHODS.subscribeThread);
    expect(subscribeRequests).toHaveLength(1);
    const request = subscribeRequests[0];
    expect(subscription?.isActive()).toBe(true);

    subscription?.cancel();
    expect(subscription?.isActive()).toBe(false);
    expect(socket.frames().at(-1)).toEqual({ _tag: "Interrupt", requestId: request?.id });
    socket.receive({
      _tag: "Chunk",
      requestId: request?.id,
      values: [{ kind: "snapshot", snapshotSequence: 1 }],
    });
    expect(received).toHaveLength(0);
    client.close();
  });

  it("settles shell snapshots and subscriptions with connection_closed on close", async () => {
    const sockets = createSocketQueue();
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: false,
    });
    const connected = client.connect();
    const socket = await sockets.next();
    socket.open();
    await connected;

    const exits: unknown[] = [];
    const subscription = client.subscribeThread("thread-1", {
      onExit: (exit) => exits.push(exit),
    });
    const snapshotPromise = client.getShellSnapshot();
    client.close();

    await expect(snapshotPromise).rejects.toMatchObject({ code: "connection_closed" });
    expect(exits).toHaveLength(1);
    expect(exits[0]).toMatchObject({
      _tag: "Failure",
      cause: [{ _tag: "Fail", error: { code: "connection_closed" } }],
    });
    expect(subscription.isActive()).toBe(false);
  });

  it("settles shell snapshots and subscriptions with connection_closed on permanent disconnect", async () => {
    const sockets = createSocketQueue();
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: false,
    });
    const connected = client.connect();
    const socket = await sockets.next();
    socket.open();
    await connected;

    const exits: unknown[] = [];
    const subscription = client.subscribeThread("thread-1", {
      onExit: (exit) => exits.push(exit),
    });
    const snapshotPromise = client.getShellSnapshot();
    socket.serverClose();

    await expect(snapshotPromise).rejects.toMatchObject({ code: "connection_closed" });
    expect(exits).toHaveLength(1);
    expect(exits[0]).toMatchObject({
      _tag: "Failure",
      cause: [{ _tag: "Fail", error: { code: "connection_closed" } }],
    });
    expect(subscription.isActive()).toBe(false);
    expect(client.state).toBe("disconnected");
  });

  it("resyncs a thread subscription without afterSequence or with an explicit sequence", async () => {
    const sockets = createSocketQueue();
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: false,
    });
    const connected = client.connect();
    const socket = await sockets.next();
    socket.open();
    await connected;

    const received: Array<Record<string, unknown>> = [];
    const subscription = client.subscribeThread("thread-1", {
      acceptTextDeltas: true,
      onValue: (item) => received.push(item as unknown as Record<string, unknown>),
    });
    const firstRequest = socket.frames().at(-1);
    socket.receive({
      _tag: "Chunk",
      requestId: firstRequest?.id,
      values: [{ kind: "snapshot", snapshotSequence: 5 }],
    });
    expect(received).toHaveLength(1);

    subscription.resync();
    expect(socket.frames().at(-2)).toEqual({
      _tag: "Interrupt",
      requestId: firstRequest?.id,
    });
    const resyncRequest = socket.frames().at(-1);
    expect(resyncRequest).toMatchObject({
      _tag: "Request",
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeThread,
    });
    expect(resyncRequest?.payload).toEqual({
      threadId: "thread-1",
      acceptTextDeltas: true,
      requestCompletionMarker: true,
    });

    subscription.resync(9);
    const explicitRequest = socket.frames().at(-1);
    expect(explicitRequest?.payload).toEqual({
      threadId: "thread-1",
      acceptTextDeltas: true,
      requestCompletionMarker: true,
      afterSequence: 9,
    });
    expect(subscription.isActive()).toBe(true);
    subscription.cancel();
    client.close();
  });

  it("requests and decodes getUsageSummary, rejecting invalid summaries", async () => {
    const sockets = createSocketQueue();
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: false,
    });
    const connected = client.connect();
    const socket = await sockets.next();
    socket.open();
    await connected;

    const input = {
      sinceDay: "2026-01-01",
      untilDay: "2026-01-31",
      timeZone: "UTC",
    };
    const pending = client.getUsageSummary(input as never);
    const request = socket.frames().at(-1);
    expect(request).toMatchObject({
      _tag: "Request",
      tag: WS_METHODS.serverGetUsageSummary,
      payload: input,
    });
    const summary = {
      contractVersion: 6,
      readAt: "2026-02-01T00:00:00.000Z",
      timeZone: "UTC",
      sinceDay: "2026-01-01",
      untilDay: "2026-01-31",
      buckets: [],
      sources: [],
      pricing: { status: "fresh", source: "test", fetchedAt: null, knownModels: 0 },
      scanDurationMs: 0,
    };
    socket.receive({
      _tag: "Exit",
      requestId: request?.id,
      exit: { _tag: "Success", value: summary },
    });
    await expect(pending).resolves.toMatchObject({ contractVersion: 6, timeZone: "UTC" });

    const invalid = client.getUsageSummary(input as never);
    const invalidRequest = socket.frames().at(-1);
    socket.receive({
      _tag: "Exit",
      requestId: invalidRequest?.id,
      exit: { _tag: "Success", value: { bogus: true } },
    });
    await expect(invalid).rejects.toMatchObject({ code: "protocol_error" });
    client.close();
  });

  it("resubscribes shell without afterSequence after snapshot-required", async () => {
    const sockets = createSocketQueue();
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: false,
    });
    const connected = client.connect();
    const socket = await sockets.next();
    socket.open();
    await connected;

    const received: Array<{ kind: string }> = [];
    const subscription = client.subscribeShell({
      onValue: (item) => received.push(item as { kind: string }),
    });
    const firstRequest = socket.frames().at(-1);
    socket.receive({
      _tag: "Chunk",
      requestId: firstRequest?.id,
      values: [
        {
          kind: "snapshot",
          snapshot: {
            schemaVersion: 1,
            snapshotSequence: 20,
            projects: [],
            threads: [],
            archivedThreads: [],
          },
        },
      ],
    });
    socket.receive({
      _tag: "Chunk",
      requestId: firstRequest?.id,
      values: [{ kind: "snapshot-required" }],
    });
    expect(received.map((item) => item.kind)).toEqual(["snapshot", "snapshot-required"]);
    expect(socket.frames().at(-2)).toEqual({
      _tag: "Interrupt",
      requestId: firstRequest?.id,
    });
    const resubscribeRequest = socket.frames().at(-1);
    expect(resubscribeRequest).toMatchObject({
      _tag: "Request",
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeShell,
    });
    expect(resubscribeRequest?.payload).toMatchObject({ requestCompletionMarker: true });
    expect(
      (resubscribeRequest?.payload as Record<string, unknown> | undefined)?.afterSequence,
    ).toBeUndefined();
    expect(subscription.isActive()).toBe(true);
    subscription.cancel();
    client.close();
  });

  it("keeps the shell cursor across enrichment snapshots and reconnection", async () => {
    vi.useFakeTimers();
    const sockets = createSocketQueue();
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: { initialDelayMs: 10, maxDelayMs: 100, factor: 2 },
    });
    const connected = client.connect();
    const firstSocket = await sockets.next();
    firstSocket.open();
    await connected;

    const subscription = client.subscribeShell({ onValue: () => undefined });
    const initialRequest = firstSocket.frames().at(-1);
    firstSocket.receive({
      _tag: "Chunk",
      requestId: initialRequest?.id,
      values: [
        {
          kind: "snapshot",
          snapshot: {
            schemaVersion: 1,
            snapshotSequence: 10,
            projects: [],
            threads: [],
            archivedThreads: [],
          },
        },
        {
          kind: "snapshot",
          snapshot: {
            schemaVersion: 1,
            snapshotSequence: 15,
            projects: [],
            threads: [],
            archivedThreads: [],
          },
          resolvedRepositoryIdentityRoots: ["/repo"],
        },
      ],
    });

    firstSocket.serverClose();
    await vi.advanceTimersByTimeAsync(10);
    const secondSocket = await sockets.next(1);
    secondSocket.open();
    const resyncRequest = secondSocket.frames()[0];
    expect(resyncRequest).toMatchObject({
      _tag: "Request",
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeShell,
    });
    expect((resyncRequest?.payload as Record<string, unknown> | undefined)?.afterSequence).toBe(10);
    subscription.cancel();
    client.close();
  });

  it("sends keepalive pings, handles Pong, and reconnects after the inactivity timeout", async () => {
    vi.useFakeTimers();
    const sockets = createSocketQueue();
    const errors: Array<{ code: string }> = [];
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: { initialDelayMs: 10, maxDelayMs: 100, factor: 2 },
    });
    client.onEvent((event) => {
      if (event.type === "error") errors.push({ code: event.error.code });
    });
    const connected = client.connect();
    const firstSocket = await sockets.next();
    firstSocket.open();
    await connected;

    const pings = () => firstSocket.frames().filter((frame) => frame._tag === "Ping").length;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(pings()).toBe(1);
    firstSocket.receive({ _tag: "Pong" });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(pings()).toBe(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(firstSocket.closed).toBe(false);
    expect(pings()).toBe(3);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(firstSocket.closed).toBe(true);
    expect(client.state).toBe("reconnecting");
    expect(errors.some((error) => error.code === "connection_closed")).toBe(true);

    await vi.advanceTimersByTimeAsync(10);
    const secondSocket = await sockets.next(1);
    secondSocket.open();
    expect(client.state).toBe("connected");
    client.close();
  });

  it("reports malformed frames as protocol_error and closes the socket", async () => {
    const sockets = createSocketQueue();
    const errors: Array<{ code: string }> = [];
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: false,
    });
    client.onEvent((event) => {
      if (event.type === "error") errors.push({ code: event.error.code });
    });
    const connected = client.connect();
    const firstSocket = await sockets.next();
    firstSocket.open();
    await connected;

    firstSocket.receive("not json");
    expect(errors.some((error) => error.code === "protocol_error")).toBe(true);
    expect(firstSocket.closed).toBe(true);
    expect(client.state).toBe("disconnected");

    const second = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: false,
    });
    const secondErrors: Array<{ code: string }> = [];
    second.onEvent((event) => {
      if (event.type === "error") secondErrors.push({ code: event.error.code });
    });
    const secondConnected = second.connect();
    const secondSocket = await sockets.next(1);
    secondSocket.open();
    await secondConnected;
    secondSocket.receive({ _tag: "Chunk", requestId: "1" });
    expect(secondErrors.some((error) => error.code === "protocol_error")).toBe(true);
    expect(secondSocket.closed).toBe(true);
    client.close();
    second.close();
  });

  it("resubscribes after a Defect frame instead of leaving the subscription dead", async () => {
    vi.useFakeTimers();
    const sockets = createSocketQueue();
    const errors: Array<{ code: string }> = [];
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: { initialDelayMs: 10, maxDelayMs: 100, factor: 2 },
    });
    client.onEvent((event) => {
      if (event.type === "error") errors.push({ code: event.error.code });
    });
    const connected = client.connect();
    const firstSocket = await sockets.next();
    firstSocket.open();
    await connected;

    const exits: unknown[] = [];
    const subscription = client.subscribeThread("thread-1", {
      onExit: (exit) => exits.push(exit),
    });
    const firstRequest = firstSocket.frames().at(-1);
    firstSocket.receive({
      _tag: "Chunk",
      requestId: firstRequest?.id,
      values: [{ kind: "snapshot", snapshotSequence: 5 }],
    });
    firstSocket.receive({ _tag: "Defect", defect: { message: "boom" } });
    expect(errors.some((error) => error.code === "rpc_defect")).toBe(true);
    expect(firstSocket.closed).toBe(true);
    expect(exits).toHaveLength(0);
    expect(subscription.isActive()).toBe(true);

    await vi.advanceTimersByTimeAsync(10);
    const secondSocket = await sockets.next(1);
    secondSocket.open();
    const resubscribeRequest = secondSocket.frames()[0];
    expect(resubscribeRequest).toMatchObject({
      _tag: "Request",
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeThread,
    });
    expect(
      (resubscribeRequest?.payload as Record<string, unknown> | undefined)?.afterSequence,
    ).toBe(5);
    expect(subscription.isActive()).toBe(true);
    subscription.cancel();
    client.close();
  });

  it("resubscribes after a stream Exit Failure with a Die cause", async () => {
    const sockets = createSocketQueue();
    const errors: Array<{ code: string }> = [];
    const client = createT3Client({
      resolveSocketUrl: () => "ws://127.0.0.1:3773/ws",
      createWebSocket: sockets.create,
      reconnect: false,
    });
    client.onEvent((event) => {
      if (event.type === "error") errors.push({ code: event.error.code });
    });
    const connected = client.connect();
    const socket = await sockets.next();
    socket.open();
    await connected;

    const exits: unknown[] = [];
    const subscription = client.subscribeThread("thread-1", {
      onExit: (exit) => exits.push(exit),
    });
    const firstRequest = socket.frames().at(-1);
    socket.receive({
      _tag: "Chunk",
      requestId: firstRequest?.id,
      values: [{ kind: "snapshot", snapshotSequence: 2 }],
    });
    socket.receive({
      _tag: "Exit",
      requestId: firstRequest?.id,
      exit: { _tag: "Failure", cause: [{ _tag: "Die", defect: { message: "boom" } }] },
    });
    await Promise.resolve();
    const resubscribeRequest = socket.frames().at(-1);
    expect(resubscribeRequest).toMatchObject({
      _tag: "Request",
      tag: ORCHESTRATION_V2_WS_METHODS.subscribeThread,
    });
    expect(
      (resubscribeRequest?.payload as Record<string, unknown> | undefined)?.afterSequence,
    ).toBe(2);
    expect(errors.some((error) => error.code === "rpc_defect")).toBe(true);
    expect(exits).toHaveLength(0);
    expect(subscription.isActive()).toBe(true);
    subscription.cancel();
    client.close();
  });
});
