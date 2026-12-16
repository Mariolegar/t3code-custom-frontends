import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";

import { Sparkline } from "../../charts/Sparkline";
import { EmptyState, KeyValue, MetricStat, Panel, Skeleton } from "../../components";
import type { ThreadSummary } from "../../data/types.ts";
import { WaitingGlyph } from "../../lib/icons";
import type { ConnectionStatus, UseUsageSummaryStatus } from "../../runtime";
import {
  formatFullTokens,
  formatInteger,
  formatPercent,
  formatTokens,
  formatUsd,
  formatUsageCost,
} from "./format";
import {
  costQualityLabel,
  periodLabel,
  type HistoricalUsageView,
  type PeriodId,
  type ThreadCostsView,
  type UsageRowTotals,
} from "./model";
import { PeriodSelector } from "./PeriodSelector";
import { costQualityTone, FamilyMark, QualityTag, SectionHeading } from "./shared";
import "./costs.css";

export interface CostPanelProps {
  readonly model: ThreadCostsView | null;
  readonly selectedThread: ThreadSummary | null;
  readonly projection: OrchestrationV2ThreadProjection | null;
  readonly connection: ConnectionStatus;
  readonly demo: boolean;
  readonly period: PeriodId;
  readonly onPeriodChange: (period: PeriodId) => void;
  readonly usageStatus: UseUsageSummaryStatus;
  readonly usageError: string | null;
  readonly onRefresh: () => void;
  readonly historical: HistoricalUsageView | null;
}

const TURN_STATUS_LABELS: Record<string, string> = {
  complete: "Completo",
  partial: "Parcial",
  unavailable: "No disponible",
};

function rowCost(row: UsageRowTotals): string {
  return formatUsageCost(row.costUsd, row.costQuality);
}

function costNote(historical: HistoricalUsageView): string {
  switch (historical.totals.costQuality) {
    case "reported":
      return "Costo reportado por el proveedor.";
    case "priced":
      return `Costo estimado con precios de modelo (${historical.pricingSource}).`;
    case "unpriced":
      return "Sin precio configurado: no se muestra un costo en cero.";
    case "mixed":
      return `Mixto: parte reportada y parte estimada con precios de modelo (${historical.pricingSource}).`;
  }
}

export function CostPanel({
  model,
  selectedThread,
  projection,
  connection,
  demo,
  period,
  onPeriodChange,
  usageStatus,
  usageError,
  onRefresh,
  historical,
}: CostPanelProps) {
  const actions = (
    <div className="costs-panel-actions">
      {demo ? <span className="demo-flag">demo</span> : null}
      <PeriodSelector value={period} onChange={onPeriodChange} label="Periodo histórico de costo" />
    </div>
  );

  const reportedCost = model?.reportedCost ?? null;
  const lastTurn = model?.lastTurn ?? null;
  const sessionLoading =
    selectedThread !== null &&
    projection === null &&
    (connection === "connecting" || connection === "reconnecting" || connection === "live");

  const total = historical?.totals ?? null;
  const hasHistorical = historical !== null && historical.bucketCount > 0 && total !== null;
  const dailyValues =
    historical === null
      ? []
      : historical.byDay.map((day) =>
          historical.totals.costQuality === "unpriced" ? day.tokens.totalTokens : day.costUsd,
        );

  return (
    <Panel
      className="span-5 costs-cost-panel"
      title="Costo"
      subtitle="Costo reportado del hilo y gasto histórico por proveedor y modelo"
      actions={actions}
    >
      <div className="costs-section">
        <SectionHeading title="Hilo actual" />
        {selectedThread === null ? (
          <EmptyState
            compact
            title="Elegí un hilo"
            description="El costo del hilo y del último turno aparecen al seleccionar uno."
          />
        ) : projection === null ? (
          sessionLoading ? (
            <Skeleton lines={3} srLabel="Cargando proyección del hilo…" />
          ) : (
            <p className="costs-inline-empty">
              Sin conexión — el costo del hilo no está disponible.
            </p>
          )
        ) : (
          <>
            <div className="costs-stat-grid">
              <MetricStat
                size="lg"
                label="Costo del hilo"
                value={reportedCost ? formatUsd(reportedCost.amount, reportedCost.currency) : "—"}
                quality="measured"
                hint={
                  reportedCost
                    ? "reportado por el proveedor (contextUsage.cost)"
                    : "no informado por el proveedor"
                }
                aria-label={
                  reportedCost
                    ? `Costo reportado del hilo: ${formatUsd(
                        reportedCost.amount,
                        reportedCost.currency,
                      )}`
                    : "Costo del hilo no informado por el proveedor"
                }
              />
              <MetricStat
                label="Costo del turno"
                value="—"
                quality="measured"
                hint="no incluido en el contrato de uso por turno"
                aria-label="Costo del último turno no informado en el contrato"
              />
            </div>
            {lastTurn !== null ? (
              <div className="key-value-list">
                <KeyValue
                  label="Último turno"
                  value={
                    lastTurn.usageStatus !== null
                      ? (TURN_STATUS_LABELS[lastTurn.usageStatus] ?? lastTurn.usageStatus)
                      : (lastTurn.status ?? "—")
                  }
                  quality={lastTurn.usageStatus === "unavailable" ? "unknown" : "measured"}
                  hint={
                    lastTurn.model !== null
                      ? `${lastTurn.model}${lastTurn.hasSubagents ? " · con subagentes" : ""}`
                      : "modelo no informado"
                  }
                />
                <KeyValue
                  label="Tokens del turno"
                  value={lastTurn.totalTokens !== null ? formatTokens(lastTurn.totalTokens) : "—"}
                  unit={lastTurn.totalTokens !== null ? "tok" : ""}
                  quality={lastTurn.totalTokens !== null ? "measured" : "unknown"}
                  hint={
                    lastTurn.source === "turnTokenUsage"
                      ? "turnTokenUsage"
                      : lastTurn.source === "tokenUsage"
                        ? "tokenUsage del provider turn"
                        : "sin contadores"
                  }
                />
                <KeyValue
                  label="Entrada / salida"
                  value={`${formatTokens(lastTurn.inputTokens)} / ${formatTokens(
                    lastTurn.outputTokens,
                  )}`}
                  unit="tok"
                  quality={
                    lastTurn.inputTokens !== null && lastTurn.outputTokens !== null
                      ? "measured"
                      : "unknown"
                  }
                />
                <KeyValue
                  label="Caché lectura / escritura"
                  value={`${formatTokens(lastTurn.cachedInputTokens)} / ${formatTokens(
                    lastTurn.cacheCreationTokens,
                  )}`}
                  unit="tok"
                  quality={
                    lastTurn.cachedInputTokens !== null && lastTurn.cacheCreationTokens !== null
                      ? "measured"
                      : "unknown"
                  }
                />
              </div>
            ) : (
              <p className="costs-note">Sin turnos del proveedor con uso de tokens.</p>
            )}
          </>
        )}
      </div>

      <div className="costs-section">
        <SectionHeading
          title={`Histórico · ${periodLabel(period)}`}
          aside={
            hasHistorical ? (
              <QualityTag
                tone={costQualityTone(total.costQuality)}
                label={costQualityLabel(total.costQuality)}
              />
            ) : null
          }
        />
        {usageStatus === "loading" ? (
          <Skeleton lines={4} srLabel="Cargando resumen histórico de uso…" />
        ) : usageStatus === "error" ? (
          <div className="panel-error" role="alert">
            <p className="panel-error-text">
              {usageError ?? "No se pudo cargar el resumen de uso."}
            </p>
            <button type="button" className="button" onClick={onRefresh}>
              Reintentar
            </button>
          </div>
        ) : !hasHistorical ? (
          <EmptyState
            compact
            icon={<WaitingGlyph />}
            title="Sin uso registrado"
            description={
              historical !== null
                ? `No hay registros de uso entre ${historical.sinceDay} y ${historical.untilDay}.`
                : "El servidor no devolvió registros de uso para este periodo."
            }
          />
        ) : (
          <>
            <div className="costs-stat-grid">
              <MetricStat
                size="lg"
                label={`Costo · ${periodLabel(period)}`}
                value={rowCost(total)}
                quality={total.costQuality === "reported" ? "measured" : "estimated"}
                hint={
                  total.costQuality === "unpriced"
                    ? "sin precio configurado"
                    : `${formatInteger(total.records)} registros`
                }
                aria-label={
                  total.costQuality === "unpriced"
                    ? "Costo histórico sin precio configurado"
                    : `Costo histórico ${periodLabel(period)}: ${
                        total.costQuality === "reported" ? "" : "aproximado "
                      }${formatUsd(total.costUsd)}`
                }
              />
              <MetricStat
                label="Tokens"
                value={formatTokens(total.tokens.totalTokens)}
                unit="tok"
                quality="measured"
                hint={`${formatInteger(total.records)} registros`}
                aria-label={`Tokens históricos: ${formatFullTokens(
                  total.tokens.totalTokens,
                )} tokens`}
              />
              <MetricStat
                label="Ahorro por caché"
                value={formatUsd(total.cacheSavingsUsd)}
                quality="estimated"
                hint="según tarifas del resumen de uso"
                aria-label={`Ahorro estimado por caché: ${formatUsd(total.cacheSavingsUsd)}`}
              />
              <MetricStat
                label="Acierto de caché"
                value={total.cacheHitRatePct !== null ? total.cacheHitRatePct.toFixed(1) : "—"}
                unit={total.cacheHitRatePct !== null ? "%" : ""}
                quality="measured"
                hint="cacheRead / (entrada + cacheRead + cacheWrite)"
                aria-label={`Acierto de caché histórico: ${formatPercent(
                  total.cacheHitRatePct,
                  1,
                )}`}
              />
            </div>
            <p className="costs-note">{costNote(historical)}</p>
            {total.unpricedRecords > 0 && total.costQuality !== "unpriced" ? (
              <p className="costs-note">
                Parcial: {formatInteger(total.unpricedRecords)} registros sin precio no incluidos en
                el costo.
              </p>
            ) : null}
            {historical.partialSourceCount > 0 || historical.failedSourceCount > 0 ? (
              <p className="costs-note">
                Fuentes con problemas: {historical.partialSourceCount} parciales,{" "}
                {historical.failedSourceCount} fallidas.
              </p>
            ) : null}
            {historical.byDay.length > 0 ? (
              <div className="costs-spark-block">
                <div className="costs-spark-header">
                  <span>
                    {total.costQuality === "unpriced" ? "Tokens diarios" : "Costo diario"}
                  </span>
                  <span className="mono">
                    {historical.sinceDay} → {historical.untilDay}
                  </span>
                </div>
                <Sparkline
                  values={dailyValues}
                  height={44}
                  aria-label={`${
                    total.costQuality === "unpriced" ? "Tokens diarios" : "Costo diario"
                  } entre ${historical.sinceDay} y ${historical.untilDay}`}
                />
              </div>
            ) : null}
            <div className="costs-table-wrap">
              <h4 className="costs-subtitle">Por proveedor</h4>
              <table className="costs-table">
                <caption className="sr-only">
                  Desglose de costo y tokens por proveedor en el periodo
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Proveedor</th>
                    <th scope="col">Tokens</th>
                    <th scope="col">Costo</th>
                  </tr>
                </thead>
                <tbody>
                  {historical.byProvider.map((row) => (
                    <tr key={row.provider}>
                      <td>
                        <span className="costs-row-label">
                          <FamilyMark family={row.provider} />
                          <span className="costs-row-name">{row.provider}</span>
                        </span>
                      </td>
                      <td>{formatTokens(row.tokens.totalTokens)}</td>
                      <td>{rowCost(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h4 className="costs-subtitle">Por modelo</h4>
              <table className="costs-table">
                <caption className="sr-only">
                  Desglose de costo y tokens por modelo en el periodo
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Modelo</th>
                    <th scope="col">Tokens</th>
                    <th scope="col">Costo</th>
                  </tr>
                </thead>
                <tbody>
                  {historical.byModel.map((row) => (
                    <tr key={`${row.provider}::${row.model}`}>
                      <td>
                        <span className="costs-row-label">
                          <FamilyMark family={row.model} />
                          <span className="costs-row-name">{row.model}</span>
                          <span className="costs-row-model">{row.provider}</span>
                        </span>
                      </td>
                      <td>{formatTokens(row.tokens.totalTokens)}</td>
                      <td>{rowCost(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
