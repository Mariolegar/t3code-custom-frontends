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

type FrameParseResult =
  | { readonly _tag: "frame"; readonly frame: RpcFrame }
  | { readonly _tag: "ignore" }
  | { readonly _tag: "invalid"; readonly message: string };

function parseFrame(value: unknown): FrameParseResult {
  if (!isRecord(value)) {
    return { _tag: "invalid", message: "RPC frame must be a JSON object." };
  }
  const tag = value._tag;
  if (typeof tag !== "string") {
    return { _tag: "invalid", message: "RPC frame is missing a string _tag." };
  }
  switch (tag) {
    case "Request": {
      if (!isRpcRequestId(value.id) || typeof value.tag !== "string") {
        return { _tag: "invalid", message: "Malformed RPC Request frame." };
      }
      return {
        _tag: "frame",
        frame: {
          _tag: "Request",
          id: value.id,
          tag: value.tag,
          payload: value.payload,
          headers: parseHeaders(value.headers),
          ...(value.isNotification === true ? { isNotification: true as const } : {}),
          ...(value.discard === true ? { discard: true as const } : {}),
        },
      };
    }
    case "Ack":
      return isRpcRequestId(value.requestId)
        ? { _tag: "frame", frame: { _tag: "Ack", requestId: value.requestId } }
        : { _tag: "invalid", message: "Malformed RPC Ack frame." };
    case "Interrupt":
      return isRpcRequestId(value.requestId)
        ? { _tag: "frame", frame: { _tag: "Interrupt", requestId: value.requestId } }
        : { _tag: "invalid", message: "Malformed RPC Interrupt frame." };
    case "Ping":
      return { _tag: "frame", frame: { _tag: "Ping" } };
    case "Pong":
      return { _tag: "frame", frame: { _tag: "Pong" } };
    case "Chunk": {
      if (!isRpcRequestId(value.requestId) || !Array.isArray(value.values)) {
        return { _tag: "invalid", message: "Malformed RPC Chunk frame." };
      }
      return {
        _tag: "frame",
        frame: { _tag: "Chunk", requestId: value.requestId, values: value.values },
      };
    }
    case "Exit": {
      if (!isRpcRequestId(value.requestId)) {
        return { _tag: "invalid", message: "Malformed RPC Exit frame." };
      }
      const exit = parseExit(value.exit);
      return exit === null
        ? { _tag: "invalid", message: "Malformed RPC Exit frame." }
        : { _tag: "frame", frame: { _tag: "Exit", requestId: value.requestId, exit } };
    }
    case "Defect":
      return { _tag: "frame", frame: { _tag: "Defect", defect: value.defect } };
    default:
      return { _tag: "ignore" };
  }
}

function decodeText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  if (value instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(value));
  return null;
}

export interface RpcFrameParseIssue {
  readonly message: string;
}

export interface RpcFrameParseResult {
  readonly frames: ReadonlyArray<RpcFrame>;
  readonly issues: ReadonlyArray<RpcFrameParseIssue>;
}

export function parseRpcFramesResult(raw: unknown): RpcFrameParseResult {
  const text = decodeText(raw);
  if (text === null) {
    return { frames: [], issues: [{ message: "RPC frame payload is not text or bytes." }] };
  }
  if (text.trim().length === 0) return { frames: [], issues: [] };
  let decoded: unknown;
  try {
    decoded = JSON.parse(text);
  } catch {
    return { frames: [], issues: [{ message: "RPC message is not valid JSON." }] };
  }
  const items = Array.isArray(decoded) ? decoded : [decoded];
  const frames: RpcFrame[] = [];
  const issues: RpcFrameParseIssue[] = [];
  for (const item of items) {
    const parsed = parseFrame(item);
    if (parsed._tag === "frame") frames.push(parsed.frame);
    else if (parsed._tag === "invalid") issues.push({ message: parsed.message });
  }
  return { frames, issues };
}

export function parseRpcFrames(raw: unknown): ReadonlyArray<RpcFrame> {
  return parseRpcFramesResult(raw).frames;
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
