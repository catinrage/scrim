/** One immutable map file, served on the game's port. No client input names a path on disk. */
import { MAP_BYTES_MOST, mapPath } from "../src/maps/transfer";
import { originAllowed } from "../src/server/door";
import { hashValue } from "../src/sim/hash";
import type { MapDef } from "../src/sim/map-types";

export class MapDownload {
  readonly hash: number;
  private readonly bytes: Uint8Array;

  constructor(map: MapDef) {
    this.hash = hashValue(map);
    this.bytes = new TextEncoder().encode(JSON.stringify(map));
  }

  /** Requests for an old map after changelevel fail; the client rejoins using the new hello and hash. */
  answer(req: Request, origins: readonly string[]): Response | undefined {
    const path = new URL(req.url).pathname;
    if (!path.startsWith("/maps/")) return undefined;
    const origin = req.headers.get("origin");
    if (!originAllowed(origin, origins)) return new Response("This page may not fetch this server's map.", { status: 403 });
    const headers: Record<string, string> = {
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "vary": "Origin",
      ...(origin !== null ? { "access-control-allow-origin": origin } : {}),
    };
    if (path !== mapPath(this.hash)) return new Response("That map is no longer played here.", { status: 404, headers });
    if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405, headers: { ...headers, allow: "GET, HEAD" } });
    if (this.bytes.length > MAP_BYTES_MOST) return new Response("This map is too large to transfer.", { status: 413, headers });
    return new Response(req.method === "HEAD" ? null : this.bytes.slice(), { headers: { ...headers, "content-length": String(this.bytes.length), "cache-control": "public, max-age=31536000, immutable" } });
  }
}
