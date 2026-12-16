import type { MeterSnapshot } from "@t3tools/agent-metrics";

import { formatCompact } from "../../charts/chartMath";
import { KeyValue } from "../../components";
import {
  formatRelativeAge,
  formatTtftValue,
  lastEventAt,
  meterQuality,
  meterState,
} from "./liveModel";
import type { TtftSummary } from "./liveModel";
import "./live.css";

export interface LiveSummaryRowProps {
  readonly meter: MeterSnapshot;
  readonly ttft: TtftSummary;
  readonly activeModelLabel: string | null;
  readonly activeModelHint: string | null;
}

export function LiveSummaryRow({
  meter,
  ttft,
  activeModelLabel,
  activeModelHint,
}: LiveSummaryRowProps) {
  const waiting = meterState(meter) === "waiting";
  const estimated = !waiting && meterQuality(meter) === "estimated";
  const lastAt = lastEventAt(meter);
  const lastAge = lastAt === null ? null : formatRelativeAge(meter.at - lastAt);
  const ttftValue = formatTtftValue(ttft);
  const ttftQuality =
    ttft.p50Ms === null ? "unknown" : ttft.quality === "measured" ? "measured" : "estimated";

  return (
    <section className="live-secondary" aria-label="Resumen del hilo activo">
      <div className="live-secondary-grid">
        <KeyValue
          label="Modelo activo"
          value={activeModelLabel ?? "—"}
          {...(activeModelHint ? { hint: activeModelHint } : {})}
          quality={activeModelLabel === null ? "unknown" : "measured"}
        />
        <KeyValue
          label="Tokens en ventana"
          value={waiting ? "—" : formatCompact(meter.totalTokensWindow)}
          unit="tok"
          hint={
            waiting
              ? "sin actividad en 60 s"
              : estimated
                ? "estimado · ventana de 60 s"
                : "medido · ventana de 60 s"
          }
          quality={waiting ? "unknown" : estimated ? "estimated" : "measured"}
        />
        <KeyValue
          label="TTFT p50 / p95"
          value={ttftValue}
          unit="ms"
          hint={
            ttft.p50Ms === null
              ? "sin datos del turno"
              : ttft.quality === "estimated"
                ? "inferido de timestamps"
                : "desde el envío del turno"
          }
          quality={ttftQuality}
        />
        <KeyValue
          label="Último evento"
          value={lastAge ?? "—"}
          hint={lastAge === null ? "sin deltas en este hilo" : "último delta de texto"}
          quality={lastAge === null ? "unknown" : "measured"}
        />
      </div>
    </section>
  );
}
