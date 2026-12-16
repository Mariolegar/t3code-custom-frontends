# Frontends custom de T3 Code

Este fork guarda los frontends custom que cargamos en T3 Code de escritorio con **View → Use Custom Frontend…** (en Windows, tocar **Alt** para ver el menú). Guía oficial: [docs/user/custom-frontends.md](docs/user/custom-frontends.md).

## Monorepo de frontends

Además de los parches legacy a `apps/web`, el fork es un monorepo de frontends propios:
cada frontend nuevo se construye desde cero en `frontends/<nombre>` como app Vite + React
independiente, con su propio `dist` (sin imports desde `apps/web` ni reutilizar su código).
El workspace de pnpm incluye `frontends/*`.

- **Build y carga**: `cd frontends/<nombre> && vp build` genera `frontends/<nombre>/dist`;
  con `vp build --watch` se reconstruye al guardar. Se carga en T3 Code de escritorio con
  **View → Use Custom Frontend…** eligiendo esa carpeta (ruta absoluta) o arrastrando/pegando
  su ruta; la app recarga al cambiar el build. El servidor de `vp dev` **no** sirve para
  cargar en el escritorio: el plugin Vite de T3 que firma el frontend para el escritorio solo
  existe en `apps/web`, así que el scaffold no se considera confiable por esa vía. `vp dev`
  queda solo como preview en navegador.
- **Relación con ramas**:
  - `frontend/<nombre>` (legacy) sigue siendo un parche a `apps/web` que entra a `prod`
    mediante `frontends.txt`.
  - `frontends/<nombre>` es una app propia dentro del repo; sus cambios se integran en
    `prod` como código del monorepo y no se listan en `frontends.txt` (ese archivo es solo
    para las ramas legacy `frontend/*`). El build resultante se carga desde `dist`.
  - Los `frontends/*` del monorepo conviven con `prod`: al rehacer `prod` sobre una versión
    nueva de upstream hay que conservar sus commits (merge o cherry-pick de la rama que los
    contiene); un `git checkout -B prod v<nueva>` seco los descartaría.
- **Requisitos del frontend**:
  - `index.html` en la raíz del build y assets con rutas absolutas al origen (`/assets/...`).
  - Hash routing para conservar estado/hilo al recargar.
  - No definir `VITE_HTTP_URL` ni `VITE_WS_URL`: el puente de escritorio aporta el backend.
  - Sin imports de `apps/web`; dependencias desde el catálogo de `pnpm-workspace.yaml`.
- **Primer frontend**: `agent-output` (producto **Pulso**), dashboard oscuro de telemetría
  de agentes. Ver [`frontends/agent-output/README.md`](frontends/agent-output/README.md).

## Ramas

| Ref                 | Qué es                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`              | Espejo de `pingdotgg/t3code`. No se commitea aquí; solo se sincroniza.                                                                                  |
| `v<versión>`        | Tags de upstream. Cada versión de T3 Code tiene el suyo, por ejemplo `v0.1.16-nightly.20261209.5980`.                                                   |
| `frontend/<nombre>` | Una modificación por rama, basada en el tag de la versión instalada.                                                                                    |
| `prod`              | Tag de la versión instalada + este documento + las `frontend/*` listadas en [`frontends.txt`](frontends.txt). Es lo que carga la app. Rama por defecto. |
| `prod/v<versión>`   | Tag de cada build de `prod` que usamos, para saber sobre qué versión de T3 Code iba.                                                                    |

Una modificación entra a `prod` cuando se agrega su rama a `frontends.txt`. Para sacarla se borra la línea y se rehace `prod`.

## Cargar `prod`

```sh
vp i
cd apps/web
vp build --watch
```

Elegir `apps/web/dist` (ruta absoluta) en **View → Use Custom Frontend…** y confirmar con **Trust and Use**. La app recarga sola cada vez que cambia el build.

Para editar en vivo: `vp run dev:web` en la raíz y pegar la **Local URL** en el mismo menú.

## Updates de T3 Code

La elección del frontend se guarda en los ajustes del escritorio, por dispositivo. Un update no la borra. El update sí cambia el puente y el servidor que usa nuestro frontend, así que `prod` se rehace sobre la versión nueva:

1. Copiar la versión de **About T3 Code**.
2. `git fetch upstream --tags`
3. Por cada rama en `frontends.txt`: `git rebase --onto v<nueva> v<anterior> frontend/<nombre>`, resolver conflictos, `vp run typecheck`.
4. `git checkout -B prod v<nueva>`, cherry-pick del commit de docs, reincorporar los commits de `frontends/*` del monorepo (merge o cherry-pick; no descartarlos) y `git merge --no-ff` de cada rama de la lista.
5. `vp i`, `vp run typecheck`, `cd apps/web && vp build`.
6. `git tag prod/v<nueva>` y push de `prod` (forzado), las ramas y el tag.

Si una rama no conviene llevarla a la versión nueva, se quita de `frontends.txt` y se queda en su tag anterior.

Salidas: **View → Restore Bundled Frontend**, o **Use bundled frontend** en la página de error. Si la ruta guardada falta al arrancar, la app abre con la interfaz incluida y conserva la ruta en el menú.

## Reglas para el código

- `index.html` en la raíz del build y assets con rutas absolutas al origen (`/assets/app.js`).
- Conservar el hash routing.
- No definir `VITE_HTTP_URL` ni `VITE_WS_URL`.
- Antes de llamar un método nuevo del puente de escritorio, confirmar que la versión instalada lo tenga.
- El frontend corre con permisos del escritorio: solo código revisado.
