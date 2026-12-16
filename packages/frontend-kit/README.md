# @t3tools/frontend-kit

Cliente ligero para frontends custom de T3 Code que se sirven como carpeta estática desde T3 Code de escritorio. Un frontend servido como asset directory no tiene proxy `/api` ni `/ws`: este paquete habla directo con el servidor local del escritorio usando `window.desktopBridge`.

No depende de `@t3tools/client-runtime` ni de onboarding/servicios de Effect. Solo usa `@t3tools/contracts` (constantes, tipos y codecs JSON) y `effect/Schema` para rehidratar los items de stream.

## Por qué existe / protocolo comprobado

- Bootstrap: `window.desktopBridge.getLocalEnvironmentBootstraps()` devuelve el entorno primario con `id === PRIMARY_LOCAL_ENVIRONMENT_ID` (`"primary"`), `httpBaseUrl`, `wsBaseUrl` y `getLocalEnvironmentBearerToken()` (`packages/contracts/src/ipc.ts:383`, `apps/desktop/src/ipc/methods/window.ts:183`).
- Ticket WS: `POST {httpBaseUrl}/api/auth/websocket-ticket/rpc` con `Authorization: Bearer <token>` devuelve `{ ticket, expiresAt }` (`packages/contracts/src/environmentHttp.ts:657`, `apps/server/src/auth/http.ts:492`). Se pide un ticket nuevo en cada conexión/reconexión.
- URL de socket: `{wsBaseUrl}/ws?wsTicket=...&orchestrationProtocol=2&ackWindow=4` (`ORCHESTRATION_PROTOCOL_QUERY_PARAM`/`ORCHESTRATION_PROTOCOL_VERSION` en `packages/contracts/src/environment.ts:15`; `ackWindow` en `apps/server/src/terminal/OutputProtocol.ts`; validado en `apps/server/src/ws.ts:1280`).
- RPC: frames JSON de Effect (`RpcSerialization.layerJson`, `apps/server/src/ws.ts:4818`) con `_tag`:
  - Cliente → servidor: `{"_tag":"Request", id, tag, payload, headers: []}`, `{"_tag":"Ack", requestId}`, `{"_tag":"Interrupt", requestId}`, `{"_tag":"Ping"}`.
  - Servidor → cliente: `{"_tag":"Chunk", requestId, values:[...]}` y `{"_tag":"Exit", requestId, exit:{_tag:"Success", value}|{_tag:"Failure", cause:[...]}}` (`node_modules/effect/src/rpc/RpcMessage.ts`).
- El servidor espera un `Ack` por cada `Chunk` para liberar el latch de streams (`effect/src/rpc/RpcServer.ts:474`). `T3RpcClient` responde `Ack` automáticamente al recibir cada `Chunk` de un request/suscripción activo.
- `subscribeThread` usa `afterSequence` para replay incremental al reconectar; si el servidor no puede replayar manda un snapshot nuevo (`apps/server/src/ws.ts:1396`). `requestCompletionMarker: true` añade un item `{ kind: "synchronized" }` al inicio (`apps/server/src/ws.ts:1491`).
- No existe método WS `getShellSnapshot`; `getShellSnapshot()` abre `orchestration.subscribeShell`, toma el primer item `snapshot` y cancela la suscripción.
- `getUsageSummary()` usa `server.getUsageSummary` (`WS_METHODS.serverGetUsageSummary`, `packages/contracts/src/rpc.ts:681`).

## Exports principales

```ts
// bootstrap.ts
resolvePrimaryLocalBootstrap(bootstraps): PrimaryLocalEnvironment
issueWebSocketTicket({ httpBaseUrl, bearerToken, fetchImpl? }): Promise<WebSocketTicket>
buildWebSocketUrl({ wsBaseUrl, wsTicket }): string
resolveDesktopConnection({ bridge?, fetchImpl? }): Promise<DesktopConnection>
getDesktopBridge(): DesktopBridge | undefined

// protocol.ts
encodeRpcRequest(id, tag, payload, headers?): string
encodeRpcAck(requestId): string
encodeRpcInterrupt(requestId): string
encodeRpcPing(): string
parseRpcFrames(raw): ReadonlyArray<RpcFrame> // tolera arrays, Pong, frames desconocidos y JSON inválido

// rpc-client.ts
createRpcClient(options): T3RpcClient
class T3RpcClient {
  state: RpcConnectionState // idle | connecting | connected | reconnecting | disconnected | closed
  isConnected: boolean
  connect(): Promise<void>
  close(): void
  request<T>(tag: string, payload: unknown): Promise<T>
  subscribe<T>(tag: string, payload: unknown, handlers?: RpcStreamHandlers<T>): RpcSubscription
}

// client.ts
createT3Client(options?): T3Client
interface T3Client {
  state: RpcConnectionState
  isConnected: boolean
  connect(): Promise<void>
  close(): void
  onEvent(listener: (event: T3ClientEvent) => void): () => void
  onStateChange(listener: (state: RpcConnectionState) => void): () => void
  request<T>(tag: string, payload: unknown): Promise<T>
  getUsageSummary(input: UsageSummaryInput): Promise<UsageSummary>
  subscribeShell(options?: ShellSubscribeOptions): T3Subscription
  getShellSnapshot(options?: ShellSubscribeInput): Promise<OrchestrationV2ShellSnapshot>
  subscribeThread(threadId: string, options?: ThreadSubscribeOptions): T3Subscription
}
interface T3Subscription {
  id: number
  cancel(): void
  isActive(): boolean
  resync(afterSequence?: number): void // cancela y reabre sin afterSequence (o con el indicado)
}

// codecs.ts / sequences.ts
decodeThreadStreamItem(value): OrchestrationV2ThreadStreamItem | null
decodeShellStreamItem(value): OrchestrationV2ShellStreamItem | null
decodeUsageSummary(value): UsageSummary | null
threadStreamItemSequenceUpdate(raw) / shellStreamItemSequenceUpdate(raw) / advanceStreamSequence(...)

// errors.ts
FrontendKitError { code }
RpcRemoteError { exit }
```

También reexporta `ORCHESTRATION_V2_WS_METHODS`, `WS_METHODS`, `ORCHESTRATION_PROTOCOL_VERSION`, `PRIMARY_LOCAL_ENVIRONMENT_ID` y los tipos principales de contratos.

### Opciones de `createT3Client`

```ts
interface T3ClientOptions {
  bridge?: DesktopBridge; // por defecto window.desktopBridge
  fetchImpl?: (url, init?) => Promise<Response>;
  createWebSocket?: (url: string) => RpcWebSocketLike; // inyectable para tests
  resolveSocketUrl?: () => string | Promise<string>; // override completo (tests/custom)
  reconnect?: boolean | { initialDelayMs?: number; maxDelayMs?: number; factor?: number };
  pingIntervalMs?: number; // por defecto 5000; 0/negativo desactiva el keepalive
  pingTimeoutMs?: number; // por defecto 15000; sin frames entrantes cierra y reconecta
}
```

- `connect()` resuelve al abrir el primer socket; si falla rechaza con `FrontendKitError` (no reintenta el primer intento). Tras conectar, los cortes se reconectan con backoff exponencial (`initialDelayMs=250`, `factor=2`, `maxDelayMs=10_000`) hasta `close()`.
- Keepalive: cada `pingIntervalMs` envía `Ping`; si pasan `pingTimeoutMs` sin ningún frame entrante (incluido `Pong`) cierra el socket medio-abierto y reconecta. El servidor también manda `Pong` como heartbeat cada 20 s.
- En cada reconexión se vuelve a pedir bearer y ticket (no se reutiliza el ticket anterior) y se re-suscriben automáticamente las suscripciones activas de shell/thread con el `afterSequence` acumulado (snapshot autoritativo o último `sequence` visto). Los snapshots parciales de enriquecimiento (`resolvedRepositoryIdentityRoots`) no mueven el cursor.
- Los handlers `onValue` reciben `OrchestrationV2ThreadStreamItem` / `OrchestrationV2ShellStreamItem` decodificados con los codecs de contratos (fechas como `DateTime.Utc`), listos para `applyThreadStreamItem` de `@t3tools/client-runtime/state/thread-stream`. Si un frame nuevo no valida el schema, se entrega tal cual para no perder actualizaciones.
- `subscribeThread`/`subscribeShell` usan por defecto `requestCompletionMarker: true`. `onExit` se llama si el stream termina del lado servidor o si la conexión se cierra permanentemente (`close()` o sin reconexión), con error `connection_closed`; un corte de socket con reconexión dispara resync sin `onExit`. `subscription.cancel()` envía `Interrupt` y deja de entregar frames.
- `resync()` (en el handle de suscripción) cancela el stream actual y lo reabre sin `afterSequence` (o con el `afterSequence` explícito que se pase). Con `acceptTextDeltas: true`, si un `text-delta` llega con un `offset` inválido para el estado local, llama a `subscription.resync()` para descartar el delta corrupto y obtener un snapshot nuevo; `applyThreadStreamItem` ignora el delta inválido pero no pide resync por sí solo.
- Si `subscribeShell` recibe `{ kind: "snapshot-required" }`, reinicia la suscripción sin `afterSequence` para pedir snapshot completo.
- Frames JSON inválidos o con forma incorrecta emiten `error` con `code: "protocol_error"` y cierran el socket (con reconexión si está activa). Un `Defect` o un `Exit` con causa `Die` emite `rpc_defect` y re-suscribe la suscripción tras reconectar en vez de dejarla muerta.

## Ejemplo de uso

```ts
import { createT3Client } from "@t3tools/frontend-kit";
import {
  applyThreadStreamItem,
  initialThreadStreamState,
  type ThreadStreamState,
} from "@t3tools/client-runtime/state/thread-stream";

const client = createT3Client();

client.onEvent((event) => {
  if (event.type === "state") console.log("T3:", event.state);
  if (event.type === "error") console.error(event.error);
});

await client.connect();

let threadState: ThreadStreamState = initialThreadStreamState;
const threadSub = client.subscribeThread(threadId, {
  acceptTextDeltas: true,
  // acceptBoundedSnapshot: true, acceptDeferredWork: true, ...
  onValue: (item) => {
    threadState = applyThreadStreamItem(threadState, item);
    render(threadState.projection);
  },
  onExit: (exit) => console.warn("thread stream ended", exit),
});

const shellSub = client.subscribeShell({
  requestCompletionMarker: true,
  onValue: (item) => {
    // item.kind: snapshot | synchronized | cursor | project.updated | project.removed
    //          | thread.updated | thread.patched | thread.removed | snapshot-required
    updateShell(item);
  },
});

const snapshot = await client.getShellSnapshot();
const usage = await client.getUsageSummary({
  sinceDay: "2026-01-01",
  untilDay: "2026-01-31",
  timeZone: "UTC",
});
const answer = await client.request<{ sequence: number }>("orchestration.dispatchCommand", command);

// Al desmontar:
threadSub.cancel();
shellSub.cancel();
client.close();
```

## Tests

```sh
vp test run --config ../../vite.config.ts --dir .
vp run typecheck   # o `vp run --filter @t3tools/frontend-kit typecheck`
```

Tests sin red: bootstrap/ticket URL, encoding/parsing de frames, request/respuesta, Ack de chunks, renovación de ticket + backoff + resync `afterSequence` y cancelación con `Interrupt`.
