# Spec de diseño — `agent-output`

> Producto: **Pulso**. Frontend propio en `frontends/agent-output` (Vite + React desde cero,
> sin reutilizar `apps/web`). Dashboard oscuro de telemetría de agentes para T3 Code desktop.

## 1. Concepto, nombre y personalidad

**«Pulso»: un osciloscopio editorial.** Instrumento de precisión, no panel de tarjetas.
La lectura principal es una curva viva sobre grafito; el resto de paneles son notas al
margen densas y sobrias, separadas por hairlines, no por sombras.

Personalidad: fría, técnica, de alta señal. Cero degradados decorativos, cero
glassmorphism, cero morado de marca. Lo que sea dato medido se ve sólido; lo estimado se
ve punteado o con `~`. Nada parpadea para llamar la atención.

### Paleta

| Token          | Hex       | Uso                                      |
| -------------- | --------- | ---------------------------------------- |
| `--bg`         | `#0B0D10` | fondo de app                             |
| `--surface`    | `#12161B` | paneles                                  |
| `--surface-2`  | `#181D24` | filas hover, cabeceras sticky            |
| `--line`       | `#252C35` | bordes 1px, rejilla principal            |
| `--line-soft`  | `#1B2129` | separadores internos, rejilla secundaria |
| `--text`       | `#E8EDF2` | texto principal                          |
| `--text-2`     | `#A7B2BE` | texto secundario, unidades               |
| `--text-3`     | `#74808D` | metadatos ≥12px solo sobre `--surface`   |
| `--accent`     | `#4DD6E8` | foco, selección, serie Anthropic         |
| `--accent-ink` | `#062128` | texto sobre acento                       |
| `--openai`     | `#F2F5F7` | serie OpenAI                             |
| `--amber`      | `#F5A524` | advertencia, estimado, cuota alta        |
| `--violet`     | `#A78BFA` | serie Google/otros                       |
| `--green`      | `#3DDC97` | ok, cache hit alto                       |
| `--red`        | `#FF5D6C` | error, cuota agotada                     |

Familias de modelo: Anthropic cian `#4DD6E8`, OpenAI blanco `#F2F5F7`, Google/otros
violeta `#A78BFA`, fallback ámbar `#F5A524`.
El color **nunca** es el único codificador: siempre va acompañado de glifo + nombre.
Glifos monocromos propios (formas geométricas simples, no logos oficiales dibujados a mano).

### Tipografía

- UI: `system-ui, -apple-system, "Segoe UI", sans-serif`.
  Cuerpo 13px, etiquetas 12px, rótulos 11px mayúsculas con `letter-spacing:.06em`.
- Cifras: `ui-monospace, "SF Mono", "Cascadia Mono", monospace` con
  `font-variant-numeric: tabular-nums`.
  Cifras héroe 40/56px, peso 600, tracking `-0.02em`.
  Unidades al 55% del tamaño y color `--text-2`.
- Escala: 11 / 12 / 13 / 15 / 20 / 28 / 40 / 56 px. Interlineado 1.35 en texto, 1.1 en cifras.

### Espaciado, radios, bordes

- Base 4px: 4, 8, 12, 16, 20, 24, 32, 40.
- Radios: 4 (chips), 8 (botones/inputs), 10 (paneles), 999 (pills).
- Bordes: 1px `--line`; foco 2px `--accent` con offset 2px.
- Sin sombras salvo popovers (`0 8px 24px #0008`).
- Densidad: filas de 32px, paneles con padding 16px, gap de grid 12px.
- Ancho máximo 1440px centrado; fondo `--bg` a los lados.

## 2. Layout e IA

```
┌ rail(56) ┬ topbar(56): pulso · [StatusPill] · [Selector de hilo ▾] · [60s] [⏸] ┐
│  Ahora   │ ┌ HERO: Agent output ─────────────── 2.4K tok in 60s ────────────┐  │
│  Flujo   │ │  [MetricStat ×4]        [SparkChart por modelo + badges]       │  │
│  Costos  │ └────────────────────────────────────────────────────────────────┘  │
│  ⚙       │ ┌ Contexto ─────┐ ┌ Costo y caché ─┐ ┌ Errores / cuotas ────────┐  │
│          │ ┌ Waterfall de herramientas ───────┐ ┌ Steps: thinking vs output ┐  │
└──────────┴──────────────────────────────────────────────────────────────────────┘
```

- **Rail izquierdo fijo (56px)** con 3 tabs icono + tooltip:
  - **Ahora**: héroe, contexto, errores/cuotas.
  - **Flujo**: waterfall de herramientas, desglose de steps.
  - **Costos**: costo y caché, cuotas y proyección.
    No es un dashboard de widgets: cada tab es una vista de instrumento.
    Atajos `1/2/3`; estado en hash `#/now`, `#/flow`, `#/costs` y `#/now?thread=<id>`
    para restaurar hilo al recargar.
- **Topbar**: marca `pulso` en mono minúsculas; `StatusPill` de conexión
  (`live` / `reconectando` / `offline`); selector de hilo (combobox con búsqueda, muestra
  título + proyecto + modelo activo); ventana fija `60 s`; botón pausar/reanudar (`Espacio`).
  En móvil el selector pasa a una segunda fila.
- **Héroe «Agent output»**: rótulo a la izquierda, total grande `2.4K tok in 60s` a la
  derecha en mono; ancho reservado con `ch` para que no salte el layout al actualizar.
  Fila de `MetricStat`:
  1. **tok/s ahora** — suma de series visibles.
  2. **pico 60 s** — tok/s y hace cuántos segundos.
  3. **TTFT p50 / p95** — ms, desde el envío del turno hasta el primer token.
  4. **costo/min** — con `~` si es estimado.
     Debajo, gráfica de 280px de alto ocupando el ancho del panel.
- **Grid de paneles** (12 columnas; filas 7/5 y 5/7):
  1. **Contexto y compactación** — `ContextGauge`: barra segmentada por ventana
     (usado / libre / margen de compactación) + tokens de sistema, tools e historial.
     Marca de compactaciones en las últimas 24 h y hora estimada de la próxima.
  2. **Costo y caché** — `CostTicker`: costo acumulado del hilo, costo/min, proyección
     por hora; split input/output/cache-read/cache-write y tasa de acierto de caché.
  3. **Waterfall de herramientas** — `WaterfallRow` por invocación (nombre, duración,
     estado, offset relativo); muestra solapamientos reales y marca de reintento.
     Ventana por defecto: último turno o últimos 60 s (conmutador).
  4. **Steps: thinking vs output** — barras apiladas por step/turno
     (thinking, texto, tool calls), con ratio y totales; conmuta tokens ↔ duración.
  5. **Errores, reintentos y cuotas** — lista cronológica de errores/reintentos con
     código y agente; `QuotaBar` por proveedor (5 h/semanal si existe) con umbral
     ámbar ≥80 %, rojo ≥95 %.
- **Microcopy**: verbos en infinitivo/imperativo neutro («Elegí un hilo», «Reintentar»);
  estados con sustantivo + causa cuando se conoce («Sin conexión — mostrando últimos datos»).

## 3. Especificación del gráfico (`SparkChart`)

### Modelo de datos

```ts
type Sample = {
  t: number; // ms epoch
  modelId: string;
  tokPerSec: number;
  kind: "measured" | "estimated";
};
```

- Buffer circular por modelo con **240 buckets de 250 ms = 60 s**.
  Cada evento de stream incrementa `tokens` del bucket; bruto = `tokens / 0.25`.
- **Ataque y decaimiento**: al subir, la curva sigue el valor bruto en 1 bucket (ataque
  casi instantáneo); al bajar, multiplica por `exp(-dt/τ)` con `τ = 2,5 s` por modelo.
  Esto da picos pronunciados que suben de golpe y decaen suavemente sin inventar datos.
  El tooltip muestra **medido** (bruto) y **mostrado** (suavizado).
- Sin eventos durante >3 s la serie decae a 0 y queda en línea base.
  Al cambiar de hilo se vacía el buffer; nunca se mezclan hilos.
- **Escala Y adaptativa**: máximo de la ventana redondeado a números agradables
  (1/2/5 × 10ⁿ); 2–4 ticks (p. ej. 50, 200). Histéresis: solo reescala si el nuevo máximo
  difiere >20 % del tope actual, para evitar temblor.
- Eje X: `-60s → ahora`, marcas cada 15 s (`-60s`, `-45s`, `-30s`, `-15s`, `ahora`).
- **Rejilla**: horizontales en ticks Y (1px `--line`), verticales tenues cada 15 s
  (`--line-soft`), línea base más marcada. Etiquetas 11px mono `--text-3`.

### Render

- **SVG hecho a mano**, sin librería de gráficas.
  Justificación: ≤6 series, ~240 puntos, sin zoom/pan; Canvas añadiría DPR, accesibilidad
  y theming sin beneficio. Ejes y etiquetas en HTML absoluto para tipografía nítida.
- Capas: área con `fill` del color de la serie (opacidad .12 arriba → 0 abajo) + línea
  1,75px `stroke-linejoin:round`. Interpolación monótona (nunca overshoot).
  El desplazamiento de la ventana se resuelve recortando datos, no trasladando paths.
- **Animación**: actualización 4 veces/s (250 ms) con rAF y acumulador; nunca transición
  CSS sobre `d`. El suavizado vive en los datos, no en el DOM. La escala Y se interpola
  180 ms solo cuando cambia. Con `prefers-reduced-motion: reduce` no hay interpolación,
  pulsos ni parpadeos: los cambios son discretos. Pausa congela el buffer y muestra los
  últimos 60 s atenuados con chip «Pausado».
- **Leyenda (`ModelLegend`)**: sobre la gráfica, por modelo: glifo + nombre + `267 tok/s`
  en mono + total 60 s. Clic alterna visibilidad (atenúa al 35 %, no toca la escala
  salvo que todas las series ocultas lo requieran).
- **Badges finales**: pill anclada al último punto de cada curva, dentro del plot y con
  clamp a los bordes; glifo + cifra actual. Si dos badges quedan a <22px en vertical se
  empujan en sentidos opuestos y se unen con una línea guía de 1px. En móvil muestran
  solo glifo; si hay >3 series se ocultan y se consulta la leyenda.
- **Estados**:
  - _vacío_ (sin hilo): rejilla vacía + CTA «Elegí un hilo».
  - _en espera_ (hilo listo, sin tokens): línea base punteada, texto centrado
    «Esperando salida…» y chip de estado.
  - _streaming_: curvas + punto vivo estático (sin latido continuo).
  - _pausado_: velo `--surface` al 40 % + chip «Pausado».
  - _sin conexión_: curvas atenuadas, borde punteado y chip «Últimos datos».
  - _parcial_: hueco al inicio de la ventana sin dibujar como cero; se marca la zona
    «sin datos» con trama tenue.

## 4. Componentes y props

Sin librería de gráficas: geometría en `src/lib/chart.ts`. Todos los componentes reciben
`className` y reenvían `aria-*` al elemento raíz.

- **`MetricStat`** — `{ label, value, unit?, delta?, hint?, quality: "measured"|"estimated",
  size?: "sm"|"lg", spark?: number[] }`. Cifra tabular; `quality="estimated"` antepone `~`
  y añade tooltip «valor estimado».
- **`SparkChart`** — `{ series: Series[], windowSec: 60, paused, reducedMotion,
  yTicks?, onToggleSeries, emptyState }`;
  `Series = { modelId, family, label, samples, kind }`.
- **`ModelLegend`** — `{ items: { modelId, label, family, current, total, visible }[],
  onToggle }`.
- **`ContextGauge`** — `{ used, limit, compactMargin, segments: { label, tokens }[],
  lastCompactionAt?, nextCompactionEstimate? }`; `role="meter"`.
- **`WaterfallRow`** — `{ id, tool, agent, startMs, durationMs, status:
  "ok"|"error"|"retry"|"running", offsetMs, spanMs }`.
- **`CostTicker`** — `{ totalUsd, perMinuteUsd, projectedHourUsd?, breakdown:
  { input, output, cacheRead, cacheWrite }, cacheHitRate?, quality }`.
- **`StatusPill`** — `{ status: "live"|"reconnecting"|"offline"|"paused", label?, detail? }`;
  icono + texto, nunca solo color.
- **`Panel`** — `{ title, subtitle?, actions?, quality?, loading, error, empty, children }`;
  marco común y estados.
- **`EstimateBadge`** — `{ kind: "estimated"|"partial"|"measured", reason? }`.
- **`QualityDot`** — `{ kind }`: sólido = medido; medio ámbar = estimado; discontinuo = parcial.
- **`ThreadPicker`** — `{ threads, value, onChange, loading }`.
- **`QuotaBar`** — `{ provider, usedPct, resetsAt, source }`.
- **`StepsBreakdown`** — `{ steps, metric: "tokens"|"ms" }`.
- **`ErrorFeed`** — `{ items }`.

Geometría y formato (`chart.ts`, `format.ts`, `derive.ts`) con tests unitarios:
escalas, ticks agradables, path monótono, colisiones de badges, `2.4K`, ms, USD.

## 5. Estados por panel y honestidad de datos

Comunes a todo panel:

- **Sin hilo**: placeholder + CTA «Elegí un hilo».
- **Cargando**: skeleton con las dimensiones finales, sin spinner central.
- **Sin actividad**: texto honesto («Sin llamadas en esta ventana»), no ceros engañosos.
- **Error**: mensaje corto + «Reintentar»; si había datos, se conservan atenuados con
  marca «desactualizado».
- **Parcial**: se muestra lo recibido con `EstimateBadge kind="partial"` y qué falta.

**Medido vs estimado**:

- _Medido_: contadores reales del stream o de snapshots `usage`/`contextUsage`.
- _Estimado_: derivaciones — tokens por heurística de caracteres, costo sin precio de
  modelo, proyecciones, TTFT si el proveedor no lo reporta, próxima compactación.
- Lo estimado lleva prefijo `~`, `EstimateBadge` y motivo en tooltip.
  Nunca se mezcla en una misma cifra sin marcar. Desconocido se muestra `—`, nunca `0`.

Por panel:

- **Héroe**: sin hilo/vacío según §3; TTFT `—` si no aplica; total 60 s parcial al abrir hilo.
- **Contexto**: sin snapshot → gauge gris con «Esperando uso de contexto»; compactación
  por evento (medida) vs por umbral (estimada).
- **Costo**: sin precio del modelo → `—` + «Precio no configurado»; sin caché informada →
  tasa `—` + «No informado por el proveedor».
- **Waterfall**: herramientas en curso con barra creciendo; sin tools → estado vacío.
- **Steps**: turno sin thinking → solo segmento de output, con leyenda explícita.
- **Errores/cuotas**: sin errores → contador 0 + último reintento; sin cuota →
  «Sin datos de cuota» (no barra en 0 %).

## 6. Responsive y accesibilidad

### Breakpoints

- **1440**: rail 56px; gráfica 280px; grid 7/5 y 5/7; márgenes 24px.
- **1024**: rail se conserva; hero con métricas en 4 columnas compactas; grid 6/6;
  waterfall a ancho completo.
- **390**: rail pasa a **tab bar inferior** (48px + `env(safe-area-inset-bottom)`);
  topbar en dos filas; selector de hilo a ancho completo; héroe con total 28px,
  métricas 2×2, gráfica 200px, badges solo glifo; paneles a 1 columna; waterfall con
  scroll horizontal interno (nunca de página); targets ≥44px.

### Accesibilidad

- Contraste texto ≥4.5:1; `--text-3` solo metadatos ≥12px sobre `--surface` o superior,
  sobre `--bg` usar `--text-2`. Elementos gráficos ≥3:1.
- Foco visible 2px `--accent` offset 2px en todo interactivo; `aria-current` en rail/tabs.
- Gráfica `role="img"` con `aria-label` resumen («Anthropic 212 tok/s, OpenAI 55 tok/s,
  pico 267 tok/s hace 8 s») + botón «Ver como tabla» con filas por segundo.
- Región `aria-live="polite"` solo para el resumen del héroe, con throttle de 5 s
  (no por tick). Cifras abreviadas con `aria-label` expandido
  («dos mil cuatrocientos tokens en 60 segundos»).
- Estado siempre por icono + texto; `prefers-reduced-motion` respetado en gráfica,
  tickers y transiciones; pausa operable por teclado (`Espacio`) y botón etiquetado.

## 7. Archivos propuestos y fuentes de datos

```
frontends/agent-output/
  index.html
  package.json
  vite.config.ts                # rutas de assets al origen; sin VITE_HTTP_URL/VITE_WS_URL
  src/main.tsx
  src/App.tsx                   # hash router propio: #/now, #/flow, #/costs
  src/styles/tokens.css         # variables de §1
  src/styles/base.css
  src/data/types.ts             # Sample, Series, ThreadSummary, UsageSnapshot, ToolCall…
  src/data/bridge.ts            # detección del puente de escritorio
  src/data/threadStream.ts      # suscripción al stream del hilo activo
  src/data/usage.ts             # snapshots contextUsage/usage y cuotas
  src/data/readers.ts           # readers locales (costos, compactaciones, errores)
  src/data/derive.ts            # tokens/s, EMA, pico, TTFT, costo, estimaciones
  src/lib/chart.ts              # escalas, ticks, path monótono, colisiones de badges
  src/lib/format.ts             # 2.4K, ms, USD, porcentajes
  src/hooks/useThreadMetrics.ts
  src/hooks/useReducedMotion.ts
  src/components/Panel.tsx
  src/components/MetricStat.tsx
  src/components/SparkChart.tsx
  src/components/ModelLegend.tsx
  src/components/ContextGauge.tsx
  src/components/WaterfallRow.tsx
  src/components/CostTicker.tsx
  src/components/StatusPill.tsx
  src/components/EstimateBadge.tsx
  src/components/QualityDot.tsx
  src/components/ThreadPicker.tsx
  src/components/QuotaBar.tsx
  src/components/StepsBreakdown.tsx
  src/components/ErrorFeed.tsx
  src/views/NowView.tsx
  src/views/FlowView.tsx
  src/views/CostsView.tsx
  src/lib/chart.test.ts
  src/lib/format.test.ts
  src/lib/derive.test.ts
```

**Alimentación de datos** — el frontend solo asume estas fuentes, aisladas tras
`src/data/*`:

1. Stream del hilo activo: eventos de turno, mensajes, tokens y tool calls.
2. Snapshots `contextUsage` y `usage` para contexto, costo, caché y TTFT.
3. Readers locales expuestos por el puente/desktop: costos, compactaciones, errores,
   reintentos y cuotas por proveedor.

Reglas de integración:

- Un store por hilo con suscripción, buffers de 60 s y derivados memoizados;
  sin backend propio ni estado global pesado.
- Si una fuente falta o falla, su panel cae a «sin datos» sin afectar al resto.
- Los nombres concretos de métodos/endpoints del puente los define el agente de
  investigación técnica; esta UI solo depende de las interfaces de `src/data/types.ts`
  y de `bridge.ts`. La app debe declarar de forma explícita cuándo un dato es estimado.
