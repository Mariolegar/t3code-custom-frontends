# Primitivas de gráficas — Pulso

Componentes React + SVG hechos a mano para `frontends/agent-output`. Sin librerías de
gráficas ni dependencias nuevas. Todos aceptan `className`, reenvían atributos `aria-*` al
elemento raíz y usan los tokens CSS de Pulso con fallback (`--surface`, `--line`,
`--text`, `--text-2`, `--text-3`, `--accent`, `--amber`, `--red`).

## `chartMath.ts`

Helpers puros, sin React:

- `niceScale(dataMax, currentMax?, options?)`: escala agradable `1/2/5 × 10ⁿ` con 2–4
  marcas e histéresis (por defecto no reescala si el nuevo tope difiere ≤20 %).
- `timeTicks(nowMs, windowMs, stepMs?)`: marcas `-60s … -15s, ahora` con posición 0–1.
- `normalizeSeries(points, { windowMs?, nowMs? })`: recorta a la ventana, ordena, deduplica,
  descarta valores no finitos y nunca rellena huecos con ceros.
- `monotonePath`, `linePath`, `buildAreaPath`: interpolación cúbica monótona (sin overshoot)
  y área cerrada contra la línea base.
- `formatCompact` (`2.4K`, `1.2M`), `formatDurationMs` (`340ms`, `1.2s`, `2m 05s`).
- `familyColor` / `familyGlyph`: Anthropic cian `#4DD6E8` (círculo), OpenAI blanco `#F2F5F7`
  (cuadrado), Google/otros violeta `#A78BFA` (rombo), fallback ámbar `#F5A524` (triángulo).
- `placeBadges`: resuelve colisiones verticales de badges con separación mínima.

## `TimeSeriesChart`

Multi-serie con ventana deslizante (60 s por defecto), ataque/decaimiento ya en los datos,
rejilla sutil, ejes mínimos, relleno degradado opcional, punto final estático y badge con
glifo + nombre + cifra actual anclado al final de cada curva. Mide el contenedor con
`ResizeObserver` y dibuja en un `viewBox` 1:1. No usa transiciones CSS sobre paths ni
animaciones continuas; con `prefers-reduced-motion` el render es igualmente discreto.

| Prop           | Tipo                                                       | Default                       |
| -------------- | ---------------------------------------------------------- | ----------------------------- |
| `series`       | `Array<{ id, label, family, color?, points, estimated? }>` | —                             |
| `windowMs`     | `number`                                                   | `60000`                       |
| `height`       | `number`                                                   | `280`                         |
| `yLabel`       | `string`                                                   | —                             |
| `showGrid`     | `boolean`                                                  | `true`                        |
| `showEndBadge` | `boolean`                                                  | `true`                        |
| `emptyLabel`   | `string`                                                   | `"Sin datos en esta ventana"` |
| `showArea`     | `boolean`                                                  | `true`                        |
| `nowMs`        | `number`                                                   | último `t` de las series      |

`points` es `{ t: number; rate: number }[]` (`t` en ms epoch, `rate` en tok/s). Si el
buffer en vivo no incluye el bucket actual, pasá `nowMs` para que la ventana avance sin
depender del último evento.
`role="img"` con resumen accesible de valores actuales y pico.

## `Sparkline`

Mini serie para tarjetas. Acepta `points` (con `windowMs`/`nowMs` opcionales) o `values`.
Props: `points?`, `values?`, `windowMs?`, `nowMs?`, `height` (32), `color?`, `family?`,
`showArea` (true), `strokeWidth` (1.5). `role="img"` con resumen accesible.

## `Gauge`

Barra segmentada para porcentaje de contexto o cuota. Props: `value`, `max`, `thresholds?`,
`label?`, `height?` (10), `segments?` (24). `thresholds` son porcentajes 0–100 (también
acepta fracciones 0–1): cruzar el primero pinta ámbar y el segundo rojo, con marcas
verticales. `role="meter"` con `aria-valuemin/max/now/valuetext`. La transición de ancho se
desactiva con `prefers-reduced-motion: reduce`.

## `WaterfallBar`

Fila horizontal para duración de herramientas. Props: `label`, `offsetMs`, `durationMs`,
`spanMs?` (60000), `color?`, `status?` (`"ok" | "error" | "retry" | "running"`),
`showDuration?` (true). Error en rojo, reintento ámbar rayado con borde discontinuo, en
curso en acento; glifo + texto accesible de estado. Transición de ancho desactivada con
`prefers-reduced-motion: reduce`.

## `fixtures.ts` (DEMO)

Series de ejemplo **demo** para tests y preview, sin datos reales: 240 buckets de 250 ms,
picos con ataque inmediato y decaimiento `τ = 2.5 s` para Anthropic, OpenAI y Google.
`createDemoSeries(nowMs?)` es determinista; `DEMO_SERIES` usa `DEMO_NOW` y `DEMO_WINDOW_MS`.

```tsx
import { TimeSeriesChart } from "./charts/TimeSeriesChart";
import { DEMO_NOW, DEMO_WINDOW_MS, createDemoSeries } from "./charts/fixtures";

const series = createDemoSeries(DEMO_NOW);

<TimeSeriesChart
  series={series}
  windowMs={DEMO_WINDOW_MS}
  nowMs={DEMO_NOW}
  height={280}
  yLabel="tok/s"
  showGrid
  showEndBadge
/>;
```
