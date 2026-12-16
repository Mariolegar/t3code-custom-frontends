# @t3tools/agent-metrics

Matemática pura de telemetría para el frontend «Pulso» (`agent-output`). No depende de React, del DOM ni de la conexión: todo el estado entra por argumentos y los relojes se inyectan explícitamente. Los tests son deterministas y no usan red.

```sh
vp test run --config ../../vite.config.ts --dir .   # desde packages/agent-metrics
vp run typecheck                                    # typecheck del paquete
```

## `estimateTokens(text, hint?)`

Estimación **local y heurística** del número de tokens de un texto. El resultado es siempre un estimado (`estimated: true`), no un contador del proveedor. Sirve para streaming y gráficas en vivo.

`estimateTokens` devuelve un entero no negativo; `estimateTokensDetailed` devuelve además `rawTokens`, `characters`, `family`, `familyFactor` y `calibrationFactor`.

Heurística base, por segmento Unicode:

| Segmento                                        | Coste                      |
| ----------------------------------------------- | -------------------------- |
| Ideograma CJK (Han, Hiragana, Katakana, Hangul) | 1 tok por carácter         |
| Emoji (`Extended_Pictographic`)                 | 1 tok por code point       |
| Palabra (`\p{L}[\p{L}\p{N}_]*`) o número        | `max(0.5, caracteres / 4)` |
| Puntuación o símbolo                            | 0.8 tok por carácter       |
| Espacios y tabs                                 | 0.05 tok por carácter      |
| Saltos de línea (`\r`, `\n`)                    | 0.5 tok por carácter       |
| Otros caracteres                                | 0.5 tok                    |

El texto vacío da `0`. Un texto no vacío nunca redondea a menos de 1. El coste bruto se multiplica por `familyFactor` y por `calibrationFactor`.

Factores por familia (aproximaciones gruesas, no tokenizadores):

- `anthropic`: 1.00 (detecta `claude` / `anthropic`)
- `openai`: 1.00 (detecta `gpt`, `openai`, `chatgpt`, `codex`, `o1`..`o4`)
- `google`: 1.05 (detecta `gemini`, `google`, `gemma`, `vertex`)
- `other`: 1.03
- `unknown`: 1.00

La familia se infiere de `hint.family`, o buscando en `model`, `modelKey` y `providerInstanceId`. Se puede forzar `family` o pasar `calibrationFactor` (se limita a `[0.25, 4]`; valores inválidos caen a `1`).

Calibración con uso real: cuando llega un contador del proveedor, `computeCalibrationFactor(estimated, actual)` devuelve `actual / estimated` (o `null` si `estimated <= 0`), y `blendCalibrationFactor(previous, estimated, actual, alpha = 0.2)` actualiza el factor con EMA:

```ts
next = clamp(previous * (1 - alpha) + (actual / estimated) * alpha, 0.25, 4);
```

## `createMeterTracker(opts?)` — motor del medidor «Agent output»

Tracker puro con ventana móvil configurable y series por modelo. Reloj inyectado en milisegundos epoch: no lee `Date.now()`.

Opciones:

- `windowSec` (60), `bucketMs` (250), `decayTauSec` (2.5), `quietSec` (3).
- `estimateHint` para la estimación de tokens.
- `windowSec * 1000` debe ser múltiplo entero de `bucketMs` (por defecto 240 buckets de 250 ms = 60 s).

API:

```ts
const tracker = createMeterTracker({ windowSec: 60, bucketMs: 250, decayTauSec: 2.5 });
const estimated = tracker.ingestTextDelta({ modelKey, text, at, label?, family?, hint? });
const measured = tracker.ingestTokenDelta({
  modelKey,
  tokens,
  at,
  source: "turn_token_usage", // opcional, etiqueta de origen
  quality: "measured",        // por defecto "measured"; admite "estimated"
});
const snap = tracker.tick(now);      // poda buckets fuera de ventana y devuelve snapshot
const readOnly = tracker.snapshot(now);
tracker.reset();                     // vaciar al cambiar de hilo
```

Cada serie acumula el texto pendiente y estima la diferencia de tokens acumulada con valores fraccionales: no redondea ni fuerza mínimo 1 por fragmento, así que partir un texto en trozos de 1-2 caracteres o en espacios da el mismo total que el texto completo. La API devuelve y almacena esos valores fraccionales (la UI puede redondear al mostrar). Cada delta de texto se marca como calidad `estimated` y suma su diferencia al bucket `floor(at / bucketMs)`. Los buckets fuera de la ventana se descartan en `tick` y también en `snapshot`. `snapshot` no altera las métricas y poda la caché de buckets.

Modelo visual (spec de Pulso):

- Bruto del bucket: `measuredRate = tokens / (bucketMs / 1000)`.
- Ataque/decaimiento por serie y por paso de bucket `dt = bucketMs / 1000`:
  `decayed = previous * exp(-dt / decayTauSec)`, `rate = max(decayed, measuredRate)`.
  Un bucket con tokens ataca de inmediato; sin tokens la curva decae con `τ = decayTauSec`.
- Si pasaron más de `quietSec` desde el último evento, la tasa mostrada se fija en `0` (línea base).
- Los puntos tienen `t = bucketIndex * bucketMs` (inicio del bucket), `rate` (mostrado suavizado) y `measuredRate` (bruto).

Cada modelo en `snapshot(now)` devuelve:

`{ modelKey, label?, family, currentTokPerSec, peakTokPerSec, peakMeasuredTokPerSec, peakAt, tokensInWindow, points, lastEventAt, lastSource, quality, estimated }`.

Calidad: cada serie, cada punto (`points[i].quality`) y el snapshot global exponen `quality` (alias `kind`) con `"estimated" | "measured" | "mixed"`; `estimated` queda `false` solo cuando todo es medido. Los deltas de `ingestTextDelta` son siempre **estimados** (heurística local). `ingestTokenDelta` sirve para contadores reales del proveedor (`quality: "measured"` por defecto).

Calibración con `TurnTokenUsage`: cuando termina un turno, usar `turnUsageTokens(usage)` (suma `inputTokens`, `outputTokens` y `otherUsage`) para introducir el consumo real con `ingestTokenDelta`, y `calibrateFromTurnUsage(factorAnterior, estimatedOutputTokens, usage, { alpha, includeOther })` para actualizar el `calibrationFactor` (EMA con `blendCalibrationFactor`) que luego se pasa en `estimateHint`/`hint`. Por defecto calibra contra `usage.outputTokens` (texto generado por el agente principal); con `includeOther: true` suma `otherUsage.outputTokens`.

Totales globales: `totalTokensWindow`, `totalCurrentTokPerSec`, `totalPeakTokPerSec`, `totalPeakAt`, `totalPoints` (suma por bucket de todas las series).

Qué es real y qué es suavizado:

- `tokensInWindow` / `totalTokensWindow`: suma de los buckets dentro de la ventana (estimada o medida según su calidad). No decae ni se suaviza.
- `currentTokPerSec`, `peakTokPerSec`, `rate`: tasa **suavizada** para mostrar (ataque + decaimiento). `currentTokPerSec` además decae dentro del bucket actual si no hay tokens en curso.
- `measuredRate`, `peakMeasuredTokPerSec`: bruto por bucket, sin suavizado, para el tooltip.
- Si una serie solo recibió deltas de texto, `quality` es `"estimated"` y `estimated: true`; la UI debe tratarlo como estimado salvo que la integración use contadores reales del proveedor.

## `summarizeUsage(input, options?)`

Normaliza `ThreadTokenUsageSnapshot` y `TurnTokenUsage` de `@t3tools/contracts` (campos opcionales; se aceptan ambos) a un resumen de composición, caché, costo y contexto.

Supuestos alineados con el contrato:

- `inputTokens` incluye lecturas y escrituras de caché (`cachedInputTokens`, `cacheCreationTokens`). `uncachedInput = max(0, inputTokens - cacheRead - cacheWrite)`. Se puede pasar `inputIncludesCache: false` si el origen reporta input sin caché.
- `reasoningTokens` / `reasoningOutputTokens` es un subconjunto de `outputTokens`; no se suma aparte.
- `inputTokens` ausente con cachés presentes se trata como `cacheRead + cacheWrite`.
- `otherUsage` (`inputTokens`, `outputTokens`, consumo del proveedor más allá del agente principal) se expone como `otherInputTokens`/`otherOutputTokens` y suma en `totalTokens` y en el costo precio-por-token.

Fórmulas:

- `cacheHitRate = cacheRead / (uncachedInput + cacheRead + cacheWrite)` (las escrituras de caché cuentan como miss; fracción 0..1, o `null` sin denominador); `cacheHitRatePct = cacheHitRate * 100`.
- `totalTokens = uncachedInput + cacheRead + cacheWrite + outputTokens + otherInputTokens + otherOutputTokens`.
- Precio (`options.pricing` en USD por millón):
  - `cost = (uncachedInput * input + cacheRead * cacheReadPrice + cacheWrite * cacheWritePrice + outputTokens * outputPrice + otherInputTokens * input + otherOutputTokens * outputPrice) / 1e6`
  - Por defecto `cacheReadPrice = 0.1 * input`, `cacheWritePrice = 1.25 * input`.
  - `cacheSavingsUsd = cacheRead * max(0, input - cacheReadPrice) / 1e6`.
  - `options.cacheSavingsUsd` o `input.cacheSavingsUsd` tienen prioridad (`cacheSavingsSource: "given"`).
  - `input.cost` reportado tiene prioridad sobre el costo calculado (`costSource: "reported"`).
- Contexto: `usedPct = clamp(usedTokens / maxTokens * 100, 0, 100)`. Umbral de compactación: `autoCompactThreshold` si existe; si no, `maxTokens * (1 - compactMarginRatio)` con margen por defecto `0.1`. `compactionNeeded = usedTokens >= umbral`.
- Desconocido se representa con `null`, no con `0`. `usageStatus` se propaga (`"unknown"` si falta).

## `computeToolStats(items, options?)`

Entrada flexible compatible con items de turno de `@t3tools/contracts` (`id`, `type`, `status`, `startedAt`, `completedAt`, `agent`, `title`, timestamps ISO o ms). Se consideran herramientas los tipos de ciclo de vida (`command_execution`, `file_change`, `mcp_tool_call`, `dynamic_tool`, `dynamic_tool_call`, `collab_agent_tool_call`, `web_search`, `image_view`, `file_search`), cualquier `*_tool_call` / `*_execution`, o items con `tool`/`name`/`toolName`.

- Tipos: incluye `dynamic_tool` del contrato (`toolName` es el nombre; `toolName: null` cae al `type`) además de `dynamic_tool_call` y el resto.
- Nombre: `tool`, `name` o `toolName` si existen; si no, el `type`.
- Estado normalizado a `ok | error | retry | running` (contrato: `completed`→`ok`; `failed/declined/cancelled/interrupted`→`error`; `running/pending/idle/waiting/inProgress`→`running`). `isRetry`, `retry`, `attempts > 1` o status `retry` marcan `retry`/`retried`. Un tool con error y reintentos conserva `status: "error"` y marca `retried: true`, para no perder el conteo de error. Se conserva `rawStatus`.
- Duración: `completedAt - startedAt` si ambos existen. Un item en curso usa `now - startedAt` solo si `options.now` se pasa. `offsetMs` es relativo al primer inicio; `spanMs` es el span total de la línea de tiempo.
- p50/p95: percentiles con interpolación lineal sobre duraciones finalizadas (se excluyen `running`). `percentile` usa la posición `(n - 1) * p`.
- `overlaps`: pares de intervalos con solapamiento real (`overlapMs > 0`).
- `options.windowMs` con `options.now` (o el último timestamp) filtra items cuyo intervalo intersecta `[anchor - windowMs, anchor]`.

Salida: `tools`, `countsByTool`, `byTool` (conteos por estado, duración total, p50/p95 por tool), `statusCounts`, `p50DurationMs`, `p95DurationMs`, `timelineStartMs`, `timelineEndMs`, `spanMs`, `overlaps`.

## `computeStepBreakdown(items, options?)`

Agrupa items tipo `reasoning` (thinking), `assistant_message`/`output`/`proposed_plan` (texto) y tools, incluido `dynamic_tool` (con `toolName` expuesto en el paso). Ignora `user_message`, errores y avisos.

- Tokens: si el item trae `tokens` / `reasoningTokens` / `outputTokens` se marcan `reported`; si no, se estiman con `estimateTokens` sobre `text`/`reasoning` (reasoning), `markdown ?? text` (output, porque `proposed_plan` trae `markdown` en el contrato) o `input` (tool, serializado a JSON si no es string, para no contar la salida de la herramienta) y se marcan `estimated`. `tokenQuality` es `measured`, `estimated` o `mixed`.
- Turno: clave `turnId ?? runId ?? turn-N ?? "current"`. Tokens por turno = suma de pasos; `reasoningRatio = reasoning / (reasoning + output)` (`null` si es 0).
- Duraciones: `completedAt - startedAt`; un paso sin completar usa `now - startedAt` si `options.now` existe. Turno: desde el envío (`options.turnStarts[turnId]`, `turnStartedAt` del item, o `user_message.startedAt`) o el primer inicio, hasta el último fin.
- TTFT: prioridad a `options.ttftByTurn[turnId]` o `item.ttftMs` (`reported`); luego un timestamp explícito de primer token (`options.firstTokenAtByTurn[turnId]` o `item.firstTokenAt`) menos el inicio del turno (`measured`); si solo se infiere del primer `startedAt` de reasoning/output/tool, se marca `estimated`. Sin timestamps queda `null` (la UI muestra `—`). p50/p95 sobre TTFT de turnos con dato.

Salida: `steps`, `turns`, `totals`, `durations` (por tipo y total), `ttft { p50Ms, p95Ms, sampleCount }`, `tokenQuality`.

## `computeErrorSummary(items)`

Filtra items `type`/`kind` `error` o `retry` (o con campo `error`).

- Un item `error` genera evento `error`. Si trae `retry` no nulo (como `OrchestrationV2ProviderRetry` del contrato; `retry: null` no genera nada) genera además un evento `retry` con `attempt`, `maxAttempts`, `retryDelayMs` y `nextRetryAtMs = at + retryDelayMs`.
- Campos desde `failure` (`class`, `message`, `code`, `retryable`, `resetAt`) con fallbacks a `error`, `message`, `code`, `title`, `agent`, `provider`.
- `atMs` usa el primer timestamp disponible (`startedAt`, `completedAt`, `updatedAt`).
- `byClass`, `byCode`, `byAgent` cuentan solo eventos de error (valores nulos como `"unknown"`). `totalRetries` cuenta eventos `retry`.

Salida: `events` (cronológico, estables por orden de entrada), contadores totales, `byClass`, `byCode`, `byAgent`, `maxAttempt`, `lastErrorAtMs`, `lastRetryAtMs`.
