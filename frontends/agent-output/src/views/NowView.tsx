import { useMemo } from "react";

import { EmptyState, Panel, Skeleton, StatusPill } from "../components";
import { WaitingGlyph } from "../lib/icons";
import { LiveMeterPanel } from "../panels/live/LiveMeterPanel";
import { LiveSummaryRow } from "../panels/live/LiveSummaryRow";
import { deriveTtft, selectTopModel } from "../panels/live/liveModel";
import { selectActiveRun } from "../data/selectors";
import { usePulsoConnection, usePulsoMeter, usePulsoThread } from "../runtime";
import "../panels/live/live.css";

export function NowView() {
  const { connection, demo, error, retry } = usePulsoConnection();
  const { threads, selectedThread, projection } = usePulsoThread();
  const meter = usePulsoMeter();
  const ttft = useMemo(() => deriveTtft(projection), [projection]);
  const activeRun = useMemo(
    () => (projection === null ? null : selectActiveRun(projection)),
    [projection],
  );

  const topModel = selectTopModel(meter);
  const activeModelLabel =
    topModel !== null
      ? (topModel.label ?? topModel.modelKey)
      : (activeRun?.model.label ?? selectedThread?.model.label ?? null);
  const activeModelHint =
    topModel !== null
      ? "serie en vivo"
      : activeRun !== null
        ? "run activo"
        : selectedThread !== null
          ? "modelo del hilo"
          : null;

  const isLoading =
    connection === "connecting" || (connection === "reconnecting" && threads.length === 0);
  const isOffline = connection === "offline" || connection === "error";

  if (isLoading) {
    return (
      <div className="view">
        <h1 className="sr-only">Ahora</h1>
        <Panel
          className="panel-hero"
          title="Agent output"
          subtitle="Lectura en vivo del hilo activo · ventana fija de 60 s"
        >
          <div className="metric-row" aria-hidden="true">
            {[0, 1, 2, 3].map((key) => (
              <Skeleton key={key} height={84} radius={8} />
            ))}
          </div>
          <Skeleton
            className="live-skeleton-chart"
            height="var(--live-chart-height, 280px)"
            radius={8}
            srLabel="Cargando medidor de salida…"
          />
        </Panel>
      </div>
    );
  }

  if (isOffline) {
    return (
      <div className="view">
        <h1 className="sr-only">Ahora</h1>
        <Panel
          className="panel-hero"
          title="Agent output"
          subtitle="Lectura en vivo del hilo activo · sin conexión"
          actions={<StatusPill status="offline" label="Sin conexión" role="status" />}
        >
          <div className="chart-empty">
            <EmptyState
              icon={<WaitingGlyph />}
              title={connection === "error" ? "Error de conexión" : "Sin conexión"}
              description={
                error ??
                "No se pudo conectar con T3 Code. Abrí Pulso desde el escritorio o reintentá la conexión."
              }
              action={
                <button type="button" className="button" onClick={retry}>
                  Reintentar
                </button>
              }
            />
          </div>
        </Panel>
      </div>
    );
  }

  if (selectedThread === null) {
    return (
      <div className="view">
        <h1 className="sr-only">Ahora</h1>
        <Panel
          className="panel-hero"
          title="Agent output"
          subtitle="Sin hilo seleccionado · ventana fija de 60 s"
          actions={<StatusPill status="muted" label="Sin hilo" />}
        >
          <div className="chart-empty">
            <EmptyState
              icon={<WaitingGlyph />}
              title="Elegí un hilo"
              description="No hay ningún hilo seleccionado. Elegí uno en el selector superior para ver la curva de tokens por segundo."
            />
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div className="view">
      <h1 className="sr-only">Ahora</h1>
      <LiveMeterPanel meter={meter} demo={demo} ttft={ttft} />
      <LiveSummaryRow
        meter={meter}
        ttft={ttft}
        activeModelLabel={activeModelLabel}
        activeModelHint={activeModelHint}
      />
    </div>
  );
}
