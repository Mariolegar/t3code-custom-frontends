import { useMemo, type ReactNode } from "react";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";

import { formatDurationMs } from "../../charts/chartMath";
import { EmptyState, MetricStat, Panel, StatusPill } from "../../components";
import { cx } from "../../lib/cx";
import { formatClock, formatDateTime, shortId } from "./format";
import {
  RUN_STATUS_LABELS,
  buildErrorsPanel,
  type FlowErrorRow,
  type FlowPanelGate,
} from "./model";
import "./flow.css";

export interface ErrorsPanelProps {
  readonly projection: OrchestrationV2ThreadProjection | null;
  readonly gate: FlowPanelGate;
  readonly demo: boolean;
}

function retryableText(retryable: boolean | null): string {
  if (retryable === true) return "reintentable";
  if (retryable === false) return "no reintentable";
  return "reintentabilidad sin dato";
}

function retryableChipClass(retryable: boolean | null): string | null {
  if (retryable === true) return "flow-chip flow-chip-ok";
  if (retryable === false) return "flow-chip flow-chip-error";
  return "flow-chip";
}

function errorMessage(row: FlowErrorRow): string {
  if (row.kind === "limit" && row.resetAt !== null) {
    return `Límite de uso alcanzado; se recupera el ${formatDateTime(row.resetAt)}.`;
  }
  return row.message;
}

export function ErrorsPanel({ projection, gate, demo }: ErrorsPanelProps) {
  const result = useMemo(
    () => (projection === null ? null : buildErrorsPanel(projection)),
    [projection],
  );

  const prefix = `${demo ? "Datos demo sintéticos · " : ""}${gate.stale ? "Últimos datos (sin conexión) · " : ""}`;
  let emptyNode: ReactNode;
  let body: ReactNode = null;
  const ready =
    result !== null && !gate.loading && gate.error === null && gate.placeholder === null;

  if (result !== null) {
    if (result.rows.length === 0) {
      emptyNode = (
        <EmptyState
          compact
          title="Sin errores"
          description="No se registraron errores ni reintentos en la proyección del hilo."
        />
      );
    } else {
      body = (
        <>
          {result.limitRecovery !== null ? (
            <div className="flow-limit" role="status">
              <div className="flow-limit-head">
                <StatusPill
                  status="warn"
                  label="Límite de uso"
                  detail={
                    result.limitRecovery.runOrdinal !== null
                      ? `Run ${result.limitRecovery.runOrdinal}`
                      : "Run sin ordinal"
                  }
                />
                <span className="flow-chip">
                  {result.limitRecovery.autoResume
                    ? "reanudación automática"
                    : "sin reanudación automática"}
                </span>
                {result.limitRecovery.snooze ? <span className="flow-chip">silenciado</span> : null}
              </div>
              <p className="flow-limit-text">
                {result.limitRecovery.resetAt !== null
                  ? `Cuota agotada; se recupera el ${formatDateTime(result.limitRecovery.resetAt)}.`
                  : "Cuota agotada sin hora de reinicio informada."}
              </p>
            </div>
          ) : null}

          <div className="metric-row flow-metrics">
            <MetricStat
              label="errores"
              value={result.totalErrors}
              quality="measured"
              hint={`${result.retryableCount} reintentables · ${result.nonRetryableCount} no · ${result.unknownRetryableCount} sin dato`}
            />
            <MetricStat
              label="reintentos"
              value={result.totalRetries}
              quality="measured"
              hint={
                result.lastRetryAt !== null
                  ? `último ${formatClock(result.lastRetryAt)}`
                  : "sin reintentos"
              }
            />
            <MetricStat
              label="intento máx"
              value={result.maxAttempt !== null ? String(result.maxAttempt) : "—"}
              quality="measured"
              hint={result.maxAttempt !== null ? "mayor attempt informado" : "sin datos de attempt"}
            />
            <MetricStat
              label="último error"
              value={result.lastErrorAt !== null ? formatClock(result.lastErrorAt) : "—"}
              quality="measured"
              hint={result.lastErrorAt !== null ? "hora del último fallo" : "sin errores"}
            />
          </div>

          <ol className="flow-error-list" aria-label="Errores y reintentos, más recientes primero">
            {result.rows.map((row) => (
              <li
                key={row.id}
                className={cx("flow-error", row.kind === "limit" && "flow-error-limit")}
              >
                <header className="flow-error-head">
                  <StatusPill
                    status={row.kind === "limit" ? "warn" : "error"}
                    label={row.failureLabel}
                  />
                  <span className="flow-error-meta mono">
                    {row.runOrdinal !== null ? `Run ${row.runOrdinal}` : (row.runId ?? "sin run")}
                    {row.runStatus !== null ? ` · estado ${RUN_STATUS_LABELS[row.runStatus]}` : ""}
                    {row.providerTurnId !== null ? ` · turno ${shortId(row.providerTurnId)}` : ""}
                  </span>
                  {row.at !== null ? (
                    <span className="flow-error-time figure">{formatClock(row.at)}</span>
                  ) : null}
                </header>

                <p className="flow-error-message">{errorMessage(row)}</p>

                <ul className="flow-error-tags" aria-label="Detalle del error">
                  {row.failureClass !== null ? (
                    <li className="flow-chip mono">{row.failureClass}</li>
                  ) : null}
                  {row.code !== null ? <li className="flow-chip mono">código {row.code}</li> : null}
                  <li className={retryableChipClass(row.retryable) ?? "flow-chip"}>
                    {retryableText(row.retryable)}
                  </li>
                  {row.retry !== null ? (
                    <li className="flow-chip flow-chip-retry">
                      intento {row.retry.attempt}
                      {row.retry.maxAttempts !== null ? `/${row.retry.maxAttempts}` : ""}
                    </li>
                  ) : null}
                  {row.retry?.retryDelayMs != null ? (
                    <li className="flow-chip">demora {formatDurationMs(row.retry.retryDelayMs)}</li>
                  ) : null}
                  {row.nextRetryAt !== null ? (
                    <li className="flow-chip">próximo {formatClock(row.nextRetryAt)}</li>
                  ) : null}
                  {row.resetAt !== null && row.kind !== "limit" ? (
                    <li className="flow-chip">reset {formatDateTime(row.resetAt)}</li>
                  ) : null}
                  {row.verificationUrl !== null ? (
                    <li>
                      <a
                        className="flow-link"
                        href={row.verificationUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        Verificación
                      </a>
                    </li>
                  ) : null}
                </ul>
              </li>
            ))}
          </ol>
        </>
      );
    }
  }

  const actions =
    ready && result !== null ? (
      <span
        className="counter-chip figure"
        aria-label={`${result.totalErrors} errores y ${result.totalRetries} reintentos`}
      >
        {result.totalErrors} err · {result.totalRetries} reint
      </span>
    ) : undefined;

  return (
    <Panel
      className="span-6 flow-errors"
      title="Errores y reintentos"
      subtitle={`${prefix}Clase de fallo, mensaje, reintento y estado del run`}
      {...(actions !== undefined ? { actions } : {})}
      {...(ready && result !== null && result.rows.length > 0
        ? { quality: "measured" as const }
        : {})}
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
