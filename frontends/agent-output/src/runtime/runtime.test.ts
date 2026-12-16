import { describe, expect, it, vi } from "vite-plus/test";

import { DEMO_IDS, demoShellSnapshot } from "../data/fixtures.ts";
import { selectThreadSummaries } from "../data/selectors.ts";
import { buildDemoTextDelta, demoChunkAt, DEMO_DELTA_CHUNKS } from "./demo.ts";
import { PulsoRuntime } from "./PulsoRuntime.ts";
import { reconcileSelectedThreadId, selectInitialThreadId } from "./selection.ts";
import { applyShellStreamItem } from "./shell.ts";
import { classifyThreadStreamItem, isThreadStreamItem } from "./stream.ts";
import { isDemoRequested, readRequestedThreadId, setThreadInHash } from "./url.ts";

describe("url del runtime", () => {
  it("detecta demo=1 en query o hash", () => {
    expect(isDemoRequested("?demo=1", "#/ahora")).toBe(true);
    expect(isDemoRequested("", "#/flujo?thread=abc&demo=1")).toBe(true);
    expect(isDemoRequested("?demo=0", "#/ahora")).toBe(false);
    expect(isDemoRequested("", "#/ahora")).toBe(false);
  });

  it("lee ?thread= de query y hash, con prioridad al hash", () => {
    expect(readRequestedThreadId("?thread=search", "#/ahora?thread=hash")).toBe("hash");
    expect(readRequestedThreadId("?thread=search", "#/ahora")).toBe("search");
    expect(readRequestedThreadId("", "#/ahora?thread=")).toBeNull();
    expect(readRequestedThreadId("", "#/ahora")).toBeNull();
  });

  it("cambia el hilo preservando ruta y otros parámetros del hash", () => {
    expect(setThreadInHash("#/flujo?demo=1", "hilo-1")).toBe("#/flujo?demo=1&thread=hilo-1");
    expect(setThreadInHash("#/design?thread=viejo", "nuevo")).toBe("#/design?thread=nuevo");
    expect(setThreadInHash("#/costos?thread=viejo", null)).toBe("#/costos");
    expect(setThreadInHash("", "abc")).toBe("#/ahora?thread=abc");
  });
});

describe("selección de hilo", () => {
  const threads = selectThreadSummaries(demoShellSnapshot);

  it("prefiere el hilo pedido, luego el activo y por último el reciente no archivado", () => {
    expect(selectInitialThreadId(threads, DEMO_IDS.claudeThread)).toBe(DEMO_IDS.claudeThread);
    expect(selectInitialThreadId(threads)).toBe(DEMO_IDS.thread);
    expect(selectInitialThreadId(threads, "inexistente")).toBe(DEMO_IDS.thread);
    expect(selectInitialThreadId([])).toBeNull();

    const onlyArchived = threads.filter((thread) => thread.archived);
    expect(selectInitialThreadId(onlyArchived)).toBe(DEMO_IDS.archivedThread);
  });

  it("reconcilia preservando el hilo actual salvo pedido explícito o hilo eliminado", () => {
    expect(reconcileSelectedThreadId(threads, DEMO_IDS.claudeThread, DEMO_IDS.thread)).toBe(
      DEMO_IDS.claudeThread,
    );
    expect(reconcileSelectedThreadId(threads, null, DEMO_IDS.claudeThread)).toBe(
      DEMO_IDS.claudeThread,
    );
    expect(reconcileSelectedThreadId(threads, null, "eliminado")).toBe(DEMO_IDS.thread);
    expect(reconcileSelectedThreadId(threads, "inexistente", DEMO_IDS.claudeThread)).toBe(
      DEMO_IDS.thread,
    );
  });
});

describe("reducer de shell", () => {
  it("aplica snapshot y tolera frames desconocidos", () => {
    expect(applyShellStreamItem(null, { kind: "unknown.frame", sequence: 1 })).toBeNull();
    const snapshot = applyShellStreamItem(null, {
      kind: "snapshot",
      snapshot: demoShellSnapshot,
    });
    expect(snapshot).toBe(demoShellSnapshot);
    expect(applyShellStreamItem(snapshot, { kind: "cursor", sequence: 43 })).toBe(snapshot);
    expect(applyShellStreamItem(snapshot, { kind: "synchronized" })).toBe(snapshot);
  });

  it("actualiza, mueve y elimina hilos sin mutar el snapshot original", () => {
    const removed = applyShellStreamItem(demoShellSnapshot, {
      kind: "thread.removed",
      sequence: 43,
      location: "active",
      threadId: DEMO_IDS.claudeThread,
    });
    expect(removed?.threads).toHaveLength(2);
    expect(demoShellSnapshot.threads).toHaveLength(3);
    expect(removed?.snapshotSequence).toBe(43);

    const claude = demoShellSnapshot.threads.find(
      (thread) => String(thread.id) === DEMO_IDS.claudeThread,
    )!;
    const archived = applyShellStreamItem(demoShellSnapshot, {
      kind: "thread.updated",
      sequence: 44,
      location: "archive",
      thread: claude,
    });
    expect(archived?.threads.some((thread) => String(thread.id) === DEMO_IDS.claudeThread)).toBe(
      false,
    );
    expect(
      archived?.archivedThreads.some((thread) => String(thread.id) === DEMO_IDS.claudeThread),
    ).toBe(true);

    const patched = applyShellStreamItem(demoShellSnapshot, {
      kind: "thread.patched",
      sequence: 45,
      location: "active",
      threadId: DEMO_IDS.claudeThread,
      patch: { title: "Título parcheado" },
    });
    expect(
      patched?.threads.find((thread) => String(thread.id) === DEMO_IDS.claudeThread)?.title,
    ).toBe("Título parcheado");
  });
});

describe("secuencia y deduplicado del stream", () => {
  const delta = {
    kind: "text-delta",
    sequence: 101,
    target: "turn-item",
    id: DEMO_IDS.itemAssistant2,
    offset: 0,
    chunk: "hola",
    occurredAt: "2026-06-20T00:05:30.000Z",
  };

  it("ignora frames desconocidos o malformados sin avanzar el cursor", () => {
    expect(classifyThreadStreamItem(10, null)).toEqual({ action: "ignore", sequence: 10 });
    expect(classifyThreadStreamItem(10, { kind: "raro", sequence: 11 })).toEqual({
      action: "ignore",
      sequence: 10,
    });
    expect(classifyThreadStreamItem(10, { kind: "text-delta", sequence: 11 })).toEqual({
      action: "ignore",
      sequence: 10,
    });
    expect(isThreadStreamItem(delta)).toBe(true);
    expect(isThreadStreamItem({ kind: "event", sequence: 1, event: {} })).toBe(false);
  });

  it("reinicia en snapshot aunque la secuencia sea menor", () => {
    const decision = classifyThreadStreamItem(500, {
      kind: "snapshot",
      snapshotSequence: 42,
      projection: {},
    });
    expect(decision).toMatchObject({ action: "reset", sequence: 42 });
  });

  it("acepta eventos nuevos y descarta duplicados por sequence o synchronized", () => {
    expect(classifyThreadStreamItem(100, delta)).toMatchObject({
      action: "apply",
      sequence: 101,
      delta: true,
    });
    expect(classifyThreadStreamItem(101, delta)).toEqual({ action: "ignore", sequence: 101 });
    expect(classifyThreadStreamItem(101, { ...delta, sequence: 99 })).toEqual({
      action: "ignore",
      sequence: 101,
    });
    expect(
      classifyThreadStreamItem(101, { kind: "event", sequence: 102, event: { type: "x" } }),
    ).toMatchObject({ action: "apply", sequence: 102, delta: false });
    expect(classifyThreadStreamItem(101, { kind: "synchronized" })).toEqual({
      action: "ignore",
      sequence: 101,
    });
  });
});

describe("deltas demo", () => {
  it("genera chunks cíclicos y deltas válidos para el mensaje activo", () => {
    expect(demoChunkAt(0)).toBe(DEMO_DELTA_CHUNKS[0]);
    expect(demoChunkAt(DEMO_DELTA_CHUNKS.length)).toBe(DEMO_DELTA_CHUNKS[0]);
    expect(demoChunkAt(-1)).toBe(DEMO_DELTA_CHUNKS[DEMO_DELTA_CHUNKS.length - 1]);

    const item = buildDemoTextDelta({
      sequence: 101,
      offset: 12,
      chunk: " midiendo",
      at: Date.parse("2026-06-20T00:05:30.000Z"),
    });
    expect(item).toMatchObject({
      kind: "text-delta",
      sequence: 101,
      target: "message",
      offset: 12,
      chunk: " midiendo",
    });
    expect(item.kind === "text-delta" && String(item.id)).toBe(DEMO_IDS.messageAssistant2);
    expect(
      item.kind === "text-delta" && item.target === "message" && String(item.mirrorItemId),
    ).toBe(DEMO_IDS.itemAssistant2);
    expect(isThreadStreamItem(item)).toBe(true);
  });
});

function withWindow<T>(
  value: {
    readonly location: { readonly search: string; hash: string };
    readonly addEventListener: () => void;
    readonly removeEventListener: () => void;
  },
  run: () => T,
): T {
  const host = globalThis as unknown as { window?: unknown };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { value, configurable: true });
  try {
    return run();
  } finally {
    if (previous === undefined) delete host.window;
    else Object.defineProperty(globalThis, "window", previous);
  }
}

const fakeWindow = (search: string, hash: string) => ({
  location: { search, hash },
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
});

describe("PulsoRuntime", () => {
  it("en modo demo carga fixtures, emite deltas simulados y limpia al cambiar de hilo", () => {
    vi.useFakeTimers();
    try {
      withWindow(fakeWindow("?demo=1", "#/ahora"), () => {
        const runtime = new PulsoRuntime({ demoDeltaMs: 50 });
        runtime.start();
        const initial = runtime.getState();
        expect(initial.demo).toBe(true);
        expect(initial.connection).toBe("live");
        expect(initial.threads).toHaveLength(4);
        expect(initial.selectedThreadId).toBe(DEMO_IDS.thread);
        expect(initial.projection).not.toBeNull();

        vi.advanceTimersByTime(600);
        const after = runtime.getState();
        expect(after.deltaCount).toBeGreaterThan(0);
        expect(after.meter.totalTokensWindow).toBeGreaterThan(0);
        expect(after.recentDeltas.length).toBeGreaterThan(0);
        expect(after.recentDeltas.every((point) => point.threadId === DEMO_IDS.thread)).toBe(true);

        runtime.selectThread(DEMO_IDS.claudeThread);
        const other = runtime.getState();
        expect(other.selectedThreadId).toBe(DEMO_IDS.claudeThread);
        expect(other.projection).toBeNull();
        expect(other.deltaCount).toBe(0);
        expect(other.meter.totalTokensWindow).toBe(0);
        runtime.stop();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("sin puente ni demo queda offline honesto y reintentar no crea cliente", () => {
    withWindow(fakeWindow("", "#/ahora"), () => {
      let created = 0;
      const runtime = new PulsoRuntime({
        hasDesktopBridge: () => false,
        createClient: () => {
          created += 1;
          throw new Error("no debería crear cliente");
        },
      });
      runtime.start();
      expect(runtime.getState().connection).toBe("offline");
      expect(runtime.getState().error).toContain("desktopBridge");
      expect(created).toBe(0);
      runtime.retry();
      expect(runtime.getState().connection).toBe("offline");
      expect(created).toBe(0);
      runtime.stop();
    });
  });
});
