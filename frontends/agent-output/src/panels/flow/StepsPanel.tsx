import { useMemo, type ReactNode } from "react";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";

import { formatCompact, formatDurationMs } from "../../charts/chartMath";
import { EmptyState, KeyValue, Panel, StatusPill } from "../../components";
import type { StatusPillStatus } from "../../components";
import {
  RUN_STATUS_LABELS,
  TURN_STATUS_LABELS,
  buildStepRows,
  type FlowPanelGate,
  type FlowStepTurn,
} from "./model";
import "./flow.css";

export interface StepsPanelProps {
  readonly projection: OrchestrationV2ThreadProjection | null;
  readonly gate: FlowPanelGate;
  readonly demo: boolean;
  readonly now: number | undefined;
}

const STATUS_LABELS: Readonly<Record<string, string>> = {
  ...TURN_STATUS_LABELS,
  ...RUN_STATUS_LABELS,
};

const STEP_KIND_LABELS: Readonly<Record<string, string>> = {
  reasoning: "razonamiento",
  output: "salida",
  tool: "herramienta",
};

function pillStatus(status: string): StatusPillStatus {
  switch (status) {
    case "running":
      return "live";
    case "completed":
      return "ok";
    case "failed":
      return "error";
    case "pending":
    case "waiting":
    case "queued":
    case "preparing":
    case "starting":
      return "warn";
    default:
      return "muted";
  }
}

interface RatioView {
  readonly reasoningPct: number;
  readonly outputPct: number;
  readonly aria: string;
  readonly reasoningLabel: string;
  readonly outputLabel: string;
  readonly note: string;
}

function ratioView(turn: FlowStepTurn): RatioView | null {
  if (turn.reasoningBasis === "measured") {
    if (turn.outputTokens === null || turn.reasoningTokens === null) return null;
    const output = Math.max(0, turn.outputTokens);
    const reasoning = Math.min(output, Math.max(0, turn.reasoningTokens));
    if (output <= 0) return null;
    const reasoningPct = (reasoning / output) * 100;
    return {
      reasoningPct,
      outputPct: 100 - reasoningPct,
      aria: `${Math.round(reasoningPct)}% reasoning sobre ${formatCompact(output)} tokens de salida (medido)`,
      reasoningLabel: `${formatCompact(reasoning)} reasoning`,
      outputLabel: `${formatCompact(output - reasoning)} output sin reasoning`,
      note: "reasoning ⊂ output medido",
    };
  }
  if (turn.reasoningBasis === "estimated") {
    if (turn.outputTokens === null || turn.reasoningTokens === null) return null;
    const reasoning = Math.max(0, turn.reasoningTokens);
    const output = Math.max(0, turn.outputTokens);
    const total = reasoning + output;
    if (total <= 0) return null;
    const reasoningPct = (reasoning / total) * 100;
    return {
      reasoningPct,
      outputPct: 100 - reasoningPct,
      aria: `${Math.round(reasoningPct)}% reasoning y ${Math.round(100 - reasoningPct)}% output (estimado por texto)`,
      reasoningLabel: `~${formatCompact(reasoning)} reasoning`,
      outputLabel: `~${formatCompact(output)} output`,
      note: "estimado por texto; el proveedor no informó uso por step",
    };
  }
  return null;
}

function tokenValue(turn: FlowStepTurn, value: number | null): string {
  if (value === null) return "—";
  return formatCompact(value);
}

function tokUnit(value: number | null): { readonly unit?: string } {
  return value !== null ? { unit: "tok" } : {};
}

export function StepsPanel({ projection, gate, demo, now }: StepsPanelProps) {
  const result = useMemo(
    () => (projection === null ? null : buildStepRows(projection, { now })),
    [projection, now],
  );

  const prefix = `${demo ? "Datos demo sintéticos · " : ""}${gate.stale ? "Últimos datos (sin conexión) · " : ""}`;
  let emptyNode: ReactNode;
  let quality: "measured" | "estimated" | "partial" | undefined;
  let body: ReactNode = null;

  if (result !== null) {
    if (result.turns.length === 0) {
      emptyNode = (
        <EmptyState
          compact
          title="Sin turnos todavía"
          description="La proyección no trae providerTurns ni runs para este hilo."
        />
      );
    } else {
      const totalSteps = result.turns.reduce((sum, turn) => sum + turn.steps.length, 0);
      quality =
        result.tokenQuality === "mixed"
          ? "partial"
          : result.tokenQuality === "measured"
            ? "measured"
            : "estimated";
      body = (
        <>
          <p className="flow-subnote">
            <span>
              {result.turns.length} turno{result.turns.length === 1 ? "" : "s"}
            </span>
            <span>
              {totalSteps} paso{totalSteps === 1 ? "" : "s"}
            </span>
            {result.ttftSampleCount > 0 ? (
              <span>
                TTFT p50 {result.ttftP50Ms !== null ? formatDurationMs(result.ttftP50Ms) : "—"} ·
                p95 {result.ttftP95Ms !== null ? formatDurationMs(result.ttftP95Ms) : "—"}
              </span>
            ) : (
              <span>TTFT sin dato</span>
            )}
            {demo ? <span className="demo-flag">demo</span> : null}
          </p>

          <ol className="flow-turn-list" aria-label="Turnos y pasos">
            {result.turns.map((turn) => {
              const title =
                turn.kind === "provider_turn"
                  ? `Turno ${turn.ordinal}`
                  : `Run ${turn.runOrdinal ?? turn.ordinal}`;
              const statusText = STATUS_LABELS[turn.status] ?? turn.status;
              const isRunning =
                turn.status === "running" ||
                turn.status === "waiting" ||
                turn.status === "pending" ||
                turn.status === "queued" ||
                turn.status === "starting";
              const meta = [
                turn.modelLabel ?? "Sin modelo",
                turn.kind === "provider_turn" && turn.runOrdinal !== null
                  ? `Run ${turn.runOrdinal}`
                  : null,
                turn.attemptOrdinal !== null ? `intento ${turn.attemptOrdinal}` : null,
                turn.usageStatus !== null ? `uso ${turn.usageStatus}` : null,
                turn.hasSubagents ? "con subagentes" : null,
              ]
                .filter((part): part is string => part !== null)
                .join(" · ");
              const measured = turn.tokenSource === "measured";
              const estimated = turn.tokenSource === "estimated";
              const tokenQuality = measured ? "measured" : estimated ? "estimated" : "unknown";
              const ratio = ratioView(turn);
              const ttftLabel =
                turn.ttftSource === "measured"
                  ? "medido"
                  : turn.ttftSource === "reported"
                    ? "reportado"
                    : turn.ttftSource === "estimated"
                      ? "estimado (primer paso)"
                      : "sin dato";

              return (
                <li key={`${turn.kind}:${turn.id}`} className="flow-turn">
                  <header className="flow-turn-head">
                    <div className="flow-turn-title">
                      <h3>{title}</h3>
                      <span className="flow-turn-meta mono">{meta}</span>
                    </div>
                    <StatusPill status={pillStatus(turn.status)} label={statusText} />
                  </header>

                  <div className="flow-kv-grid">
                    <KeyValue
                      label="Duración"
                      value={turn.durationMs !== null ? formatDurationMs(turn.durationMs) : "—"}
                      quality={
                        turn.durationMs === null ? "unknown" : isRunning ? "estimated" : "measured"
                      }
                      hint={isRunning ? "en curso" : "turno"}
                    />
                    <KeyValue
                      label="TTFT"
                      value={turn.ttftMs !== null ? formatDurationMs(turn.ttftMs) : "—"}
                      quality={
                        turn.ttftSource === "measured" || turn.ttftSource === "reported"
                          ? "measured"
                          : turn.ttftSource === "estimated"
                            ? "estimated"
                            : "unknown"
                      }
                      hint={ttftLabel}
                    />
                    <KeyValue
                      label="Entrada"
                      value={tokenValue(turn, turn.inputTokens)}
                      {...tokUnit(turn.inputTokens)}
                      quality={turn.inputTokens !== null && measured ? "measured" : "unknown"}
                      hint={
                        measured
                          ? "proveedor"
                          : estimated
                            ? "no informado por step"
                            : "sin uso informado"
                      }
                    />
                    <KeyValue
                      label="Salida"
                      value={tokenValue(turn, turn.outputTokens)}
                      {...tokUnit(turn.outputTokens)}
                      quality={tokenQuality}
                      hint={
                        measured
                          ? "incluye reasoning"
                          : estimated
                            ? "estimado por texto"
                            : "sin uso informado"
                      }
                    />
                    <KeyValue
                      label="Reasoning"
                      value={tokenValue(turn, turn.reasoningTokens)}
                      {...tokUnit(turn.reasoningTokens)}
                      quality={tokenQuality}
                      hint={
                        measured
                          ? "subconjunto de salida"
                          : estimated
                            ? "estimado por texto"
                            : "sin uso informado"
                      }
                    />
                    <KeyValue
                      label="Caché"
                      value={tokenValue(turn, turn.cachedInputTokens)}
                      {...tokUnit(turn.cachedInputTokens)}
                      quality={turn.cachedInputTokens !== null && measured ? "measured" : "unknown"}
                      hint={measured ? "entrada cacheada" : "sin dato"}
                    />
                  </div>

                  {ratio !== null ? (
                    <div className="flow-ratio">
                      <div className="flow-ratio-bar" role="img" aria-label={ratio.aria}>
                        <span
                          className="flow-ratio-reasoning"
                          style={{ width: `${ratio.reasoningPct}%` }}
                        />
                        <span
                          className="flow-ratio-output"
                          style={{ width: `${ratio.outputPct}%` }}
                        />
                      </div>
                      <div className="flow-ratio-legend">
                        <span>
                          <span className="flow-swatch flow-swatch-reasoning" aria-hidden="true" />
                          {ratio.reasoningLabel}
                        </span>
                        <span>
                          <span className="flow-swatch flow-swatch-output" aria-hidden="true" />
                          {ratio.outputLabel}
                        </span>
                        <span className="muted">{ratio.note}</span>
                      </div>
                    </div>
                  ) : turn.tokenSource === "none" ? (
                    <p className="flow-note">
                      Sin tokens por step en la proyección: el proveedor no informó uso y no hay
                      texto estimable.
                    </p>
                  ) : (
                    <p className="flow-note">El proveedor no informó desglose de reasoning.</p>
                  )}

                  {turn.steps.length > 0 ? (
                    <ul className="flow-step-list" aria-label={`Pasos de ${title}`}>
                      {turn.steps.map((step) => (
                        <li key={step.id} className="flow-step-item">
                          <span className="flow-step-kind">
                            {STEP_KIND_LABELS[step.kind] ?? step.kind}
                          </span>
                          <span className="flow-step-name">{step.label}</span>
                          <span className="figure flow-step-duration">
                            {step.durationMs !== null ? formatDurationMs(step.durationMs) : "—"}
                          </span>
                          <span className="figure flow-step-tokens">
                            {step.tokens > 0
                              ? `${step.tokensSource === "estimated" ? "~" : ""}${formatCompact(step.tokens)} tok`
                              : "—"}
                          </span>
                          {step.retry ? (
                            <span className="flow-chip flow-chip-retry">reintento</span>
                          ) : null}
                          {step.status !== null ? (
                            <span className="flow-step-status muted">
                              {STATUS_LABELS[step.status] ?? step.status}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="flow-note">Sin pasos detallados para este turno.</p>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      );
    }
  }

  return (
    <Panel
      className="span-5 flow-steps"
      title="Steps: thinking vs output"
      subtitle={`${prefix}Turnos, pasos, tokens y TTFT`}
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
