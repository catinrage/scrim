/** Platform-neutral request validation, used before recording inputs and again by the server client. */
import type { FetchOptions, FetchResult } from "../guest/fetch";
import { cleanJson } from "../../sim/scripts/store";
import type { Json } from "../../sim/scripts/types";
export interface HttpRequest { url: string; callback: string; options: FetchOptions; data: Json; }
export interface HttpClient { request(script: string, request: HttpRequest, signal: AbortSignal): Promise<FetchResult>; }
export const HTTP_INPUT_LIMIT = 900_000;
export const HTTP_RESULT_LIMIT = 24_000;
export const httpError = (message: string): FetchResult => ({ ok: false, status: 0, statusText: "", url: "", headers: {}, body: "", error: message });
const BLOCKED_HEADERS = /^(host|connection|content-length|transfer-encoding|upgrade|proxy-.*|te|trailer|keep-alive)$/i;
export function httpRequest(json: string): HttpRequest {
  if (json.length > 32_768) throw new Error("HTTP request exceeds 32768 characters");
  const raw = JSON.parse(json);
  if (!raw || typeof raw.url !== "string" || raw.url.length > 2048 || typeof raw.callback !== "string" || !/^[a-z][\w.-]{0,63}$/i.test(raw.callback)) throw new Error("invalid HTTP request or callback");
  const url = new URL(raw.url);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.hash) throw new Error("HTTP requires an http(s) URL without credentials or fragment");
  const options = raw.options ?? {};
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("invalid HTTP options");
  const method = String(options.method ?? "GET").toUpperCase();
  if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(method)) throw new Error("HTTP method is not supported");
  const body = options.body;
  if (body !== undefined && (typeof body !== "string" || new TextEncoder().encode(body).length > 16_384 || method === "GET" || method === "HEAD")) throw new Error("invalid HTTP body (16 KiB maximum; no GET/HEAD body)");
  const headers: Record<string, string> = {};
  if (options.headers !== undefined && (!options.headers || typeof options.headers !== "object" || Array.isArray(options.headers))) throw new Error("invalid HTTP headers");
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(name) || BLOCKED_HEADERS.test(name) || typeof value !== "string" || /[\r\n\0]/.test(value)) throw new Error("HTTP header is invalid or forbidden");
    headers[name.toLowerCase()] = value;
  }
  if (Object.keys(headers).length > 32 || JSON.stringify(headers).length > 4096) throw new Error("HTTP headers exceed their limit");
  const timeoutMs = options.timeoutMs ?? 5000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10_000) throw new Error("HTTP timeout must be 1–10000 ms");
  const data = cleanJson(raw.data ?? null);
  if (JSON.stringify(data).length > 2048) throw new Error("HTTP callback data exceeds 2048 characters");
  return { url: url.href, callback: raw.callback, options: { method: method as FetchOptions["method"], headers, ...(body === undefined ? {} : { body }), timeoutMs }, data };
}
