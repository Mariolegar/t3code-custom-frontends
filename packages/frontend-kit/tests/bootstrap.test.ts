import { describe, expect, it } from "vite-plus/test";
import {
  PRIMARY_LOCAL_ENVIRONMENT_ID,
  type DesktopBridge,
  type DesktopEnvironmentBootstrap,
} from "@t3tools/contracts";

import {
  buildWebSocketUrl,
  issueWebSocketTicket,
  resolveDesktopConnection,
  resolvePrimaryLocalBootstrap,
} from "../src/bootstrap.ts";
import { FrontendKitError } from "../src/errors.ts";

const primaryBootstrap: DesktopEnvironmentBootstrap = {
  id: PRIMARY_LOCAL_ENVIRONMENT_ID,
  label: "Local",
  httpBaseUrl: "http://127.0.0.1:3773/",
  wsBaseUrl: "ws://127.0.0.1:3773/",
};

const fakeBridge = (
  overrides: Partial<Pick<DesktopBridge, "getLocalEnvironmentEnabled">> = {},
): DesktopBridge =>
  ({
    getLocalEnvironmentBootstraps: () => [
      {
        id: "wsl:default",
        label: "WSL",
        httpBaseUrl: "http://127.0.0.1:4000/",
        wsBaseUrl: "ws://127.0.0.1:4000/",
      },
      primaryBootstrap,
    ],
    getLocalEnvironmentEnabled: () => true,
    getLocalEnvironmentBearerToken: async () => "bearer-token",
    ...overrides,
  }) as unknown as DesktopBridge;

describe("frontend-kit bootstrap", () => {
  it("selects the primary desktop environment and rejects missing or starting ones", () => {
    const primary = resolvePrimaryLocalBootstrap([
      { id: "secondary", label: "Secondary", httpBaseUrl: "http://x", wsBaseUrl: "ws://x" },
      primaryBootstrap,
    ]);
    expect(primary.id).toBe(PRIMARY_LOCAL_ENVIRONMENT_ID);
    expect(primary.httpBaseUrl).toBe("http://127.0.0.1:3773/");
    expect(primary.wsBaseUrl).toBe("ws://127.0.0.1:3773/");

    expect(() =>
      resolvePrimaryLocalBootstrap([primaryBootstrap].filter((e) => e.id !== "primary")),
    ).toThrow(FrontendKitError);
    expect(() =>
      resolvePrimaryLocalBootstrap([{ ...primaryBootstrap, httpBaseUrl: null }]),
    ).toThrow(FrontendKitError);
  });

  it("builds the /ws URL with wsTicket and orchestrationProtocol=2", () => {
    const wsUrl = new URL(
      buildWebSocketUrl({
        wsBaseUrl: "ws://127.0.0.1:3773",
        wsTicket: "ticket+with/special=chars",
      }),
    );
    expect(wsUrl.origin).toBe("ws://127.0.0.1:3773");
    expect(wsUrl.pathname).toBe("/ws");
    expect(wsUrl.searchParams.get("wsTicket")).toBe("ticket+with/special=chars");
    expect(wsUrl.searchParams.get("orchestrationProtocol")).toBe("2");
    expect(wsUrl.searchParams.get("ackWindow")).toBe("4");

    const existing = new URL(
      buildWebSocketUrl({ wsBaseUrl: "wss://host.test/ws?keep=1", wsTicket: "abc" }),
    );
    expect(existing.searchParams.get("keep")).toBe("1");
    expect(existing.searchParams.get("wsTicket")).toBe("abc");
  });

  it("requests a websocket ticket with bearer auth", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const ticket = await issueWebSocketTicket({
      httpBaseUrl: "http://127.0.0.1:3773/",
      bearerToken: "secret-token",
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return new Response(
          JSON.stringify({ ticket: "ws-ticket", expiresAt: "2026-05-01T12:05:00.000Z" }),
          { status: 200 },
        );
      },
    });
    expect(ticket).toEqual({ ticket: "ws-ticket", expiresAt: "2026-05-01T12:05:00.000Z" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://127.0.0.1:3773/api/auth/websocket-ticket/rpc");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.headers).toEqual({ authorization: "Bearer secret-token" });
  });

  it("resolves the desktop connection with a fresh ticket", async () => {
    const connection = await resolveDesktopConnection({
      bridge: fakeBridge(),
      fetchImpl: async () =>
        new Response(JSON.stringify({ ticket: "fresh-ticket", expiresAt: "" }), { status: 200 }),
    });
    expect(connection.environment.httpBaseUrl).toBe("http://127.0.0.1:3773/");
    expect(connection.bearerToken).toBe("bearer-token");
    const wsUrl = new URL(connection.wsUrl);
    expect(wsUrl.pathname).toBe("/ws");
    expect(wsUrl.searchParams.get("wsTicket")).toBe("fresh-ticket");
    expect(wsUrl.searchParams.get("orchestrationProtocol")).toBe("2");
    expect(wsUrl.searchParams.get("ackWindow")).toBe("4");
  });

  it("fails clearly when the local environment is disabled", async () => {
    await expect(
      resolveDesktopConnection({
        bridge: fakeBridge({ getLocalEnvironmentEnabled: () => false }),
        fetchImpl: async () => new Response("{}", { status: 200 }),
      }),
    ).rejects.toMatchObject({ code: "local_environment_disabled" });
  });
});
