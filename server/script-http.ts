/** Server-only HTTP transport. An exact-origin allowlist is owned by the operator, scoped to each script id.
 * Redirects are returned, never followed. No ambient cookies or script-controlled Host header.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { HttpClient } from "../src/script/host/fetch-policy";
import { HTTP_RESULT_LIMIT, httpError, httpRequest } from "../src/script/host/fetch-policy";
import type { FetchResult } from "../src/script/guest/fetch";
import { SCRIPT_ID } from "../src/script/host/host";

export function scriptHttp(origins: Readonly<Record<string, readonly string[]>>): HttpClient {
  const allowed = new Map<string, Set<string>>();
  for (const [id, list] of Object.entries(origins)) {
    if (!SCRIPT_ID.test(id) || !Array.isArray(list) || list.length > 32 || !list.every((v) => typeof v === "string")) throw new Error("invalid script HTTP origins");
    allowed.set(id, new Set(list.map((origin) => {
      const u = new URL(origin);
      if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.pathname !== "/" || u.search || u.hash) throw new Error("script HTTP permission must be an exact http(s) origin");
      return u.origin;
    })));
  }
  return {
    async request(id, input, cancelled) {
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      try {
        const request = httpRequest(JSON.stringify(input));
        const url = new URL(request.url);
        if (!allowed.get(id)?.has(url.origin)) return httpError("HTTP origin is not allowed for this game; configure script-http.json on the server");
        const signal = AbortSignal.any([cancelled, AbortSignal.timeout(request.options.timeoutMs!)]);
        const response = await globalThis.fetch(url.href, {
          method: request.options.method, headers: request.options.headers, body: request.options.body,
          redirect: "manual", credentials: "omit", signal,
        });
        reader = response.body?.getReader();
        const headers: Record<string, string> = {};
        for (const [key, value] of response.headers) {
          if (key !== "set-cookie") headers[key] = value;
          if (JSON.stringify(headers).length > 4096) throw new Error("HTTP response headers too large");
        }
        if (Number(response.headers.get("content-length")) > 16_384) throw new Error("HTTP response body too large");
        let bytes = 0, body = "";
        const decoder = new TextDecoder();
        if (reader) while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > 16_384) throw new Error("HTTP response body too large");
          body += decoder.decode(chunk.value, { stream: true });
        }
        body += decoder.decode();
        const result: FetchResult = { ok: response.ok, status: response.status, statusText: response.statusText.slice(0, 100), url: url.href, headers, body, error: null };
        return JSON.stringify(result).length <= HTTP_RESULT_LIMIT ? result : httpError("HTTP response exceeds its replay limit");
      } catch (e) {
        if (cancelled.aborted) return httpError("HTTP request cancelled");
        if (e instanceof Error && /too large/.test(e.message)) return httpError(e.message);
        return httpError("HTTP request failed or timed out");
      } finally {
        try { await reader?.cancel(); } catch { /* Already aborted or closed. */ }
      }
    },
  };
}
/** Missing permissions disable egress; malformed permissions fail closed and are reported to the operator. */
export function fileHttp(root: string, log: (line: string) => void): HttpClient {
  const file = join(root, "script-http.json");
  try {
    if (!existsSync(file)) return scriptHttp({});
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("expected an object mapping script ids to origins");
    return scriptHttp(raw as Record<string, string[]>);
  } catch (e) {
    log(`script HTTP: permissions could not be read; all requests denied (${e instanceof Error ? e.message : String(e)})`);
    return scriptHttp({});
  }
}
