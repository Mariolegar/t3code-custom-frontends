// @effect-diagnostics globalFetch:off - This browser transport runs without an Effect runtime.
import {
  ORCHESTRATION_PROTOCOL_QUERY_PARAM,
  ORCHESTRATION_PROTOCOL_VERSION,
  PRIMARY_LOCAL_ENVIRONMENT_ID,
  type DesktopBridge,
  type DesktopEnvironmentBootstrap,
} from "@t3tools/contracts";

import { FrontendKitError } from "./errors.ts";

declare global {
  interface Window {
    desktopBridge?: DesktopBridge;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface PrimaryLocalEnvironment {
  readonly id: string;
  readonly label: string;
  readonly httpBaseUrl: string;
  readonly wsBaseUrl: string;
  readonly bootstrapToken?: string;
}

export interface WebSocketTicket {
  readonly ticket: string;
  readonly expiresAt: string;
}

export interface DesktopConnection {
  readonly environment: PrimaryLocalEnvironment;
  readonly bearerToken: string;
  readonly ticket: WebSocketTicket;
  readonly wsUrl: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export function getDesktopBridge(): DesktopBridge | undefined {
  const host = globalThis as typeof globalThis & {
    readonly window?: { readonly desktopBridge?: DesktopBridge };
  };
  return host.window?.desktopBridge;
}

export function resolvePrimaryLocalBootstrap(
  bootstraps: readonly DesktopEnvironmentBootstrap[],
): PrimaryLocalEnvironment {
  const primary = bootstraps.find((entry) => entry.id === PRIMARY_LOCAL_ENVIRONMENT_ID);
  if (primary === undefined) {
    throw new FrontendKitError(
      "primary_environment_unavailable",
      "The desktop primary local environment is not available.",
    );
  }
  if (primary.httpBaseUrl === null || primary.wsBaseUrl === null) {
    throw new FrontendKitError(
      "primary_environment_unavailable",
      "The desktop primary local environment is still starting.",
    );
  }
  return {
    id: primary.id,
    label: primary.label,
    httpBaseUrl: primary.httpBaseUrl,
    wsBaseUrl: primary.wsBaseUrl,
    ...(primary.bootstrapToken === undefined ? {} : { bootstrapToken: primary.bootstrapToken }),
  };
}

export function readPrimaryDesktopEnvironment(bridge: DesktopBridge): PrimaryLocalEnvironment {
  if (
    typeof bridge.getLocalEnvironmentEnabled === "function" &&
    !bridge.getLocalEnvironmentEnabled()
  ) {
    throw new FrontendKitError(
      "local_environment_disabled",
      "The desktop local environment is disabled in T3 Code.",
    );
  }
  return resolvePrimaryLocalBootstrap(bridge.getLocalEnvironmentBootstraps());
}

function environmentEndpointUrl(httpBaseUrl: string, pathname: string): string {
  const url = new URL(httpBaseUrl);
  url.pathname = pathname;
  url.search = "";
  url.hash = "";
  return url.toString();
}

async function responseErrorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.text()).trim();
    if (body.length === 0) return "";
    try {
      const parsed = JSON.parse(body) as unknown;
      if (isRecord(parsed) && typeof parsed.message === "string") return parsed.message;
      if (isRecord(parsed) && typeof parsed.code === "string") return parsed.code;
    } catch {
      return body.slice(0, 200);
    }
    return body.slice(0, 200);
  } catch {
    return "";
  }
}

export async function issueWebSocketTicket(input: {
  readonly httpBaseUrl: string;
  readonly bearerToken: string;
  readonly fetchImpl?: FetchLike;
}): Promise<WebSocketTicket> {
  const fetchImpl: FetchLike = input.fetchImpl ?? ((url, init) => fetch(url, init));
  const paths = ["/api/auth/websocket-ticket/rpc", "/api/auth/websocket-ticket"] as const;
  let response: Response | undefined;
  for (let index = 0; index < paths.length; index += 1) {
    const path = paths[index]!;
    let url: string;
    try {
      url = environmentEndpointUrl(input.httpBaseUrl, path);
    } catch (cause) {
      throw new FrontendKitError(
        "websocket_ticket_failed",
        `Invalid local environment HTTP URL: ${input.httpBaseUrl}`,
        cause,
      );
    }
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: { authorization: `Bearer ${input.bearerToken}` },
      });
    } catch (cause) {
      throw new FrontendKitError(
        "websocket_ticket_failed",
        "Could not request a WebSocket ticket from the local server.",
        cause,
      );
    }
    if (response.ok) break;
    if (response.status !== 404 || index === paths.length - 1) {
      const detail = await responseErrorDetail(response);
      throw new FrontendKitError(
        "websocket_ticket_failed",
        `Local server rejected the WebSocket ticket request with status ${response.status}${detail.length === 0 ? "" : `: ${detail}`}`,
      );
    }
  }
  if (response === undefined || !response.ok) {
    throw new FrontendKitError(
      "websocket_ticket_failed",
      "Local server did not return a WebSocket ticket.",
    );
  }
  let body: unknown;
  try {
    body = (await response.json()) as unknown;
  } catch (cause) {
    throw new FrontendKitError(
      "websocket_ticket_failed",
      "Local server returned an invalid WebSocket ticket response.",
      cause,
    );
  }
  if (!isRecord(body) || typeof body.ticket !== "string" || body.ticket.length === 0) {
    throw new FrontendKitError(
      "websocket_ticket_failed",
      "Local server returned an invalid WebSocket ticket response.",
    );
  }
  return {
    ticket: body.ticket,
    expiresAt: typeof body.expiresAt === "string" ? body.expiresAt : "",
  };
}

export function buildWebSocketUrl(input: {
  readonly wsBaseUrl: string;
  readonly wsTicket: string;
}): string {
  const url = new URL(input.wsBaseUrl);
  if (url.pathname === "" || url.pathname === "/") url.pathname = "/ws";
  url.searchParams.set("wsTicket", input.wsTicket);
  url.searchParams.set(ORCHESTRATION_PROTOCOL_QUERY_PARAM, String(ORCHESTRATION_PROTOCOL_VERSION));
  // Count-windowed streams release up to 4 chunks per Ack (see OutputProtocol.ts).
  url.searchParams.set("ackWindow", "4");
  return url.toString();
}

export async function resolveDesktopConnection(
  options: {
    readonly bridge?: DesktopBridge;
    readonly fetchImpl?: FetchLike;
  } = {},
): Promise<DesktopConnection> {
  const bridge = options.bridge ?? getDesktopBridge();
  if (bridge === undefined) {
    throw new FrontendKitError(
      "desktop_bridge_unavailable",
      "window.desktopBridge is unavailable; load this frontend inside T3 Code desktop.",
    );
  }
  const environment = readPrimaryDesktopEnvironment(bridge);
  let bearerToken: string;
  try {
    bearerToken = await bridge.getLocalEnvironmentBearerToken();
  } catch (cause) {
    throw new FrontendKitError(
      "bearer_token_unavailable",
      "Could not read the desktop local environment bearer token.",
      cause,
    );
  }
  if (typeof bearerToken !== "string" || bearerToken.trim().length === 0) {
    throw new FrontendKitError(
      "bearer_token_unavailable",
      "The desktop local environment bearer token is empty.",
    );
  }
  const ticket = await issueWebSocketTicket({
    httpBaseUrl: environment.httpBaseUrl,
    bearerToken,
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
  });
  const wsUrl = buildWebSocketUrl({
    wsBaseUrl: environment.wsBaseUrl,
    wsTicket: ticket.ticket,
  });
  return { environment, bearerToken, ticket, wsUrl };
}
