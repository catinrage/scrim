/**
 * The bundled game (`bun run build`'s dist/, packaged in the app as game/) served on the app's own scheme,
 * app://scrim/ (desktop/main.ts registers it): a stable origin, so the game's settings (localStorage) persist. The
 * production web server serves the same files the same way, under whatever name it is reached by (index.ts).
 * Only files under the bundle are served, only by GET, and every response carries the page's content security
 * policy (src/client/page-policy.ts: `withPageHeaders`): the page may run its own script and load its own files,
 * and nothing else.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PAGE_HEADERS } from "../src/client/page-policy";
import { SURFACE_CSP } from "../src/ui/surface/bridge";

/**
 * Sandboxed Surface iframe bootstrap path (`src/ui/surface/host.ts`).
 * Served over the app/web protocol with its OWN locked-down `SURFACE_CSP` header so `<iframe sandbox="allow-scripts">`
 * does not inherit the parent page's `script-src 'self'; style-src 'self'` while remaining in an opaque `null` origin
 * with zero network access (`connect-src 'none'`) and zero access to `window.parent` or Electron preload.
 */
export const SURFACE_FRAME_PATH = "/__surface";

const SURFACE_SHELL_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><style>html,body{background:transparent!important;margin:0;padding:0;width:100%;height:100%;overflow:hidden;}</style></head>
<body><script>
(function(){
  var booted = false;
  window.addEventListener("message", function onBoot(ev) {
    if (booted) return;
    var d = ev && ev.data;
    if (!d || d.t !== "surface:boot" || typeof d.html !== "string") return;
    booted = true;
    window.removeEventListener("message", onBoot);
    if (ev.ports && ev.ports[0]) window.__SURFACE_PORT__ = ev.ports[0];
    document.open();
    document.write(d.html);
    document.close();
  });
})();
</script></body></html>`;

/** Build the sandboxed Surface bootstrap response carrying its own locked-down `SURFACE_CSP`. */
export function surfaceFrameResponse(method = "GET"): Response {
  return new Response(method === "HEAD" ? null : SURFACE_SHELL_HTML, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": SURFACE_CSP,
      "x-content-type-options": "nosniff",
    },
  });
}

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
  ".md": "text/markdown; charset=utf-8",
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

/** What answers a request for one of the page's files. */
export type PageHandler = (req: { readonly url: string; readonly method: string; readonly headers?: Headers }) => Response | Promise<Response>;

/**
 * `next`, with the page's policy on everything it answers (src/client/page-policy.ts PAGE_HEADERS): the page, its
 * files, and what is refused — whatever a response holds, the window is held to the policy for it.
 */
export function withPageHeaders(next: PageHandler): (req: { readonly url: string; readonly method: string; readonly headers?: Headers }) => Promise<Response> {
  return async (req) => {
    const res = await next(req);
    for (const [name, value] of Object.entries(PAGE_HEADERS)) {
      if (name === "content-security-policy" && res.headers.has(name)) continue;
      res.headers.set(name, value);
    }
    return res;
  };
}

/** A file the bundler named after its content's hash (`chunk-ngj6xk3k.js`, `scrim-256-kabn9d08.png`): under that name it never changes. */
const HASHED = /-[a-z0-9]{8}\.[a-z0-9]+$/;

/** How long a file may be kept: for good when its name is its content's, else asked for anew each time (the page, the build's number). */
export const cacheControl = (file: string): string => (HASHED.test(file) ? "public, max-age=31536000, immutable" : "no-cache");

const text = (status: number, body: string): Response => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

/** Parse a single HTTP byte-range header (`bytes=start-end`, `bytes=start-`, or `bytes=-suffix`). */
function parseRange(header: string, total: number): { readonly start: number; readonly end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!m || total <= 0) return null;
  const [, rawStart, rawEnd] = m;
  if (rawStart === "" && rawEnd === "") return null;
  let start: number;
  let end: number;
  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? total - 1 : Math.min(total - 1, Number(rawEnd));
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end < start) return null;
  return { start, end };
}

/**
 * The protocol handler: the file a GET for `host` names (null: for any host — a web server's), with its type and how
 * long it may be kept; 404 for anything else (`onMiss` hears why), 405 for other methods (the dev-only `/__bench`
 * POSTs among them). Supports HTTP byte ranges (`206 Partial Content`) so `<audio>` streaming and looping work cleanly
 * on custom `app://` schemes as well as HTTP.
 */
export function bundleHandler(
  root: string,
  host: string | null,
  onMiss: (message: string) => void = () => {},
): (req: { readonly url: string; readonly method: string; readonly headers?: Headers }) => Promise<Response> {
  return async (req) => {
    const url = new URL(req.url);
    if (req.method !== "GET" && req.method !== "HEAD") return text(405, "Method not allowed");
    if ((host === null || url.host === host) && url.pathname === SURFACE_FRAME_PATH) {
      return surfaceFrameResponse(req.method);
    }
    const file = host === null || url.host === host ? resolveBundleFile(root, url.pathname) : null;
    if (!file) {
      onMiss(`not served: ${req.url}`);
      return text(404, "Not found");
    }
    try {
      const body = await readFile(file);
      const total = body.byteLength;
      const baseHeaders: Record<string, string> = {
        "content-type": contentType(file),
        "cache-control": cacheControl(file),
        "accept-ranges": "bytes",
      };
      const rangeHeader = req.headers?.get("range");
      if (rangeHeader) {
        const range = parseRange(rangeHeader, total);
        if (!range) {
          return new Response(null, { status: 416, headers: { ...baseHeaders, "content-range": `bytes */${total}` } });
        }
        const slice = new Uint8Array(body.buffer, body.byteOffset + range.start, range.end - range.start + 1);
        return new Response(req.method === "HEAD" ? null : slice, {
          status: 206,
          headers: {
            ...baseHeaders,
            "content-range": `bytes ${range.start}-${range.end}/${total}`,
            "content-length": String(slice.byteLength),
          },
        });
      }
      return new Response(req.method === "HEAD" ? null : new Uint8Array(body), {
        headers: { ...baseHeaders, "content-length": String(total) },
      });
    } catch (err) {
      onMiss(`not found: ${req.url} (${err instanceof Error ? err.message : String(err)})`);
      return text(404, "Not found");
    }
  };
}
