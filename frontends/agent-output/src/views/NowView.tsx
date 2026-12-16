import { EmptyState, MetricStat, Panel } from "../components";
import { WaitingGlyph } from "../lib/icons";

function ChartGrid() {
  const marks = [0, 20, 40, 60, 80, 100];
  return (
    <svg
      className="chart-empty-grid"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {marks.map((mark) => (
        <line
          key={`h-${mark}`}
          className={mark === 100 ? "chart-grid-base" : "chart-grid-line"}
          x1="0"
          x2="100"
          y1={mark}
          y2={mark}
        />
      ))}
      {marks.map((mark) => (
        <line key={`v-${mark}`} className="chart-grid-soft" x1={mark} x2={mark} y1="0" y2="100" />
      ))}
    </svg>
  );
}

export function NowView() {
  return (
    <div className="view">
      <h1 className="sr-only">Ahora</h1>

      <Panel
        className="panel-hero"
        title="Agent output"
        subtitle="Lectura en vivo del hilo activo · ventana fija de 60 s"
        actions={
          <span
            className="hero-total figure"
            aria-label="Total de tokens desconocido: sin conexión"
          >
            —<span className="hero-total-unit">tok in 60s</span>
          </span>
        }
      >
        <p className="sr-only" aria-live="polite">
          Sin conexión — esperando stream de salida del agente.
        </p>

        <div className="metric-row">
          <MetricStat
            label="tok/s ahora"
            value="—"
            unit="tok/s"
            quality="measured"
            hint="sin conexión"
          />
          <MetricStat
            label="pico 60 s"
            value="—"
            unit="tok/s"
            quality="measured"
            hint="sin conexión"
          />
          <MetricStat
            label="TTFT p50 / p95"
            value="—"
            unit="ms"
            quality="measured"
            hint="sin conexión"
          />
          <MetricStat
            label="costo/min"
            value="—"
            unit="USD/min"
            quality="measured"
            hint="sin conexión"
          />
        </div>

        <div
          className="chart-empty"
          role="group"
          aria-label="Gráfica de tokens por segundo: sin datos, esperando stream"
        >
          <ChartGrid />
          <span className="chart-axis chart-axis-start eyebrow">-60s</span>
          <span className="chart-axis chart-axis-end eyebrow">ahora</span>
          <EmptyState
            compact
            icon={<WaitingGlyph />}
            title="Esperando salida…"
            description="Sin conexión — elegí un hilo para ver la curva de tokens por segundo."
            action={
              <button
                type="button"
                className="button"
                disabled
                aria-label="Elegí un hilo (no disponible sin conexión)"
              >
                Elegí un hilo
              </button>
            }
          />
        </div>
      </Panel>

      <div className="view-grid">
        <Panel
          className="span-7"
          title="Contexto y compactación"
          subtitle="Ventana de contexto, segmentos y margen de compactación"
        >
          <EmptyState
            compact
            title="Esperando uso de contexto"
            description="Sin conexión — el gauge se dibujará cuando llegue el snapshot contextUsage del hilo."
          />
        </Panel>

        <Panel
          className="span-5"
          title="Errores y reintentos"
          subtitle="Cronología de fallos y reintentos por agente"
          actions={
            <span className="counter-chip figure" aria-label="Sin datos todavía">
              —
            </span>
          }
        >
          <EmptyState
            compact
            title="Sin actividad registrada"
            description="Sin conexión — esperando stream para listar errores y reintentos."
          />
        </Panel>
      </div>
    </div>
  );
}
