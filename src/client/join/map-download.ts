/** Resolve precisely the map a server advertised: matching bundled map, validated cache, or bounded download. */
import { isMapHash, MAP_BYTES_MOST, mapPath, readMap } from "../../maps/transfer";
import type { MapDef } from "../../sim/map-types";
import { downloadedMaps, type MapCache } from "./map-cache";

export interface MapDownloadOptions {
  readonly cache?: MapCache;
  readonly fetch?: MapFetch;
  readonly progress?: (message: string) => void;
}
export type MapFetch = (url: string, options?: Parameters<typeof fetch>[1]) => Promise<Response>;

/** Never follow a server-supplied URL: its own HTTP(S) origin serves its hash-addressed map file. */
export function downloadUrl(server: string, hash: number): string {
  const url = new URL(server);
  url.protocol = url.protocol === "wss:" ? "https:" : "http:";
  url.pathname = mapPath(hash);
  url.search = url.hash = "";
  return url.href;
}

async function boundedBytes(response: Response, signal: AbortSignal): Promise<Uint8Array> {
  if (!response.ok) throw new Error(`The server could not send its map (HTTP ${response.status}).`);
  const declared = Number(response.headers.get("content-length"));
  if (declared > MAP_BYTES_MOST) throw new Error("The server's map file is too large.");
  if (!response.body) throw new Error("The server sent no map file.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAP_BYTES_MOST) throw new Error("The server's map file is too large.");
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of chunks) { bytes.set(part, at); at += part.length; }
  return bytes;
}

/** Only this match uses the result: downloaded maps never replace the built-in registry's definitions. */
export async function serverMap(server: string, id: string, hash: number, signal: AbortSignal, options: MapDownloadOptions = {}): Promise<MapDef> {
  if (!isMapHash(hash)) throw new Error("The server did not give a valid map hash.");
  const cache = options.cache ?? downloadedMaps;
  let held: Uint8Array | null = null;
  try { held = await cache.read(hash); } catch { /* Storage may be unavailable; the server can still send the map. */ }
  signal.throwIfAborted();
  if (held) {
    try {
      const map = readMap(held, id, hash);
      options.progress?.(`Loading map: ${map.name}`);
      return map;
    } catch { await cache.remove(hash).catch(() => {}); }
  }
  options.progress?.(`Downloading map: ${id}`);
  const response = await (options.fetch ?? fetch)(downloadUrl(server, hash), { signal, credentials: "omit", redirect: "error", cache: "no-store" });
  const bytes = await boundedBytes(response, signal);
  const map = readMap(bytes, id, hash);
  signal.throwIfAborted();
  await cache.write(hash, bytes).catch(() => {});
  signal.throwIfAborted();
  return map;
}

