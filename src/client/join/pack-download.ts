/**
 * Resolve a server's advertised `.scrimpack` client bundle: verified IndexedDB LRU cache hit or
 * same-origin bounded streaming download with live progress updates.
 */
import type { ServerPackInfo } from "../../net/protocol";
import { cleanManifestText } from "../../packages/manifest";
import { isPackHash, PACK_COMPRESSED_MAX, packPath, unpackClientBundle, type UnpackedPackage } from "../../packages/pack";
import { downloadedPacks, type PackCache } from "./pack-cache";

export type PackFetch = (url: string, options?: Parameters<typeof fetch>[1]) => Promise<Response>;

export interface PackDownloadOptions {
  readonly cache?: PackCache;
  readonly fetch?: PackFetch;
  readonly progress?: (message: string) => void;
}

/** Never follow a server-supplied URL: derive `/packs/<sha256>.scrimpack` from the server's own HTTP(S) origin. */
export function packDownloadUrl(server: string, hash: string): string {
  if (!isPackHash(hash)) throw new Error("Invalid addon pack hash.");
  const url = new URL(server);
  if (url.protocol !== "ws:" && url.protocol !== "wss:" && url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Unsupported server protocol "${url.protocol}" for addon pack download.`);
  }
  url.protocol = url.protocol === "wss:" || url.protocol === "https:" ? "https:" : "http:";
  url.username = url.password = "";
  url.pathname = packPath(hash);
  url.search = url.hash = "";
  return url.href;
}

/** Format human-readable live download progress (`"Downloading <title> v<version> · XX KB / YY KB (NN%)"`). */
export function formatPackProgress(title: string, version: string, loaded: number, total: number): string {
  const safeTitle = cleanManifestText(String(title ?? ""), 48) || "Addon pack";
  const safeVersion = cleanManifestText(String(version ?? ""), 24) || "0";
  const safeTotal = Math.max(1, total);
  const loadedKb = Math.round(loaded / 1024);
  const totalKb = Math.max(1, Math.round(safeTotal / 1024));
  const pct = Math.min(100, Math.max(0, Math.round((loaded / safeTotal) * 100)));
  return `Downloading ${safeTitle} v${safeVersion} · ${loadedKb} KB / ${totalKb} KB (${pct}%)`;
}

async function streamPackBytes(
  response: Response,
  info: ServerPackInfo,
  signal: AbortSignal,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Uint8Array> {
  if (!response.ok) throw new Error(`The server could not send its addon pack (HTTP ${response.status}).`);
  const declaredHeader = Number(response.headers.get("content-length"));
  const maxAllowed = Math.min(PACK_COMPRESSED_MAX, info.size);
  if (Number.isFinite(declaredHeader) && declaredHeader > maxAllowed) {
    throw new Error("The server's addon pack is too large.");
  }
  if (!response.body) throw new Error("The server sent no addon pack data.");

  const expectedTotal = Number.isFinite(declaredHeader) && declaredHeader > 0 ? declaredHeader : info.size;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxAllowed) throw new Error("The server's addon pack is too large.");
      chunks.push(value);
      onProgress?.(received, Math.max(expectedTotal, received));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (received !== info.size) {
    throw new Error("The server's addon pack size did not match what it advertised.");
  }
  const bytes = new Uint8Array(received);
  let at = 0;
  for (const part of chunks) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return bytes;
}

/**
 * Fetch (or load from LRU cache), SHA-256 verify, decompress, and validate a server's `.scrimpack`.
 * Result is scoped strictly to this match and never mutates global content/map registries.
 */
export async function serverPack(
  server: string,
  info: ServerPackInfo,
  signal: AbortSignal,
  options: PackDownloadOptions = {},
): Promise<UnpackedPackage> {
  if (!isPackHash(info.hash)) throw new Error("The server did not give a valid addon pack hash.");
  if (!Number.isInteger(info.size) || info.size < 1 || info.size > PACK_COMPRESSED_MAX) {
    throw new Error("The server advertised an invalid addon pack size.");
  }

  const cache = options.cache ?? downloadedPacks;
  let held: Uint8Array | null = null;
  try {
    held = await cache.read(info.hash);
  } catch {
    // Storage failures never block joining a server.
  }
  signal.throwIfAborted();

  const safeTitle = cleanManifestText(String(info.title ?? ""), 48) || "Addon pack";
  const safeVersion = cleanManifestText(String(info.version ?? ""), 24) || "0";

  if (held) {
    try {
      const unpacked = await unpackClientBundle(held, info.hash);
      options.progress?.(`Loading ${safeTitle} v${safeVersion} (cached)`);
      return unpacked;
    } catch {
      await cache.remove(info.hash).catch(() => {});
    }
  }

  options.progress?.(formatPackProgress(safeTitle, safeVersion, 0, info.size));
  const response = await (options.fetch ?? fetch)(packDownloadUrl(server, info.hash), {
    signal,
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
  });
  const bytes = await streamPackBytes(response, info, signal, (loaded, total) => {
    options.progress?.(formatPackProgress(safeTitle, safeVersion, loaded, total));
  });
  const unpacked = await unpackClientBundle(bytes, info.hash);
  signal.throwIfAborted();
  await cache.write(info.hash, bytes).catch(() => {});
  signal.throwIfAborted();
  return unpacked;
}
