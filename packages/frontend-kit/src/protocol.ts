export type RpcRequestId = string | number;

export interface RpcRequestFrame {
  readonly _tag: "Request";
  readonly id: RpcRequestId;
  readonly tag: string;
  readonly payload: unknown;
  readonly headers: ReadonlyArray<readonly [string, string]>;
  readonly isNotification?: true;
  readonly discard?: true;
}

export interface RpcAckFrame {
  readonly _tag: "Ack";
  readonly requestId: RpcRequestId;
}

export interface RpcInterruptFrame {
  readonly _tag: "Interrupt";
  readonly requestId: RpcRequestId;
}

export interface RpcPingFrame {
  readonly _tag: "Ping";
}

export interface RpcPongFrame {
  readonly _tag: "Pong";
}

export interface RpcChunkFrame {
  readonly _tag: "Chunk";
  readonly requestId: RpcRequestId;
  readonly values: ReadonlyArray<unknown>;
}

export type RpcFailureCause =
  | { readonly _tag: "Fail"; readonly error: unknown }
  | { readonly _tag: "Die"; readonly defect: unknown }
  | { readonly _tag: "Interrupt"; readonly fiberId?: number | null };

export type RpcExit<A = unknown> =
  | { readonly _tag: "Success"; readonly value: A }
  | { readonly _tag: "Failure"; readonly cause: ReadonlyArray<RpcFailureCause> };

export interface RpcExitFrame {
  readonly _tag: "Exit";
  readonly requestId: RpcRequestId;
  readonly exit: RpcExit;
}

export interface RpcDefectFrame {
  readonly _tag: "Defect";
  readonly defect: unknown;
}

export type RpcClientFrame = RpcRequestFrame | RpcAckFrame | RpcInterruptFrame | RpcPingFrame;

export type RpcFrame =
  | RpcRequestFrame
  | RpcAckFrame
  | RpcInterruptFrame
  | RpcPingFrame
  | RpcPongFrame
  | RpcChunkFrame
  | RpcExitFrame
  | RpcDefectFrame;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isRpcRequestId = (value: unknown): value is RpcRequestId =>
  typeof value === "string" || (typeof value === "number" && Number.isFinite(value));

function parseHeaders(value: unknown): ReadonlyArray<readonly [string, string]> {
  if (!Array.isArray(value)) return [];
  const headers: Array<readonly [string, string]> = [];
  for (const entry of value) {
    if (
      Array.isArray(entry) &&
      entry.length === 2 &&
      typeof entry[0] === "string" &&
      typeof entry[1] === "string"
    ) {
      headers.push([entry[0], entry[1]]);
    }
  }
  return headers;
}

function parseFailureCause(value: unknown): RpcFailureCause | null {
  if (!isRecord(value)) return null;
  switch (value._tag) {
    case "Fail":
      return { _tag: "Fail", error: value.error };
    case "Die":
      return { _tag: "Die", defect: value.defect };
    case "Interrupt":
      return typeof value.fiberId === "number" || value.fiberId === null
        ? { _tag: "Interrupt", fiberId: value.fiberId }
        : { _tag: "Interrupt" };
    default:
      return null;
  }
}

function parseExit(value: unknown): RpcExit | null {
  if (!isRecord(value)) return null;
  if (value._tag === "Success") {
    return { _tag: "Success", value: value.value };
  }
  if (value._tag === "Failure") {
    const rawCause = value.cause;
    if (rawCause !== undefined && !Array.isArray(rawCause)) return null;
    const cause: RpcFailureCause[] = [];
    for (const entry of rawCause ?? []) {
      const parsed = parseFailureCause(entry);
      if (parsed !== null) cause.push(parsed);
    }
    return { _tag: "Failure", cause };
  }
  return null;
}

function parseFrame(value: unknown): RpcFrame | null {
  if (!isRecord(value)) return null;
  switch (value._tag) {
    case "Request": {
      if (!isRpcRequestId(value.id) || typeof value.tag !== "string") return null;
      return {
        _tag: "Request",
        id: value.id,
        tag: value.tag,
        payload: value.payload,
        headers: parseHeaders(value.headers),
        ...(value.isNotification === true ? { isNotification: true as const } : {}),
        ...(value.discard === true ? { discard: true as const } : {}),
      };
    }
    case "Ack":
      return isRpcRequestId(value.requestId) ? { _tag: "Ack", requestId: value.requestId } : null;
    case "Interrupt":
      return isRpcRequestId(value.requestId)
        ? { _tag: "Interrupt", requestId: value.requestId }
        : null;
    case "Ping":
      return { _tag: "Ping" };
    case "Pong":
      return { _tag: "Pong" };
    case "Chunk": {
      if (!isRpcRequestId(value.requestId) || !Array.isArray(value.values)) return null;
      return { _tag: "Chunk", requestId: value.requestId, values: value.values };
    }
    case "Exit": {
      if (!isRpcRequestId(value.requestId)) return null;
      const exit = parseExit(value.exit);
      return exit === null ? null : { _tag: "Exit", requestId: value.requestId, exit };
    }
    case "Defect":
      return { _tag: "Defect", defect: value.defect };
    default:
      return null;
  }
}

function decodeText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  if (value instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(value));
  return null;
}

export function parseRpcFrames(raw: unknown): ReadonlyArray<RpcFrame> {
  const text = decodeText(raw);
  if (text === null) return [];
  if (text.trim().length === 0) return [];
  let decoded: unknown;
  try {
    decoded = JSON.parse(text);
  } catch {
    return [];
  }
  const items = Array.isArray(decoded) ? decoded : [decoded];
  const frames: RpcFrame[] = [];
  for (const item of items) {
    const frame = parseFrame(item);
    if (frame !== null) frames.push(frame);
  }
  return frames;
}

export function encodeRpcFrame(frame: RpcClientFrame): string {
  return JSON.stringify(frame);
}

export function encodeRpcRequest(
  id: RpcRequestId,
  tag: string,
  payload: unknown,
  headers: ReadonlyArray<readonly [string, string]> = [],
): string {
  return encodeRpcFrame({ _tag: "Request", id, tag, payload, headers });
}

export function encodeRpcAck(requestId: RpcRequestId): string {
  return encodeRpcFrame({ _tag: "Ack", requestId });
}

export function encodeRpcInterrupt(requestId: RpcRequestId): string {
  return encodeRpcFrame({ _tag: "Interrupt", requestId });
}

export function encodeRpcPing(): string {
  return encodeRpcFrame({ _tag: "Ping" });
}
