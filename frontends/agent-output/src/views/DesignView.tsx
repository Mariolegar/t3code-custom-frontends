import { useState } from "react";

import { EmptyState, KeyValue, MetricStat, Panel, Skeleton, StatusPill, Tabs } from "../components";
import type { StatusPillStatus, TabItem } from "../components";
import { WaitingGlyph } from "../lib/icons";

const statuses: readonly StatusPillStatus[] = [
  "live",
  "reconnecting",
  "offline",
  "paused",
  "ok",
  "warn",
  "error",
  "muted",
];

const galleryTabs: readonly TabItem[] = [
  { id: "resumen", label: "Resumen", shortcut: "1" },
  { id: "detalle", label: "Detalle", shortcut: "2" },
  { id: "contexto", label: "Contexto", shortcut: "3" },
];

const swatches: readonly { token: string; value: string }[] = [
  { token: "--bg", value: "#0B0D10" },
  { token: "--surface", value: "#12161B" },
  { token: "--surface-2", value: "#181D24" },
  { token: "--line", value: "#252C35" },
  { token: "--text", value: "#E8EDF2" },
  { token: "--text-2", value: "#A7B2BE" },
  { token: "--text-3", value: "#74808D" },
  { token: "--accent", value: "#4DD6E8" },
  { token: "--openai", value: "#F2F5F7" },
  { token: "--violet", value: "#A78BFA" },
  { token: "--amber", value: "#F5A524" },
  { token: "--green", value: "#3DDC97" },
  { token: "--red", value: "#FF5D6C" },
];

export function DesignView() {
  const [tab, setTab] = useState("resumen");

  return (
    <div className="view design-view">
      <header className="design-header">
        <div>
          <p className="eyebrow">Sistema de diseño</p>
          <h1 className="design-title">Componentes de Pulso</h1>
        </div>
        <span className="demo-flag">demo</span>
      </header>

      <div className="demo-banner" role="note">
        <span className="demo-flag">demo</span>
        <p>
          Datos de ejemplo para revisar estilos y estados. No son mediciones reales ni provienen de
          un hilo conectado.
        </p>
      </div>

      <Panel title="StatusPill" subtitle="Icono + texto, nunca solo color · valores demo">
        <div className="gallery-row">
          {statuses.map((status) => (
            <StatusPill key={status} status={status} />
          ))}
          <StatusPill status="live" label="En vivo" detail="hilo demo" />
          <StatusPill status="offline" label="Sin conexión" detail="esperando stream" />
        </div>
      </Panel>

      <Panel
        title="MetricStat"
        subtitle="Cifras tabulares, medido sólido vs estimado con ~ · valores demo"
      >
        <div className="metric-row">
          <MetricStat
            label="tok/s ahora"
            value={267}
            unit="tok/s"
            quality="measured"
            hint="suma de series visibles"
            spark={[3, 8, 4, 12, 18, 9, 20, 14]}
          />
          <MetricStat
            label="pico 60 s"
            value={312}
            unit="tok/s"
            delta="hace 8 s"
            quality="measured"
          />
          <MetricStat label="TTFT p50 / p95" value="420 / 890" unit="ms" quality="measured" />
          <MetricStat
            label="costo/min"
            value="1.42"
            unit="USD/min"
            quality="estimated"
            hint="precio de lista demo"
          />
        </div>
        <div className="gallery-row">
          <MetricStat
            size="lg"
            label="Total 60 s"
            value="2.4K"
            unit="tok"
            quality="measured"
            hint="demo"
          />
          <MetricStat
            size="lg"
            label="Proyección hora"
            value="84.00"
            unit="USD/h"
            quality="estimated"
            hint="demo"
          />
        </div>
      </Panel>

      <div className="view-grid">
        <Panel
          className="span-7"
          title="Panel con contenido"
          subtitle="Marco común, cabecera, calidad y acciones"
          quality="measured"
          actions={<span className="demo-flag">demo</span>}
        >
          <div className="key-value-list">
            <KeyValue label="tok/s ahora" value="267" unit="tok/s" quality="measured" />
            <KeyValue
              label="costo/min"
              value="1.42"
              unit="USD/min"
              quality="estimated"
              hint="valor estimado con precio de ejemplo"
            />
            <KeyValue
              label="TTFT p95"
              value="—"
              quality="unknown"
              hint="no informado por el proveedor"
            />
          </div>
        </Panel>

        <Panel className="span-5" title="Panel cargando" loading>
          <span />
        </Panel>

        <Panel
          className="span-5"
          title="Panel con error"
          subtitle="Conserva el marco y ofrece reintentar"
          error="No se pudo leer el puente de escritorio (demo)."
          onRetry={() => undefined}
        >
          <span />
        </Panel>

        <Panel
          className="span-7"
          title="Panel vacío"
          subtitle="Estado honesto sin cifras inventadas"
          empty={
            <EmptyState
              compact
              icon={<WaitingGlyph />}
              title="Sin actividad en esta ventana"
              description="Cuando llegue el stream, este panel mostrará sus datos (demo)."
            />
          }
        >
          <span />
        </Panel>
      </div>

      <div className="view-grid">
        <Panel className="span-6" title="EmptyState" subtitle="Estado vacío reutilizable">
          <EmptyState
            icon={<WaitingGlyph />}
            title="Esperando salida…"
            description="Sin conexión — elegí un hilo para ver la curva (demo)."
            action={
              <button type="button" className="button">
                Elegí un hilo
              </button>
            }
          />
        </Panel>

        <Panel className="span-6" title="Skeleton" subtitle="Bloques estáticos sin spinner">
          <div className="gallery-stack">
            <Skeleton lines={4} srLabel="Cargando ejemplo…" />
            <div className="gallery-row">
              <Skeleton width={96} height={28} />
              <Skeleton width={140} height={28} />
              <Skeleton width={64} height={28} radius={999} />
            </div>
          </div>
        </Panel>

        <Panel className="span-6" title="Tabs" subtitle="Navegación accesible con aria-current">
          <div className="gallery-stack">
            <Tabs
              label="Tabs de ejemplo (demo)"
              items={galleryTabs}
              current={tab}
              orientation="horizontal"
              onSelect={setTab}
            />
            <p className="demo-note">
              Pestaña activa: <span className="mono">{tab}</span> (demo)
            </p>
          </div>
        </Panel>

        <Panel className="span-6" title="KeyValue" subtitle="Etiqueta y cifra con calidad de dato">
          <div className="key-value-list">
            <KeyValue label="cache hit" value="72" unit="%" quality="measured" />
            <KeyValue label="cache write" value="0.18" unit="USD" quality="estimated" />
            <KeyValue label="descripción" value="valor de texto" quality="unknown" />
          </div>
        </Panel>
      </div>

      <Panel title="Tokens" subtitle="Paleta de la spec · referencia visual (demo)">
        <ul className="swatch-grid">
          {swatches.map((swatch) => (
            <li className="swatch" key={swatch.token}>
              <span
                className="swatch-chip"
                style={{ background: `var(${swatch.token})` }}
                aria-hidden="true"
              />
              <span className="swatch-name mono">{swatch.token}</span>
              <span className="swatch-value mono">{swatch.value}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
