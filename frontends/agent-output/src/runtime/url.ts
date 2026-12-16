export interface RuntimeLocationParts {
  readonly search: string;
  readonly hash: string;
}

function parseHash(hash: string): { readonly path: string; readonly params: URLSearchParams } {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const [pathPart = "", queryPart = ""] = raw.replace(/^\/+/, "").split("?");
  return { path: pathPart, params: new URLSearchParams(queryPart) };
}

export function isDemoRequested(search: string, hash: string): boolean {
  if (new URLSearchParams(search).get("demo") === "1") return true;
  return parseHash(hash).params.get("demo") === "1";
}

export function readRequestedThreadId(search: string, hash: string): string | null {
  const hashThread = parseHash(hash).params.get("thread");
  const searchThread = new URLSearchParams(search).get("thread");
  const value = (hashThread ?? searchThread)?.trim();
  return value !== undefined && value.length > 0 ? value : null;
}

export function setThreadInHash(hash: string, threadId: string | null): string {
  const parsed = parseHash(hash);
  const params = new URLSearchParams(parsed.params);
  if (threadId !== null && threadId.length > 0) params.set("thread", threadId);
  else params.delete("thread");
  const path = parsed.path.replace(/\/+$/, "") || "ahora";
  const query = params.toString();
  return `#/${path}${query.length > 0 ? `?${query}` : ""}`;
}

export function readRuntimeLocationParts(): RuntimeLocationParts {
  if (typeof window === "undefined") return { search: "", hash: "" };
  return { search: window.location.search, hash: window.location.hash };
}
