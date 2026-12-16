import { EmptyState, Panel } from "../components";

export function FlowView() {
  return (
    <div className="view">
      <h1 className="sr-only">Flujo</h1>

      <div className="view-grid">
        <Panel
          className="span-7 flow-waterfall"
          title="Waterfall de herramientas"
          subtitle="Invocaciones, solapamientos, duración y reintentos"
          actions={
            <div className="segmented" role="group" aria-label="Ventana del waterfall (sin datos)">
              <button type="button" className="segment" disabled aria-pressed="true">
                Último turno
              </button>
              <button type="button" className="segment" disabled aria-pressed="false">
                60 s
              </button>
            </div>
          }
        >
          <EmptyState
            compact
            title="Sin llamadas de herramientas"
            description="Sin conexión — esperando stream para dibujar el waterfall del turno activo."
          />
        </Panel>

        <Panel
          className="span-5 flow-steps"
          title="Steps: thinking vs output"
          subtitle="Mezcla de thinking, texto y tool calls por step"
          actions={
            <div className="segmented" role="group" aria-label="Métrica de los steps (sin datos)">
              <button type="button" className="segment" disabled aria-pressed="true">
                Tokens
              </button>
              <button type="button" className="segment" disabled aria-pressed="false">
                Duración
              </button>
            </div>
          }
        >
          <EmptyState
            compact
            title="Sin steps todavía"
            description="Sin conexión — los pasos aparecerán cuando empiece un turno con salida."
          />
        </Panel>
      </div>
    </div>
  );
}
