import { useMemo, useState, type ReactNode } from "react";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";

import { WaterfallBar } from "../../charts/WaterfallBar";
import { formatDurationMs } from "../../charts/chartMath";
import { EmptyState, MetricStat, Panel } from "../../components";
import {
  FLOW_TOOL_STATUS_LABELS,
  RUN_STATUS_LABELS,
  buildToolWaterfall,
  resolveFlowScope,
  type FlowPanelGate,
  type FlowRunScope,
} from "./model";
import "./flow.css";

export interface ToolWaterfallPanelProps {
  readonly projection: OrchestrationV2ThreadProjection | null;
  readonly gate: FlowPanelGate;
  readonly demo: boolean;
  readonly now: number | undefined;
}

export function ToolWaterfallPanel({ projection, gate, demo, now }: ToolWaterfallPanelProps) {
  const [scope, setScope] = useState<FlowRunScope>("active");

  const scopeInfo = projection === null ? null : resolveFlowScope(projection, scope, now);
  const data = useMemo(() => {
    if (projection === null || scopeInfo === null) return null;
    return buildToolWaterfall(projection, {
      runId: scopeInfo.runId,
      runWindow: scopeInfo.runWindow,
      now,
    });
  }, [projection, scopeInfo, now]);

  const allData = useMemo(() => {
    if (projection === null || data === null || data.totalCount > 0) return null;
    return buildToolWaterfall(projection, { now });
  }, [projection, data, now]);

  const prefix = `${demo ? "Datos demo sintéticos · " : ""}${gate.stale ? "Últimos datos (sin conexión) · " : ""}`;
  const scopeReady = !gate.loading && gate.error === null && gate.placeholder === null;

  const actions =
    projection !== null && scopeReady && scopeInfo !== null ? (
      <div className="segmented" role="group" aria-label="Alcance del waterfall">
        <button
          type="button"
          className="segment"
          aria-pressed={scopeInfo.scope === "active"}
          disabled={scopeInfo.availableRunId === null}
          onClick={() => setScope("active")}
        >
          {scopeInfo.availableRunOrdinal !== null
            ? `Run ${scopeInfo.availableRunOrdinal}`
            : "Run activo"}
        </button>
        <button
          type="button"
          className="segment"
          aria-pressed={scopeInfo.scope === "all"}
          onClick={() => setScope("all")}
        >
          Todos
        </button>
      </div>
    ) : undefined;

  let emptyNode: ReactNode;
  let quality: "measured" | "estimated" | "partial" | undefined;
  let body: ReactNode = null;

  if (projection !== null && data !== null && scopeInfo !== null) {
    if (data.totalCount === 0) {
      const hasOtherTools = allData !== null && allData.totalCount > 0;
      const activeLabel =
        scopeInfo.runOrdinal !== null ? `Run ${scopeInfo.runOrdinal}` : "el run activo";
      emptyNode = (
        <EmptyState
          compact
          title={
            scopeInfo.scope === "active"
              ? `Sin herramientas en ${activeLabel}`
              : "Sin llamadas de herramientas"
          }
          description={
            hasOtherTools
              ? "Ese run no registró llamadas; probá «Todos» para incluir runs anteriores."
              : "La proyección del hilo no trae turn-items de herramientas (command_execution, file_change, dynamic_tool, etc.)."
          }
          action={
            hasOtherTools ? (
              <button type="button" className="button" onClick={() => setScope("all")}>
                Ver todos los runs
              </button>
            ) : undefined
          }
        />
      );
    } else {
      const top = data.slowest[0];
      const topQuality = top?.status === "running" ? "estimated" : "measured";
      quality =
        data.statusCounts.running > 0 || data.rows.some((row) => row.retried)
          ? "partial"
          : "measured";
      const scopeLabel =
        scopeInfo.scope === "active" && scopeInfo.runOrdinal !== null
          ? `Run ${scopeInfo.runOrdinal}${scopeInfo.runStatus !== null ? ` · ${RUN_STATUS_LABELS[scopeInfo.runStatus]}` : ""}`
          : "Todos los runs";
      body = (
        <>
          <p className="flow-subnote">
            <span>{scopeLabel}</span>
            <span>ventana {formatDurationMs(data.window.spanMs)}</span>
            {data.overlapsCount > 0 ? (
              <span>
                {data.overlapsCount} solapamiento{data.overlapsCount === 1 ? "" : "s"}
              </span>
            ) : null}
            {demo ? <span className="demo-flag">demo</span> : null}
          </p>

          <div className="metric-row flow-metrics">
            <MetricStat
              label="llamadas"
              value={data.totalCount}
              quality="measured"
              hint={`${data.statusCounts.ok} ok · ${data.statusCounts.error} err · ${data.statusCounts.retry} reint · ${data.statusCounts.running} en curso`}
            />
            <MetricStat
              label="p50"
              value={data.p50DurationMs !== null ? formatDurationMs(data.p50DurationMs) : "—"}
              quality="measured"
              hint="duración finalizada"
            />
            <MetricStat
              label="p95"
              value={data.p95DurationMs !== null ? formatDurationMs(data.p95DurationMs) : "—"}
              quality="measured"
              hint="duración finalizada"
            />
            <MetricStat
              label="más lenta"
              value={top?.durationMs != null ? formatDurationMs(top.durationMs) : "—"}
              quality={topQuality}
              hint={top !== undefined ? top.name : "sin duraciones"}
            />
          </div>

          {data.slowest.length > 0 ? (
            <section className="flow-slowest" aria-label="Herramientas más lentas">
              <p className="eyebrow">Más lentas</p>
              <ol className="flow-slowest-list">
                {data.slowest.map((row) => (
                  <li key={row.id} className="flow-slowest-item">
                    <span className="flow-slowest-name">{row.name}</span>
                    <span className="figure flow-slowest-duration">
                      {row.durationMs !== null ? formatDurationMs(row.durationMs) : "—"}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <div className="flow-scroll">
            <ol
              className="flow-tool-list"
              aria-label="Llamadas de herramientas ordenadas por inicio"
            >
              {data.rows.map((row) => {
                const durationText =
                  row.durationMs !== null ? formatDurationMs(row.durationMs) : "sin duración";
                return (
                  <li key={row.id} className="flow-tool-item">
                    <WaterfallBar
                      label={row.name}
                      offsetMs={row.offsetMs}
                      durationMs={row.durationMs ?? 0}
                      spanMs={data.window.spanMs}
                      status={row.status}
                      showDuration={row.durationMs !== null}
                      aria-label={`${row.name}, ${FLOW_TOOL_STATUS_LABELS[row.status]}, ${durationText}, a los ${formatDurationMs(row.offsetMs)}`}
                    />
                    <p className="flow-tool-meta">
                      <span>{row.kindLabel}</span>
                      {row.detail !== null ? (
                        <span className="flow-tool-detail">{row.detail}</span>
                      ) : null}
                      {row.exitCode !== null ? (
                        <span className="figure">exit {row.exitCode}</span>
                      ) : null}
                      {row.retried ? (
                        <span className="flow-chip flow-chip-retry">reintentado</span>
                      ) : null}
                      {row.agent !== null ? <span>agente {row.agent}</span> : null}
                    </p>
                  </li>
                );
              })}
            </ol>
          </div>
        </>
      );
    }
  }

  return (
    <Panel
      className="span-7 flow-waterfall"
      title="Waterfall de herramientas"
      subtitle={`${prefix}Invocaciones, duración, solapamientos y reintentos`}
      {...(actions !== undefined ? { actions } : {})}
      {...(quality !== undefined ? { quality } : {})}
      loading={gate.loading}
      error={gate.error}
      {...(gate.onRetry !== undefined ? { onRetry: gate.onRetry } : {})}
      empty={
        gate.placeholder !== null ? (
          <EmptyState
            compact
            title={gate.placeholder.title}
            description={gate.placeholder.description}
          />
        ) : (
          emptyNode
        )
      }
    >
      {body}
    </Panel>
  );
}
