/** Asynchronous HTTP from the game server, with named callbacks that survive replay snapshots. */
import { N } from "./_natives";
import { addHandler } from "./_runtime";
import type { Json } from "./types";
export interface FetchOptions {
  readonly method?: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly timeoutMs?: number;
}
export interface FetchResult {
  readonly ok: boolean;
  readonly status: number;
  readonly statusText: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  /** null for HTTP responses (including 4xx/5xx); a message for network/policy/size/timeout errors. */
  readonly error: string | null;
}
export interface FetchResponse extends FetchResult {
  /** Parse the buffered text body. Throws if it is not JSON. */
  json<T = Json>(): T;
}
const handlers = new Set<string>();
/** Register at module top level, as with timer(). The callback runs inside a recorded script action. */
export function onFetch(name: string, fn: (response: FetchResponse, data: Json) => void): void {
  if (!/^[a-z][\w.-]{0,63}$/i.test(name)) throw new Error("invalid HTTP callback name");
  handlers.add(name);
  addHandler(`fetch:${name}`, ((args: [FetchResult, Json]) => {
    const [result, data] = args;
    fn(Object.freeze({ ...result, json: <T = Json>(): T => JSON.parse(result.body) as T }), data);
  }) as (args: never) => unknown);
}
/** Send HTTP(S) from the server without blocking the match. The operator grants allowed origins per game.
 * Returns a request id. Response callback names must be registered with onFetch(). Options/data are copied.
 * This is a named-callback API, not the browser's Promise/Request/Response API.
 */
export function fetch(url: string, callback: string, options: FetchOptions = {}, data: Json = null): number {
  if (!handlers.has(callback)) throw new Error(`HTTP callback "${callback}" is not registered (use onFetch)`);
  return N.http(JSON.stringify({ url, callback, options, data }));
}
/** Cancel a pending callback and abort its request. A remote service may already have processed it. */
export function cancelFetch(id: number): boolean { return N.httpCancel(id); }
