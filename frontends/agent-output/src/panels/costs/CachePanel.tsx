import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";

import { Sparkline } from "../../charts/Sparkline";
import { EmptyState, KeyValue, MetricStat, Panel, Skeleton } from "../../components";
import type { ThreadSummary } from "../../data/types.ts";
import { WaitingGlyph } from "../../lib/icons";
import type { ConnectionStatus, UseUsageSummaryStatus } from "../../runtime";
import { formatFullTokens, formatPercent, formatTokens, formatUsd } from "./format";
import {
  buildCacheSegments,
  costQualityLabel,
  periodLabel,
  type HistoricalUsageView,
  type PeriodId,
  type ThreadCostsView,
  type TokenSegment,
  type TokenTone,
} from "./model";
import { PeriodSelector } from "./PeriodSelector";
import {
  costQualityTone,
  QualityTag,
  SectionHeading,
  TokenBar,
  tokenBarLabel,
  TokenLegend,
} from "./shared";
import "./costs.css";

export interface CachePanelProps {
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

function cacheSegmentValue(segment: TokenSegment, unknown: ReadonlySet<TokenTone>): string {
  if (unknown.has(segment.id)) return "—";
  return `${formatTokens(segment.tokens)} tok · ${formatPercent(
    segment.share === null ? null : segment.share * 100,
    0,
  )}`;
}

export function CachePanel({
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
}: CachePanelProps) {
  const actions = (
    <div className="costs-panel-actions">
      {demo ? <span className="demo-flag">demo</span> : null}
      <PeriodSelector value={period} onChange={onPeriodChange} label="Periodo histórico de caché" />
    </div>
  );

  const context = model?.contextUsage ?? null;
  const summary = model?.contextSummary ?? null;
  const tokens = model?.tokens ?? null;
  const sessionLoading =
    selectedThread !== null &&
    projection === null &&
    (connection === "connecting" || connection === "reconnecting" || connection === "live");

  const contextCacheSegments = tokens === null ? [] : buildCacheSegments(tokens);
  const contextUnknown = new Set<TokenTone>();
  if (context !== null && context.inputTokens === null) contextUnknown.add("uncached");
  if (context !== null && context.cachedInputTokens === null) contextUnknown.add("cacheRead");
  if (model !== null && !model.cacheWriteKnown) contextUnknown.add("cacheWrite");
  const contextLegend = contextCacheSegments.map((segment) => ({
    id: segment.id,
    label: segment.label,
    tone: segment.tone,
    value: cacheSegmentValue(segment, contextUnknown),
  }));
  const contextBarLabel = tokenBarLabel({
    segments: contextCacheSegments,
    prefix: "Caché del hilo",
  });

  const total = historical?.totals ?? null;
  const hasHistorical = historical !== null && historical.bucketCount > 0 && total !== null;
  const historicalCacheSegments = total === null ? [] : buildCacheSegments(total.tokens);
  const historicalLegend = historicalCacheSegments.map((segment) => ({
    id: segment.id,
    label: segment.label,
    tone: segment.tone,
    value: `${formatTokens(segment.tokens)} tok · ${formatPercent(
      segment.share === null ? null : segment.share * 100,
      0,
    )}`,
  }));
  const historicalBarLabel = tokenBarLabel({
    segments: historicalCacheSegments,
    prefix: "Caché histórica",
  });
  const dailyCacheRead =
    historical === null ? [] : historical.byDay.map((day) => day.tokens.cacheReadTokens);

  const cacheHitPct = summary?.cacheHitRatePct ?? null;
  const cacheHitKnown = summary?.cacheHitRate !== null && summary?.cacheHitRate !== undefined;
  const nonCachedTokens =
    tokens === null || context === null
      ? null
      : context.inputTokens === null && context.cachedInputTokens === null
        ? null
        : tokens.uncachedInputTokens + tokens.cacheWriteTokens;

  return (
    <Panel
      className="costs-cache-panel"
      title="Caché"
      subtitle="Acierto de caché, tokens cacheados vs no cacheados y ahorro estimado"
      actions={actions}
    >
      <div className="costs-section">
        <SectionHeading
          title="Caché del hilo"
          aside={
            context !== null && tokens !== null ? (
              <QualityTag tone="measured" label="reportado" />
            ) : null
          }
        />
        {selectedThread === null ? (
          <EmptyState
            compact
            title="Elegí un hilo"
            description="El acierto de caché del hilo se lee del snapshot contextUsage."
          />
        ) : projection === null ? (
          sessionLoading ? (
            <Skeleton lines={3} srLabel="Cargando proyección del hilo…" />
          ) : (
            <p className="costs-inline-empty">
              Sin conexión — la caché del hilo no está disponible.
            </p>
          )
        ) : context === null || summary === null || tokens === null ? (
          <EmptyState
            compact
            icon={<WaitingGlyph />}
            title="Sin datos de caché"
            description="El proveedor aún no reporta uso de contexto ni caché para este hilo."
          />
        ) : (
          <>
            <div className="costs-stat-grid">
              <MetricStat
                size="lg"
                label="Acierto de caché"
                value={cacheHitPct !== null ? cacheHitPct.toFixed(1) : "—"}
                unit={cacheHitPct !== null ? "%" : ""}
                quality="measured"
                hint={
                  cacheHitKnown
                    ? "cacheRead / (entrada + cacheRead + cacheWrite)"
                    : "no informado por el proveedor"
                }
                aria-label={`Acierto de caché del hilo: ${formatPercent(cacheHitPct, 1)}`}
              />
              <MetricStat
                label="Ahorro por caché"
                value="—"
                quality="measured"
                hint="no informado por el proveedor"
                aria-label="Ahorro por caché del hilo no informado por el proveedor"
              />
            </div>
            <TokenBar segments={contextCacheSegments} ariaLabel={contextBarLabel} />
            <TokenLegend items={contextLegend} />
            <div className="key-value-list">
              <KeyValue
                label="Tokens desde caché"
                value={
                  context.cachedInputTokens !== null ? formatTokens(tokens.cacheReadTokens) : "—"
                }
                unit={context.cachedInputTokens !== null ? "tok" : ""}
                quality={context.cachedInputTokens !== null ? "measured" : "unknown"}
                hint={
                  context.cachedInputTokens !== null
                    ? "cachedInputTokens (lectura de caché)"
                    : "no informado por el proveedor"
                }
              />
              <KeyValue
                label="Escritura de caché"
                value={model?.cacheWriteKnown ? formatTokens(tokens.cacheWriteTokens) : "—"}
                unit={model?.cacheWriteKnown ? "tok" : ""}
                quality={model?.cacheWriteKnown ? "measured" : "unknown"}
                hint={
                  model?.cacheWriteKnown
                    ? "cacheCreationTokens (último turno)"
                    : "no informado por el proveedor"
                }
              />
              <KeyValue
                label="No cacheados"
                value={nonCachedTokens !== null ? formatTokens(nonCachedTokens) : "—"}
                unit={nonCachedTokens !== null ? "tok" : ""}
                quality={nonCachedTokens !== null ? "measured" : "unknown"}
                hint="entrada sin caché + escritura de caché (la escritura cuenta como fallo del acierto)"
              />
            </div>
          </>
        )}
      </div>

      <div className="costs-section">
        <SectionHeading
          title={`Caché histórica · ${periodLabel(period)}`}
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
                label="Acierto histórico"
                value={total.cacheHitRatePct !== null ? total.cacheHitRatePct.toFixed(1) : "—"}
                unit={total.cacheHitRatePct !== null ? "%" : ""}
                quality="measured"
                hint="cacheWrite incluido en el denominador"
                aria-label={`Acierto de caché histórico: ${formatPercent(
                  total.cacheHitRatePct,
                  1,
                )}`}
              />
              <MetricStat
                label="Ahorro por caché"
                value={formatUsd(total.cacheSavingsUsd)}
                quality="estimated"
                hint="según tarifas del resumen de uso"
                aria-label={`Ahorro estimado por caché: ${formatUsd(total.cacheSavingsUsd)}`}
              />
              <MetricStat
                label="Tok. desde caché"
                value={formatTokens(total.tokens.cacheReadTokens)}
                unit="tok"
                quality="measured"
                aria-label={`Tokens leídos desde caché: ${formatFullTokens(
                  total.tokens.cacheReadTokens,
                )} tokens`}
              />
              <MetricStat
                label="No cacheados"
                value={formatTokens(
                  total.tokens.uncachedInputTokens + total.tokens.cacheWriteTokens,
                )}
                unit="tok"
                quality="measured"
                hint="entrada sin caché + escritura de caché"
                aria-label={`Tokens no cacheados: ${formatFullTokens(
                  total.tokens.uncachedInputTokens + total.tokens.cacheWriteTokens,
                )} tokens`}
              />
            </div>
            <TokenBar segments={historicalCacheSegments} ariaLabel={historicalBarLabel} />
            <TokenLegend items={historicalLegend} />
            {dailyCacheRead.length > 0 ? (
              <div className="costs-spark-block">
                <div className="costs-spark-header">
                  <span>Lectura de caché diaria</span>
                  <span className="mono">
                    {historical.sinceDay} → {historical.untilDay}
                  </span>
                </div>
                <Sparkline
                  values={dailyCacheRead}
                  height={44}
                  aria-label={`Lectura de caché diaria entre ${historical.sinceDay} y ${historical.untilDay}`}
                />
              </div>
            ) : null}
          </>
        )}
      </div>
    </Panel>
  );
}
