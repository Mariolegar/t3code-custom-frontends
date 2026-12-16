import { EmptyState, Panel } from "../components";

export function CostsView() {
  return (
    <div className="view">
      <h1 className="sr-only">Costos</h1>

      <div className="view-grid">
        <Panel
          className="span-7"
          title="Costo y caché"
          subtitle="Costo del hilo, ritmo por minuto, proyección y acierto de caché"
        >
          <EmptyState
            compact
            title="Sin datos de costo"
            description="Sin conexión — el ticker aparecerá cuando el hilo informe usage y haya precios configurados."
          />
        </Panel>

        <Panel
          className="span-5"
          title="Cuotas y proyección"
          subtitle="Consumo por proveedor y ventanas de reinicio"
        >
          <EmptyState
            compact
            title="Sin datos de cuota"
            description="Sin conexión — no se dibuja barra hasta recibir cuotas del proveedor."
          />
        </Panel>
      </div>
    </div>
  );
}
