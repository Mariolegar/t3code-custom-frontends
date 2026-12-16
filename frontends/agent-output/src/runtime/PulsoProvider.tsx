import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { MeterSnapshot } from "@t3tools/agent-metrics";
import type { UsageSummary as T3UsageSummary, UsageSummaryInput } from "@t3tools/contracts";

import type { SeriesPoint, ThreadSummary } from "../data/types.ts";
import { PulsoRuntime, type PulsoRuntimeOptions } from "./PulsoRuntime.ts";
import type { ConnectionStatus, PulsoContextValue } from "./types.ts";

const PulsoContext = createContext<PulsoContextValue | null>(null);

export interface PulsoProviderProps {
  readonly children?: ReactNode;
  readonly runtimeOptions?: PulsoRuntimeOptions;
  readonly runtime?: PulsoRuntime;
}

export function PulsoProvider({
  children,
  runtimeOptions,
  runtime: providedRuntime,
}: PulsoProviderProps) {
  const [runtime] = useState(() => providedRuntime ?? new PulsoRuntime(runtimeOptions));
  const state = useSyncExternalStore(
    useCallback((listener: () => void) => runtime.subscribe(listener), [runtime]),
    () => runtime.getState(),
    () => runtime.getState(),
  );

  useEffect(() => {
    runtime.start();
    return () => {
      runtime.stop();
    };
  }, [runtime]);

  const retry = useCallback(() => {
    runtime.retry();
  }, [runtime]);
  const selectThread = useCallback(
    (threadId: string | null) => {
      runtime.selectThread(threadId);
    },
    [runtime],
  );
  const getUsageSummary = useCallback(
    (input: UsageSummaryInput) => runtime.getUsageSummary(input),
    [runtime],
  );

  const value = useMemo<PulsoContextValue>(
    () => ({
      ...state,
      retry,
      selectThread,
      getUsageSummary,
    }),
    [state, retry, selectThread, getUsageSummary],
  );

  return <PulsoContext.Provider value={value}>{children}</PulsoContext.Provider>;
}

export function usePulso(): PulsoContextValue {
  const context = useContext(PulsoContext);
  if (context === null) throw new Error("usePulso debe usarse dentro de <PulsoProvider>.");
  return context;
}

export interface PulsoConnectionValue {
  readonly connection: ConnectionStatus;
  readonly demo: boolean;
  readonly demoNotice: string | null;
  readonly error: string | null;
  readonly retry: () => void;
}

export function usePulsoConnection(): PulsoConnectionValue {
  const { connection, demo, demoNotice, error, retry } = usePulso();
  return { connection, demo, demoNotice, error, retry };
}

export interface PulsoThreadValue {
  readonly threads: readonly ThreadSummary[];
  readonly selectedThreadId: string | null;
  readonly selectedThread: ThreadSummary | null;
  readonly selectThread: (threadId: string | null) => void;
  readonly projection: PulsoContextValue["projection"];
  readonly stream: PulsoContextValue["stream"];
  readonly deltaCount: number;
  readonly recentDeltas: readonly SeriesPoint[];
}

export function usePulsoThread(): PulsoThreadValue {
  const { threads, selectedThreadId, selectThread, projection, stream, deltaCount, recentDeltas } =
    usePulso();
  const selectedThread = useMemo(
    () => threads.find((thread) => thread.id === selectedThreadId) ?? null,
    [threads, selectedThreadId],
  );
  return {
    threads,
    selectedThreadId,
    selectedThread,
    selectThread,
    projection,
    stream,
    deltaCount,
    recentDeltas,
  };
}

export function usePulsoMeter(): MeterSnapshot {
  return usePulso().meter;
}

export type UseUsageSummaryStatus = "loading" | "error" | "ready";

export interface UseUsageSummaryResult {
  readonly status: UseUsageSummaryStatus;
  readonly data: T3UsageSummary | null;
  readonly error: string | null;
  readonly refresh: () => void;
}

interface UsageResultState {
  readonly key: string;
  readonly token: number;
  readonly status: "ready" | "error";
  readonly data: T3UsageSummary | null;
  readonly error: string | null;
}

export function useUsageSummary(input: UsageSummaryInput | null): UseUsageSummaryResult {
  const { getUsageSummary } = usePulso();
  const inputKey = input === null ? null : JSON.stringify(input);
  const [refreshToken, setRefreshToken] = useState(0);
  const [result, setResult] = useState<UsageResultState | null>(null);

  useEffect(() => {
    if (inputKey === null) return;
    const requestToken = refreshToken;
    let active = true;
    const currentInput = JSON.parse(inputKey) as UsageSummaryInput;
    void getUsageSummary(currentInput).then(
      (data) => {
        if (!active) return;
        setResult({
          key: inputKey,
          token: requestToken,
          status: "ready",
          data,
          error: null,
        });
      },
      (cause: unknown) => {
        if (!active) return;
        setResult({
          key: inputKey,
          token: requestToken,
          status: "error",
          data: null,
          error: cause instanceof Error ? cause.message : "No se pudo cargar el resumen de uso.",
        });
      },
    );
    return () => {
      active = false;
    };
  }, [getUsageSummary, inputKey, refreshToken]);

  const refresh = useCallback(() => {
    setRefreshToken((token) => token + 1);
  }, []);

  if (inputKey === null) {
    return {
      status: "error",
      data: null,
      error: "Sin ventana de fechas para consultar el uso.",
      refresh,
    };
  }
  if (result === null || result.key !== inputKey || result.token !== refreshToken) {
    return { status: "loading", data: null, error: null, refresh };
  }
  return {
    status: result.status,
    data: result.data,
    error: result.error,
    refresh,
  };
}
