import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";

import { Gauge } from "../../charts/Gauge";
import { EmptyState, KeyValue, MetricStat, Panel, StatusPill } from "../../components";
import type { ThreadSummary } from "../../data/types.ts";
import { WaitingGlyph } from "../../lib/icons";
import type { ConnectionStatus } from "../../runtime";
import { formatDateTime, formatFullTokens, formatPercent, formatTokens, formatUsd } from "./format";
import type { TokenSegment, TokenTone, ThreadCostsView } from "./model";
import { QualityTag, SectionHeading, TokenBar, tokenBarLabel, TokenLegend } from "./shared";
import "./costs.css";

export interface ContextPanelProps {
  readonly model: ThreadCostsView | null;
  readonly selectedThread: ThreadSummary | null;
  readonly projection: OrchestrationV2ThreadProjection | null;
  readonly connection: ConnectionStatus;
  readonly connectionError: string | null;
  readonly demo: boolean;
  readonly onRetry: () => void;
}

const COMPACTION_STATUS_LABELS: Record<string, string> = {
  idle: "Pendiente",
  pending: "Pendiente",
  running: "En curso",
  waiting: "En espera",
  completed: "Completada",
  failed: "Fallida",
  cancelled: "Cancelada",
  interrupted: "Interrumpida",
  declined: "Rechazada",
};

function segmentValue(segment: TokenSegment, unknown: ReadonlySet<TokenTone>): string {
  if (unknown.has(segment.id)) return "—";
  return `${formatTokens(segment.tokens)} tok · ${formatPercent(
    segment.share === null ? null : segment.share * 100,
    0,
  )}`;
}

export function ContextPanel({
  model,
  selectedThread,
  projection,
  connection,
  connectionError,
  demo,
  onRetry,
}: ContextPanelProps) {
  const actions = demo ? <span className="demo-flag">demo</span> : null;
  const baseProps = {
    className: "span-7 costs-context-panel",
    title: "Contexto y compactación",
    subtitle: "Ventana de contexto, umbral de compactación y composición de tokens",
    actions,
  } as const;

  if (selectedThread === null) {
    return (
      <Panel
        {...baseProps}
        empty={
          <EmptyState
            compact
            title="Elegí un hilo"
            description="El contexto y la compactación se leen de la proyección del hilo activo."
          />
        }
      />
    );
  }

  if (projection === null) {
    if (connection === "connecting" || connection === "reconnecting") {
      return <Panel {...baseProps} loading />;
    }
    if (connection === "offline" || connection === "error") {
      return (
        <Panel
          {...baseProps}
          error={connectionError ?? "Sin conexión con T3 Code."}
          onRetry={onRetry}
        />
      );
    }
    return <Panel {...baseProps} loading />;
  }

  if (model === null || model.contextUsage === null || model.contextSummary === null) {
    return (
      <Panel
        {...baseProps}
        empty={
          <EmptyState
            compact
            icon={<WaitingGlyph />}
            title="El proveedor aún no reporta contexto"
            description="Sin snapshot contextUsage para este hilo; no se dibuja un gauge en cero."
          />
        }
      />
    );
  }

  const context = model.contextUsage;
  const summary = model.contextSummary;
  const usedTokens = context.usedTokens;
  const maxTokens = context.maxTokens;
  const usedPct = summary.context.usedPct ?? context.usedPercent;
  const thresholds =
    model.thresholdPct !== null && model.thresholdPct > 0 && model.thresholdPct <= 100
      ? [model.thresholdPct]
      : [];
  const gaugeLabel =
    maxTokens !== null && maxTokens > 0
      ? `Contexto usado: ${formatFullTokens(usedTokens)} de ${formatFullTokens(
          maxTokens,
        )} tokens (${formatPercent(usedPct, 0)})`
      : `Contexto usado: ${formatFullTokens(usedTokens)} tokens; límite máximo no informado`;

  const unknownSegments = new Set<TokenTone>();
  if (context.inputTokens === null) unknownSegments.add("uncached");
  if (context.cachedInputTokens === null) unknownSegments.add("cacheRead");
  if (!model.cacheWriteKnown) unknownSegments.add("cacheWrite");
  if (context.outputTokens === null) {
    unknownSegments.add("output");
    unknownSegments.add("reasoning");
  } else if (context.reasoningOutputTokens === null) {
    unknownSegments.add("reasoning");
  }

  const legendItems = model.segments.map((segment) => ({
    id: segment.id,
    label: segment.label,
    tone: segment.tone,
    value: segmentValue(segment, unknownSegments),
  }));
  const barLabel = tokenBarLabel({ segments: model.segments, prefix: "Composición de tokens" });

  const reportedCost = model.reportedCost;
  const costValue = reportedCost ? formatUsd(reportedCost.amount, reportedCost.currency) : "—";
  const costHint = reportedCost
    ? "reportado por el proveedor (contextUsage.cost)"
    : "no informado por el proveedor";

  const thresholdHint =
    model.thresholdQuality === "measured"
      ? "autoCompactThreshold informado"
      : "estimado con margen del 10% del límite";
  const lastCompaction = model.lastCompaction;
  const lastCompactionStatus = lastCompaction
    ? (COMPACTION_STATUS_LABELS[lastCompaction.status] ?? lastCompaction.status)
    : null;

  return (
    <Panel {...baseProps} quality="measured">
      <div className="costs-section">
        <div className="costs-gauge-wrap">
          <Gauge
            value={usedTokens}
            max={maxTokens ?? 0}
            thresholds={thresholds}
            label="Contexto usado"
            aria-label={gaugeLabel}
          />
          <div className="costs-stat-grid">
            <MetricStat
              label="Usado"
              value={formatTokens(usedTokens)}
              unit="tok"
              quality="measured"
              aria-label={`Contexto usado: ${formatFullTokens(usedTokens)} tokens`}
            />
            <MetricStat
              label="Límite"
              value={maxTokens !== null ? formatTokens(maxTokens) : "—"}
              unit={maxTokens !== null ? "tok" : ""}
              quality="measured"
              hint={maxTokens !== null ? "ventana del modelo" : "límite no informado"}
              aria-label={
                maxTokens !== null
                  ? `Límite de contexto: ${formatFullTokens(maxTokens)} tokens`
                  : "Límite de contexto no informado"
              }
            />
            <MetricStat
              label="Ocupación"
              value={usedPct !== null ? usedPct.toFixed(0) : "—"}
              unit={usedPct !== null ? "%" : ""}
              quality="measured"
              aria-label={`Ocupación del contexto: ${formatPercent(usedPct, 0)}`}
            />
            <MetricStat
              label="Costo reportado"
              value={costValue}
              quality="measured"
              hint={costHint}
              aria-label={`Costo reportado del hilo: ${
                reportedCost ? `${costValue}, ${costHint}` : "no informado por el proveedor"
              }`}
            />
          </div>
        </div>
        {model.thresholdTokens !== null ? (
          <div className="costs-compaction-status">
            <StatusPill
              status={model.compactionNeeded === true ? "warn" : "ok"}
              label={model.compactionNeeded === true ? "Umbral alcanzado" : "Con margen"}
              detail={`umbral ${formatPercent(model.thresholdPct, 0)}`}
            />
          </div>
        ) : null}
      </div>

      <div className="costs-section">
        <SectionHeading
          title="Composición de tokens"
          aside={<QualityTag tone="measured" label="reportado" />}
        />
        {summary.breakdown.totalTokens > 0 ? (
          <>
            <TokenBar segments={model.segments} ariaLabel={barLabel} />
            <TokenLegend items={legendItems} />
          </>
        ) : (
          <p className="costs-note">
            El proveedor informó ocupación pero no el desglose de tokens.
          </p>
        )}
      </div>

      <div className="costs-section">
        <SectionHeading title="Compactación" />
        <div className="key-value-list">
          <KeyValue
            label="Auto-compactación"
            value={context.compactsAutomatically ? "Activada" : "Desactivada"}
            quality="measured"
          />
          {model.thresholdTokens !== null ? (
            <KeyValue
              label="Umbral"
              value={`${formatTokens(model.thresholdTokens)} tok · ${formatPercent(
                model.thresholdPct,
                0,
              )}`}
              quality={model.thresholdQuality === "measured" ? "measured" : "estimated"}
              hint={thresholdHint}
            />
          ) : (
            <KeyValue
              label="Umbral"
              value="—"
              quality="unknown"
              hint="no informado por el proveedor"
            />
          )}
          <KeyValue
            label="Compactaciones"
            value={model.compactionCount}
            quality="measured"
            hint={
              lastCompaction !== null
                ? `última: ${lastCompactionStatus ?? "sin estado"} · ${formatDateTime(
                    lastCompaction.completedAt ?? lastCompaction.startedAt,
                  )}`
                : "sin eventos registrados en el hilo"
            }
          />
          {lastCompaction !== null ? (
            <KeyValue
              label="Última compactación"
              value={
                lastCompaction.beforeTokenCount !== null || lastCompaction.afterTokenCount !== null
                  ? `${formatTokens(lastCompaction.beforeTokenCount)} → ${formatTokens(
                      lastCompaction.afterTokenCount,
                    )}`
                  : "—"
              }
              unit={
                lastCompaction.beforeTokenCount !== null || lastCompaction.afterTokenCount !== null
                  ? "tok"
                  : ""
              }
              quality={
                lastCompaction.beforeTokenCount !== null && lastCompaction.afterTokenCount !== null
                  ? "measured"
                  : "unknown"
              }
              hint={
                lastCompaction.tokensSaved !== null
                  ? `liberó ${formatTokens(lastCompaction.tokensSaved)} tok`
                  : (lastCompaction.summary ?? "sin detalle de tokens")
              }
            />
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
