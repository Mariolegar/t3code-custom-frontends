import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  ORCHESTRATION_V2_WS_METHODS,
  PRIMARY_LOCAL_ENVIRONMENT_ID,
  type DesktopBridge,
} from "@t3tools/contracts";

import { createT3Client } from "../src/client.ts";
import type { RpcWebSocketLike } from "../src/rpc-client.ts";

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
});
