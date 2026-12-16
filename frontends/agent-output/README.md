# Pulso — Agent Output (`frontends/agent-output`)

Frontend propio de T3 Code para visualizar la salida y telemetría de agentes en tiempo
real (dashboard oscuro de instrumento, no panel de widgets). Se construye desde cero con
Vite + React, sin reutilizar `apps/web`. La spec de diseño vive en la rama
`swarm/ux-spec` (`docs/frontends/agent-output.md`).

Nombre del paquete: `@t3tools/frontend-agent-output`.

## Estado actual

Esqueleto inicial: placeholder oscuro con marca `pulso` y estado «sin conexión».
El `package.json` ya declara como dependencias del workspace `@t3tools/agent-metrics`,
`@t3tools/contracts` y `@t3tools/frontend-kit`, pero la UI todavía no las usa ni hay
puente de escritorio ni router.

## Construir

```sh
vp i                       # en la raíz del repo, si es la primera vez
cd frontends/agent-output
vp build                   # salida en frontends/agent-output/dist
vp run typecheck           # o: vp run --filter @t3tools/frontend-agent-output typecheck
```

El build deja `dist/index.html` en la raíz y assets con rutas absolutas (`/assets/...`).

## Desarrollar

```sh
cd frontends/agent-output
vp dev
```

Pegar la **Local URL** en **View → Use Custom Frontend…**.

## Cargar en T3 Code desktop

1. Construir (`vp build`) o dejar corriendo `vp build --watch`.
2. **View → Use Custom Frontend…** (en Windows/Linux, tocar **Alt** para el menú).
3. Elegir la carpeta absoluta `frontends/agent-output/dist` y confirmar **Trust and Use**.

Requisitos que cumple: `index.html` en la raíz, assets absolutos `/assets/...`, hash
routing, y sin `VITE_HTTP_URL` ni `VITE_WS_URL`. Para volver: **View → Restore Bundled
Frontend**.
