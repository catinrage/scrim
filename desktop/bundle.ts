/**
 * The bundled game (`bun run build`'s dist/, packaged in the app as game/) served on the app's own scheme,
 * app://echo-strike/ (desktop/main.ts registers it): a stable origin, so the game's settings (localStorage) persist.
 * Only files under the bundle are served, only by GET.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

/** The parts of node:path used (tests pass path.win32 to check Windows paths). */
type PathApi = Pick<typeof path, "resolve" | "relative" | "isAbsolute" | "sep">;

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
};

export function contentType(file: string): string {
  const ext = /\.[a-z0-9]+$/i.exec(file)?.[0]?.toLowerCase() ?? "";
  return TYPES[ext] ?? "application/octet-stream";
}

/** The file under `root` that a URL path names (`/` and `dir/` are index.html), or null for anything else. */
export function resolveBundleFile(root: string, pathname: string, p: PathApi = path): string | null {
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (rel.includes("\0")) return null;
  rel = rel.replace(/^\/+/, "");
  if (rel === "" || rel.endsWith("/")) rel += "index.html";
  const file = p.resolve(root, rel);
  const inside = p.relative(root, file);
  if (inside === "" || inside === ".." || inside.startsWith(`..${p.sep}`) || p.isAbsolute(inside)) return null;
  return file;
}

const text = (status: number, body: string): Response => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

/**
 * The protocol handler: the file a GET for `host` names, with its type; 404 for anything else (`onMiss` hears why),
 * 405 for other methods (the dev-only `/__bench` POSTs among them).
 */
export function bundleHandler(root: string, host: string, onMiss: (message: string) => void = () => {}): (req: { readonly url: string; readonly method: string }) => Promise<Response> {
  return async (req) => {
    const url = new URL(req.url);
    if (req.method !== "GET" && req.method !== "HEAD") return text(405, "Method not allowed");
    const file = url.host === host ? resolveBundleFile(root, url.pathname) : null;
    if (!file) {
      onMiss(`not served: ${req.url}`);
      return text(404, "Not found");
    }
    try {
      const body = await readFile(file);
      return new Response(req.method === "HEAD" ? null : new Uint8Array(body), { headers: { "content-type": contentType(file) } });
    } catch (err) {
      onMiss(`not found: ${req.url} (${err instanceof Error ? err.message : String(err)})`);
      return text(404, "Not found");
    }
  };
}
