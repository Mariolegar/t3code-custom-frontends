# Frontends propios

Índice de los frontends del monorepo que se cargan en T3 Code de escritorio con
**View → Use Custom Frontend…**. Cada uno es una app Vite + React independiente en
`frontends/<nombre>`, con su propio `dist`. Contexto completo en
[`../CUSTOM_FRONTENDS.md`](../CUSTOM_FRONTENDS.md).

## Frontends

| Nombre         | Producto | Carpeta                          | Estado            |
| -------------- | -------- | -------------------------------- | ----------------- |
| `agent-output` | Pulso    | [`agent-output/`](agent-output/) | Esqueleto inicial |

## Convenciones para un frontend nuevo

1. Crear `frontends/<nombre>/` con `package.json` (`private: true`, nombre
   `@t3tools/frontend-<nombre>`, scripts `dev`, `build`, `typecheck`), `tsconfig.json`,
   `vite.config.ts`, `index.html` en la raíz y `src/`.
2. Usar `react`, `react-dom`, `@types/react`, `@types/react-dom`, `vite` y `vite-plus`
   desde el catálogo de `pnpm-workspace.yaml` (`"catalog:"`). No inventar versiones.
3. En `vite.config.ts`: `base: "/"`, salida en `dist`, sin proxy ni URLs de backend
   inyectadas. No definir `VITE_HTTP_URL` ni `VITE_WS_URL`.
4. `index.html` debe incluir `<div id="root">` y el script de entrada; el build debe dejar
   `index.html` en la raíz de `dist` y referenciar `/assets/...` con ruta absoluta.
5. Usar hash routing (`#/...`) para que recargar en el escritorio no pierda el estado.
6. No importar código de `apps/web`; si algo es compartido entre frontends, va en un
   paquete propio o en `frontends/` como dependencia explícita.
7. Tras crear el workspace, correr `vp i` en la raíz para enlazarlo. `frontends/*/dist`
   está ignorado por git.
8. Documentar cada frontend en su `frontends/<nombre>/README.md` (qué es, cómo se
   construye y cómo se carga).

## Build y carga

```sh
vp i
cd frontends/<nombre>
vp build                   # genera frontends/<nombre>/dist
# o para reconstruir al guardar:
vp build --watch
```

En el escritorio: **View → Use Custom Frontend…** → elegir
`frontends/<nombre>/dist` (ruta absoluta) → **Trust and Use**.

`vp dev` sirve solo como preview en el navegador: el plugin Vite de T3 que firma el
frontend para el escritorio vive en `apps/web` y este scaffold no lo incluye, así que la
Local URL de `vp dev` no se puede cargar como frontend de escritorio.
