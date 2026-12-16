import { useEffect, useState, type ReactNode } from "react";

import { StatusPill, Tabs } from "./components";
import type { TabItem } from "./components";
import { CostsGlyph, DesignGlyph, FlowGlyph, NowGlyph, PauseGlyph, ThreadGlyph } from "./lib/icons";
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

export function App() {
  const [hash, setHash] = useState(() => window.location.hash);
  const { route, threadId } = parseHash(hash);

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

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
      const current = parseHash(window.location.hash);
      window.location.hash = buildHash(next, current.threadId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const tabs: TabItem[] = navItems.map((item) => ({
    id: item.id,
    label: item.label,
    href: buildHash(item.id, threadId),
    glyph: item.glyph,
    shortcut: item.shortcut,
  }));

  const threadLabel = threadId ? `hilo: ${threadId}` : "Elegí un hilo";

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
          href={buildHash("design", threadId)}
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
              href={buildHash("ahora", threadId)}
              aria-label="Pulso — ir a Ahora"
            >
              pulso
            </a>
            <StatusPill
              status="offline"
              label="sin conexión"
              detail="esperando stream"
              role="status"
            />
          </div>

          <div className="topbar-thread">
            <button
              type="button"
              className="thread-picker"
              disabled
              aria-haspopup="listbox"
              aria-expanded={false}
              aria-label={`${threadLabel} — selector no disponible sin conexión`}
            >
              <span className="thread-picker-icon" aria-hidden="true">
                <ThreadGlyph />
              </span>
              <span className="thread-picker-text mono">{threadLabel}</span>
              <span className="thread-picker-chevron" aria-hidden="true">
                ▾
              </span>
            </button>
          </div>

          <div className="topbar-actions">
            <span className="window-chip mono" aria-label="Ventana fija de 60 segundos">
              60 s
            </span>
            <button
              type="button"
              className="icon-button"
              disabled
              aria-label="Pausar (sin stream activo)"
            >
              <PauseGlyph />
            </button>
          </div>
        </header>

        <main className="content">
          {route === "ahora" ? <NowView /> : null}
          {route === "flujo" ? <FlowView /> : null}
          {route === "costos" ? <CostsView /> : null}
          {route === "design" ? <DesignView /> : null}
        </main>
      </div>
    </div>
  );
}
