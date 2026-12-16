import { useEffect, useState, type ReactNode } from "react";

import { StatusPill, Tabs } from "./components";
import type { StatusPillStatus, TabItem } from "./components";
import { CostsGlyph, DesignGlyph, FlowGlyph, NowGlyph, PauseGlyph, ThreadGlyph } from "./lib/icons";
import { PulsoProvider, usePulso } from "./runtime";
import type { ConnectionStatus } from "./runtime";
import { CostsView } from "./views/CostsView";
import { DesignView } from "./views/DesignView";
import { FlowView } from "./views/FlowView";
import { NowView } from "./views/NowView";

type RouteId = "ahora" | "flujo" | "costos" | "design";

interface ParsedHash {
  route: RouteId;
  threadId: string | null;
}

const routeIds: readonly RouteId[] = ["ahora", "flujo", "costos", "design"];

const keyToRoute: Readonly<Record<string, RouteId | undefined>> = {
  "1": "ahora",
  "2": "flujo",
  "3": "costos",
};

function isRouteId(value: string): value is RouteId {
  return (routeIds as readonly string[]).includes(value);
}

function parseHash(hash: string): ParsedHash {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const [pathname = "", query = ""] = raw.replace(/^\/+/, "").split("?");
  const slug = pathname.replace(/\/+$/, "").toLowerCase();
  const route = isRouteId(slug) ? slug : "ahora";
  const thread = new URLSearchParams(query).get("thread");
  return {
    route,
    threadId: thread && thread.length > 0 ? thread : null,
  };
}

function buildHash(route: RouteId, threadId: string | null): string {
  const query = threadId ? `?thread=${encodeURIComponent(threadId)}` : "";
  return `#/${route}${query}`;
}

const navItems: readonly { id: RouteId; label: string; glyph: ReactNode; shortcut: string }[] = [
  { id: "ahora", label: "Ahora", glyph: <NowGlyph />, shortcut: "1" },
  { id: "flujo", label: "Flujo", glyph: <FlowGlyph />, shortcut: "2" },
  { id: "costos", label: "Costos", glyph: <CostsGlyph />, shortcut: "3" },
];

function connectionPill(
  connection: ConnectionStatus,
  demo: boolean,
  selectedThreadTitle: string | null,
  error: string | null,
): { status: StatusPillStatus; label: string; detail: string } {
  if (demo) {
    return { status: "live", label: "demo", detail: "datos sintéticos" };
  }
  switch (connection) {
    case "live":
      return {
        status: "live",
        label: "En vivo",
        detail: selectedThreadTitle ?? "stream activo",
      };
    case "connecting":
      return { status: "reconnecting", label: "Conectando", detail: "abriendo stream" };
    case "reconnecting":
      return { status: "reconnecting", label: "Reconectando", detail: "reintentando conexión" };
    case "offline":
      return { status: "offline", label: "Sin conexión", detail: error ?? "esperando stream" };
    case "error":
      return {
        status: "offline",
        label: "Sin conexión",
        detail: error ?? "error de conexión",
      };
  }
}

function PulsoApp() {
  const [hash, setHash] = useState(() => window.location.hash);
  const { route, threadId } = parseHash(hash);
  const { connection, demo, demoNotice, error, retry, threads, selectedThreadId, selectThread } =
    usePulso();
  const selectedThread = threads.find((thread) => thread.id === selectedThreadId) ?? null;

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const activeThreadId = threadId ?? selectedThreadId;
  const pill = connectionPill(connection, demo, selectedThread?.title ?? null, error);
  const disconnected = !demo && connection !== "live";
  const canRetry = connection === "offline" || connection === "error";

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      const next = keyToRoute[event.key];
      if (!next) return;
      event.preventDefault();
      window.location.hash = buildHash(next, activeThreadId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeThreadId]);

  const tabs: TabItem[] = navItems.map((item) => ({
    id: item.id,
    label: item.label,
    href: buildHash(item.id, activeThreadId),
    glyph: item.glyph,
    shortcut: item.shortcut,
  }));

  const threadLabel = selectedThread?.title ?? "Elegí un hilo";
  const bannerMessage =
    connection === "connecting"
      ? "Conectando con T3 Code…"
      : connection === "reconnecting"
        ? "Reconectando con T3 Code…"
        : (error ?? "Sin conexión con T3 Code.");

  return (
    <div className="app-shell">
      <aside className="rail">
        <Tabs
          className="rail-tabs"
          label="Vistas de Pulso"
          items={tabs}
          current={route}
          orientation="vertical"
        />
        <a
          className="rail-utility"
          href={buildHash("design", activeThreadId)}
          aria-current={route === "design" ? "page" : undefined}
          aria-label="Galería de diseño (demo)"
        >
          <DesignGlyph />
          <span className="rail-utility-label">Diseño</span>
        </a>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div className="brand-group">
            <a
              className="brand"
              href={buildHash("ahora", activeThreadId)}
              aria-label="Pulso — ir a Ahora"
            >
              pulso
            </a>
            <StatusPill
              status={pill.status}
              label={pill.label}
              detail={pill.detail}
              role="status"
            />
          </div>

          <div className="topbar-thread">
            <div className="thread-picker">
              <span className="thread-picker-icon" aria-hidden="true">
                <ThreadGlyph />
              </span>
              <select
                className="thread-picker-select mono"
                aria-label={`Hilo activo: ${threadLabel}`}
                value={selectedThreadId ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  selectThread(value.length > 0 ? value : null);
                }}
                disabled={threads.length === 0}
              >
                {threads.length === 0 || selectedThreadId === null ? (
                  <option value="">Elegí un hilo</option>
                ) : null}
                {threads.map((thread) => (
                  <option key={thread.id} value={thread.id}>
                    {thread.title} · {thread.projectTitle ?? "sin proyecto"} · {thread.model.label}
                    {thread.archived ? " (archivado)" : ""}
                  </option>
                ))}
              </select>
              <span className="thread-picker-chevron" aria-hidden="true">
                ▾
              </span>
            </div>
          </div>

          <div className="topbar-actions">
            {canRetry ? (
              <button type="button" className="button" onClick={retry}>
                Reintentar
              </button>
            ) : null}
            <span className="window-chip mono" aria-label="Ventana fija de 60 segundos">
              60 s
            </span>
            <button
              type="button"
              className="icon-button"
              disabled
              aria-label={
                connection === "live"
                  ? "Pausar (no disponible todavía)"
                  : "Pausar (sin stream activo)"
              }
            >
              <PauseGlyph />
            </button>
          </div>
        </header>

        <main className="content">
          {demo ? (
            <div className="demo-banner" role="note">
              <span className="demo-flag">demo</span>
              <p>{demoNotice}</p>
            </div>
          ) : null}
          {disconnected ? (
            <div className="demo-banner runtime-banner" role="status">
              <span className="demo-flag">
                {connection === "offline" || connection === "error" ? "sin conexión" : "conectando"}
              </span>
              <p>{bannerMessage}</p>
              {canRetry ? (
                <button type="button" className="button" onClick={retry}>
                  Reintentar
                </button>
              ) : null}
            </div>
          ) : null}

          {route === "ahora" ? <NowView /> : null}
          {route === "flujo" ? <FlowView /> : null}
          {route === "costos" ? <CostsView /> : null}
          {route === "design" ? <DesignView /> : null}
        </main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <PulsoProvider>
      <PulsoApp />
    </PulsoProvider>
  );
}
