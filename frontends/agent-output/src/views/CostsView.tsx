import { useMemo, useState } from "react";

import { usePulso, usePulsoThread, useUsageSummary } from "../runtime";
import { CachePanel } from "../panels/costs/CachePanel";
import { ContextPanel } from "../panels/costs/ContextPanel";
import { CostPanel } from "../panels/costs/CostPanel";
import {
  buildThreadCostsView,
  DEFAULT_PERIOD,
  makeUsageWindow,
  normalizeUsageSummary,
  type PeriodId,
} from "../panels/costs/model";

export function CostsView() {
  const { connection, demo, error, retry } = usePulso();
  const { projection, selectedThread } = usePulsoThread();
  const [period, setPeriod] = useState<PeriodId>(DEFAULT_PERIOD);
  const [now] = useState(() => new Date());
  const usageInput = useMemo(() => makeUsageWindow(period, now), [period, now]);
  const usage = useUsageSummary(usageInput);
  const historical = useMemo(
    () => (usage.data === null ? null : normalizeUsageSummary(usage.data)),
    [usage.data],
  );
  const threadModel = useMemo(
    () => (projection === null ? null : buildThreadCostsView(projection)),
    [projection],
  );

  return (
    <div className="view">
      <h1 className="sr-only">Costos</h1>

      <div className="view-grid">
        <ContextPanel
          model={threadModel}
          selectedThread={selectedThread}
          projection={projection}
          connection={connection}
          connectionError={error}
          demo={demo}
          onRetry={retry}
        />
        <CostPanel
          model={threadModel}
          selectedThread={selectedThread}
          projection={projection}
          connection={connection}
          demo={demo}
          period={period}
          onPeriodChange={setPeriod}
          usageStatus={usage.status}
          usageError={usage.error}
          onRefresh={usage.refresh}
          historical={historical}
        />
        <CachePanel
          model={threadModel}
          selectedThread={selectedThread}
          projection={projection}
          connection={connection}
          demo={demo}
          period={period}
          onPeriodChange={setPeriod}
          usageStatus={usage.status}
          usageError={usage.error}
          onRefresh={usage.refresh}
          historical={historical}
        />
      </div>
    </div>
  );
}
