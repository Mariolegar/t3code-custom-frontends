import { usePulso, usePulsoThread, type ConnectionStatus } from "../runtime";
import { ErrorsPanel } from "../panels/flow/ErrorsPanel";
import { StepsPanel } from "../panels/flow/StepsPanel";
import { ToolWaterfallPanel } from "../panels/flow/ToolWaterfallPanel";
import { flowSnapshotNow, type FlowPanelGate } from "../panels/flow/model";

function isOfflineConnection(connection: ConnectionStatus): boolean {
  return connection === "offline" || connection === "error";
}

export function FlowView() {
  const { connection, demo, error, retry, shellLoaded } = usePulso();
  const { projection, selectedThreadId, threads } = usePulsoThread();
  const now = flowSnapshotNow(projection);

  let gate: FlowPanelGate;

  if (projection !== null) {
    const stale = !demo && isOfflineConnection(connection);
    gate = { loading: false, error: null, stale, placeholder: null };
  } else if (!demo && isOfflineConnection(connection)) {
    gate = {
      loading: false,
      error: error ?? "Sin conexión con T3 Code.",
      stale: false,
      onRetry: retry,
      placeholder: null,
    };
  } else if (selectedThreadId === null) {
    if (demo || shellLoaded || connection === "live") {
      gate = {
        loading: false,
        error: null,
        stale: false,
        placeholder:
          threads.length > 0
            ? {
                title: "Elegí un hilo",
                description:
                  "Seleccioná un hilo en la barra superior para ver su flujo de herramientas, pasos y errores.",
              }
            : {
                title: "Sin hilos",
                description: "Todavía no hay hilos para mostrar en Pulso.",
              },
      };
    } else {
      gate = { loading: true, error: null, stale: false, placeholder: null };
    }
  } else if (demo) {
    gate = {
      loading: false,
      error: null,
      stale: false,
      placeholder: {
        title: "Sin datos demo para este hilo",
        description:
          "El modo demo solo incluye la proyección del hilo de ejemplo. Elegí «Instrumentar medidor de salida» o quitá ?demo=1.",
      },
    };
  } else {
    gate = { loading: true, error: null, stale: false, placeholder: null };
  }

  return (
    <div className="view">
      <h1 className="sr-only">Flujo</h1>

      <div className="view-grid">
        <ToolWaterfallPanel projection={projection} gate={gate} demo={demo} now={now} />
        <StepsPanel projection={projection} gate={gate} demo={demo} now={now} />
        <ErrorsPanel projection={projection} gate={gate} demo={demo} />
      </div>
    </div>
  );
}
