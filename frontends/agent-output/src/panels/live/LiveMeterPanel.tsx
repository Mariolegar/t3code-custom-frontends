import { useState, useSyncExternalStore } from "react";
import type { MeterSnapshot } from "@t3tools/agent-metrics";

import { TimeSeriesChart } from "../../charts/TimeSeriesChart";
import type { ChartSeries } from "../../charts/TimeSeriesChart";
import { familyGlyph, formatCompact } from "../../charts/chartMath";
import type { ChartGlyphKind } from "../../charts/chartMath";
import { MetricStat, Panel, StatusPill } from "../../components";
import {
  activeModelCount,
  activeModelNames,
  formatRelativeAge,
  formatTtftValue,
  meterQuality,
  meterState,
  selectLiveSeries,
  selectTopModel,
} from "./liveModel";
import type { LiveMeterState, TtftSummary } from "./liveModel";
import "./live.css";

export interface LiveMeterPanelProps {
  readonly meter: MeterSnapshot;
  readonly demo: boolean;
  readonly ttft: TtftSummary;
}

const NARROW_QUERY = "(max-width: 720px)";

function subscribeNarrow(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const media = window.matchMedia(NARROW_QUERY);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

function getNarrowSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(NARROW_QUERY).matches;
}

function useNarrowViewport(): boolean {
  return useSyncExternalStore(subscribeNarrow, getNarrowSnapshot, () => false);
}

function SeriesGlyph({ family, color }: { family: string; color: string }) {
  const glyph: ChartGlyphKind = familyGlyph(family);
  return (
    <svg
      className="live-legend-glyph"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"
    >
      {glyph === "circle" ? <circle cx="6" cy="6" r="4" fill={color} /> : null}
      {glyph === "square" ? (
        <rect x="2.5" y="2.5" width="7" height="7" rx="1" fill={color} />
      ) : null}
      {glyph === "triangle" ? <path d="M6 1.8 10.4 9.8H1.6Z" fill={color} /> : null}
      {glyph === "diamond" ? <path d="M6 1.4 10.6 6 6 10.6 1.4 6Z" fill={color} /> : null}
    </svg>
  );
}

function stateLabel(state: LiveMeterState): string {
  if (state === "waiting") return "En espera";
  if (state === "streaming") return "Streaming";
  return "Sin salida ahora";
}

function stateAnnouncement(state: LiveMeterState): string {
  if (state === "waiting") return "En espera de salida del agente.";
  if (state === "streaming") return "Transmitiendo salida del agente.";
  return "Sin salida en los últimos segundos; la curva muestra la ventana de 60 s.";
}

export function LiveMeterPanel({ meter, demo, ttft }: LiveMeterPanelProps) {
  const [hiddenIds, setHiddenIds] = useState<ReadonlyArray<string>>([]);
  const narrow = useNarrowViewport();
  const state = meterState(meter);
  const waiting = state === "waiting";
  const estimated = !waiting && meterQuality(meter) === "estimated";
  const quality = meterQuality(meter);
  const series = waiting ? [] : selectLiveSeries(meter);
  const visibleSeries = series.filter((item) => !hiddenIds.includes(item.id));
  const activeCount = activeModelCount(meter);
  const activeNames = activeModelNames(meter);
  const topModel = selectTopModel(meter);
  const peakHint =
    meter.totalPeakAt === null || waiting
      ? "sin picos"
      : formatRelativeAge(meter.at - meter.totalPeakAt);
  const metricQuality = waiting ? "measured" : quality;
  const ttftQuality =
    ttft.p50Ms !== null && ttft.quality === "estimated" ? "estimated" : "measured";
  const ttftValue = formatTtftValue(ttft);
  const totalValue = waiting
    ? "—"
    : `${estimated ? "~" : ""}${formatCompact(meter.totalTokensWindow)}`;
  const totalAria = waiting
    ? "Sin actividad en la ventana de 60 segundos"
    : `${estimated ? "aproximadamente " : ""}${Math.round(meter.totalTokensWindow)} tokens en 60 segundos`;
  const chartSeries: ChartSeries[] = visibleSeries.map((item) => ({
    id: item.id,
    label: item.label,
    family: item.family,
    color: item.color,
    points: item.points,
    estimated: item.estimated,
  }));
  const peakPointRate = waiting ? 0 : meter.totalPeakTokPerSec;
  const chartLabel = waiting
    ? "Gráfica de tokens por segundo: sin actividad, esperando salida del agente"
    : chartSeries.length === 0
      ? "Gráfica de tokens por segundo: sin series visibles"
      : `Gráfica de tokens por segundo: ${chartSeries
          .map((item) => {
            const itemSeries = visibleSeries.find((candidate) => candidate.id === item.id);
            return `${item.label} ${formatCompact(itemSeries?.currentTokPerSec ?? 0)} tok/s`;
          })
          .join(", ")}${peakPointRate > 0 ? `, pico ${formatCompact(peakPointRate)} tok/s` : ""}`;
  const emptyLabel = waiting
    ? "Esperando salida…"
    : series.length > 0 && visibleSeries.length === 0
      ? "Series ocultas — reactivá una en la leyenda"
      : "Sin actividad en esta ventana";

  const toggleSeries = (id: string) => {
    setHiddenIds((current) =>
      current.includes(id) ? current.filter((candidate) => candidate !== id) : [...current, id],
    );
  };

  return (
    <Panel
      className="panel-hero live-hero"
      title="Agent output"
      subtitle="Lectura en vivo del hilo activo · ventana fija de 60 s"
      {...(waiting ? {} : { quality: estimated ? "estimated" : "measured" })}
      actions={
        <div className="live-hero-actions">
          {demo ? <span className="demo-flag">demo</span> : null}
          <StatusPill
            status={state === "streaming" ? "live" : "muted"}
            label={stateLabel(state)}
            role="status"
          />
          <span className="hero-total figure" aria-label={totalAria} role="group">
            {totalValue}
            <span className="hero-total-unit">tok in 60s</span>
          </span>
        </div>
      }
    >
      <p className="sr-only" aria-live="polite">
        {stateAnnouncement(state)}
      </p>

      <div className="metric-row" role="group" aria-label="Métricas clave del medidor">
        <MetricStat
          label="tok/s ahora"
          value={waiting ? "—" : formatCompact(meter.totalCurrentTokPerSec)}
          unit="tok/s"
          quality={metricQuality}
          hint={waiting ? "sin actividad" : "suma de modelos"}
          aria-label={`tok/s ahora: ${waiting ? "sin actividad" : `${formatCompact(meter.totalCurrentTokPerSec)} tok/s`}`}
        />
        <MetricStat
          label="pico 60 s"
          value={waiting ? "—" : formatCompact(meter.totalPeakTokPerSec)}
          unit="tok/s"
          quality={metricQuality}
          hint={peakHint}
          aria-label={`pico 60 s: ${waiting ? "sin picos" : `${formatCompact(meter.totalPeakTokPerSec)} tok/s, ${peakHint}`}`}
        />
        <MetricStat
          label="TTFT p50 / p95"
          value={ttftValue}
          unit="ms"
          quality={ttftQuality}
          hint={
            ttft.p50Ms === null
              ? "sin datos"
              : ttft.quality === "estimated"
                ? "inferido de timestamps"
                : "desde el envío del turno"
          }
          aria-label={`TTFT p50 y p95: ${ttftValue === "—" ? "sin datos" : `${ttftValue} milisegundos, ${ttft.quality === "estimated" ? "estimado" : "medido"}`}`}
        />
        <MetricStat
          label="modelos activos"
          value={waiting ? "—" : activeCount}
          unit="modelos"
          quality="measured"
          hint={waiting ? "sin actividad" : activeNames.join(", ") || "en la ventana"}
          aria-label={`modelos activos: ${waiting ? "sin actividad" : `${activeCount} (${activeNames.join(", ")})`}`}
        />
      </div>

      {estimated ? (
        <p className="live-estimate-note">
          Los deltas de texto se estiman localmente con heurística de caracteres; todavía no hay
          contadores medidos del proveedor en esta ventana.
        </p>
      ) : null}

      <div className="live-chart-block">
        <div className="live-chart-toolbar">
          <span className="eyebrow">Serie por modelo · tok/s</span>
          {topModel !== null && !waiting ? (
            <span className="live-chart-top mono">
              top: {topModel.label ?? topModel.modelKey} ·{" "}
              {formatCompact(topModel.currentTokPerSec)} tok/s
            </span>
          ) : null}
        </div>

        {series.length > 0 ? (
          <ul className="live-legend" aria-label="Leyenda de modelos">
            {series.map((item) => {
              const hidden = hiddenIds.includes(item.id);
              return (
                <li key={item.id} className="live-legend-entry">
                  <button
                    type="button"
                    className={`live-legend-item${hidden ? " live-legend-item-hidden" : ""}`}
                    aria-pressed={!hidden}
                    aria-label={`${item.label}: ${formatCompact(item.currentTokPerSec)} tok/s actual, ${formatCompact(item.tokensInWindow)} tokens en 60 s, ${hidden ? "oculta. Mostrar serie" : "visible. Ocultar serie"}`}
                    onClick={() => toggleSeries(item.id)}
                  >
                    <SeriesGlyph family={item.family} color={item.color} />
                    <span className="live-legend-label">{item.label}</span>
                    <span className="live-legend-rate mono">
                      {formatCompact(item.currentTokPerSec)} tok/s
                    </span>
                    <span className="live-legend-total mono">
                      {formatCompact(item.tokensInWindow)} tok
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        <div className={`live-chart-frame${waiting ? " live-chart-frame-waiting" : ""}`}>
          <TimeSeriesChart
            className="live-chart"
            series={chartSeries}
            windowMs={60_000}
            nowMs={meter.at}
            height={narrow ? 200 : 280}
            yLabel="tok/s"
            showGrid
            showEndBadge
            emptyLabel={emptyLabel}
            aria-label={chartLabel}
          />
          {waiting ? (
            <div className="live-chart-waiting-meta">
              <span className="live-waiting-chip eyebrow">En espera</span>
            </div>
          ) : null}
        </div>
      </div>

      {activeCount > 0 ? (
        <p className="sr-only">Modelos con actividad: {activeNames.join(", ")}.</p>
      ) : null}
    </Panel>
  );
}
