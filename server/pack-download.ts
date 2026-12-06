/** One immutable compressed `.scrimpack` bundle, served on the game's port. No client input names a path on disk. */
import type { ServerPackInfo } from "../src/net/protocol";
import { PACK_COMPRESSED_MAX, packPath, type PackedBundle } from "../src/packages/pack";
import { originAllowed } from "../src/server/door";

export class PackDownload {
  readonly hash: string;
  readonly size: number;
  readonly info: ServerPackInfo;
  private readonly bytes: Uint8Array;

  constructor(bundle: PackedBundle) {
    this.hash = bundle.hash;
    this.size = bundle.size;
    this.bytes = bundle.bytes;
    this.info = {
      id: bundle.manifest.id,
      title: bundle.manifest.title,
      version: bundle.manifest.version,
      hash: bundle.hash,
      size: bundle.size,
    };
  }

  /** Serves `/packs/<sha256>.scrimpack` on the server's HTTP(S) origin with the same CORS policy as WebSockets. */
  answer(req: Request, origins: readonly string[]): Response | undefined {
    const path = new URL(req.url).pathname;
    if (!path.startsWith("/packs/")) return undefined;
    const origin = req.headers.get("origin");
    if (!originAllowed(origin, origins)) {
      return new Response("This page may not fetch this server's addon pack.", { status: 403 });
    }
    const headers: Record<string, string> = {
      "content-type": "application/octet-stream",
      "x-content-type-options": "nosniff",
      vary: "Origin",
      ...(origin !== null ? { "access-control-allow-origin": origin } : {}),
    };
    if (path !== packPath(this.hash)) {
      return new Response("That addon pack is not hosted here.", { status: 404, headers });
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { ...headers, allow: "GET, HEAD" } });
    }
    if (this.bytes.length > PACK_COMPRESSED_MAX) {
      return new Response("This addon pack is too large to transfer.", { status: 413, headers });
    }
    return new Response(req.method === "HEAD" ? null : this.bytes.slice(), {
      headers: {
        ...headers,
        "content-length": String(this.bytes.length),
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  }
}
