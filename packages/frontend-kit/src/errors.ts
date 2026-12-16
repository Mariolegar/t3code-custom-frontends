import type { RpcExit, RpcFailureCause } from "./protocol.ts";

export type FrontendKitErrorCode =
  | "desktop_bridge_unavailable"
  | "local_environment_disabled"
  | "primary_environment_unavailable"
  | "bearer_token_unavailable"
  | "websocket_ticket_failed"
  | "not_connected"
  | "connection_failed"
  | "connection_closed"
  | "rpc_failed"
  | "rpc_defect"
  | "protocol_error";

// @effect-diagnostics extendsNativeError:off - This browser transport runs without an Effect runtime.
export class FrontendKitError extends Error {
  readonly code: FrontendKitErrorCode;

  constructor(code: FrontendKitErrorCode, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "FrontendKitError";
    this.code = code;
  }
}

function failureDescription(cause: RpcFailureCause): string {
  if (cause._tag === "Fail") {
    const error = cause.error;
    if (typeof error === "string" && error.length > 0) return error;
    if (typeof error === "object" && error !== null) {
      if ("message" in error && typeof error.message === "string") return error.message;
      if ("_tag" in error && typeof error._tag === "string") return error._tag;
    }
    return "RPC request failed";
  }
  if (cause._tag === "Die") {
    return cause.defect instanceof Error ? cause.defect.message : "RPC request died";
  }
  return "RPC request was interrupted";
}

export function describeRpcExit(exit: RpcExit): string {
  if (exit._tag === "Success") return "RPC stream completed";
  const failed = exit.cause.find((cause) => cause._tag === "Fail");
  if (failed !== undefined) return failureDescription(failed);
  const first = exit.cause[0];
  return first === undefined ? "RPC request failed" : failureDescription(first);
}

export class RpcRemoteError extends FrontendKitError {
  readonly exit: RpcExit;

  constructor(exit: RpcExit) {
    super("rpc_failed", describeRpcExit(exit));
    this.name = "RpcRemoteError";
    this.exit = exit;
  }
}

export function connectionClosedExit(message = "T3 connection was closed."): RpcExit {
  return {
    _tag: "Failure",
    cause: [{ _tag: "Fail", error: new FrontendKitError("connection_closed", message) }],
  };
}

export function exitHasDefect(exit: RpcExit): boolean {
  return exit._tag === "Failure" && exit.cause.some((cause) => cause._tag === "Die");
}

export function exitToError(exit: RpcExit): FrontendKitError {
  if (exit._tag === "Success") {
    return new FrontendKitError("rpc_failed", "RPC stream ended before returning a value.");
  }
  for (const cause of exit.cause) {
    if (cause._tag === "Fail" && cause.error instanceof FrontendKitError) return cause.error;
  }
  return new RpcRemoteError(exit);
}
