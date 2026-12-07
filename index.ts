/**
 * The game's web server.
 *
 *  - `bun run dev`: the page bundled from src/ as it is asked for (Bun's dev bundle), with the dev-only routes.
 *  - `bun run start` (NODE_ENV=production): the production build as `bun run build` left it in dist/, served as it
 *    is — never bundled again —, each file with its type, the page's content security policy
 *    (src/client/page-policy.ts) and how long it may be kept (desktop/bundle.ts: the desktop app serves the same
 *    files the same way on app://scrim).
 */
import { resolve } from "node:path";
import { bundleHandler, PANORAMA_FRAME_PATH, panoramaFrameResponse, withPageHeaders } from "./desktop/bundle";
import { benchRoute } from "./tools/bench-route";

const isProduction = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT ?? 3000);
/** The production build (tools/build.ts). */
const DIST = resolve(import.meta.dir, "dist");

/** The production build's files, whatever name the server is reached by. */
async function serveBuilt(): Promise<ReturnType<typeof Bun.serve>> {
  if (!(await Bun.file(`${DIST}/index.html`).exists())) {
    console.error("no dist/: build the game first (`bun run build`)");
    process.exit(1);
  }
  return Bun.serve({ port, fetch: withPageHeaders(bundleHandler(DIST, null)) });
}

/** The page bundled from src/ as it is asked for, and the dev-only routes. */
async function serveDev(): Promise<ReturnType<typeof Bun.serve>> {
  const { default: index } = await import("./src/index.html");
  return Bun.serve({
    port,
    // `/__bench`: the shader bench's results (src/client/boot/shader-bench.ts, tools/bench-route.ts).
    // `/replays/<name>.json`: a recorded match from ./replays, for `?replay=/replays/<name>.json`
    // (src/sim/replay.ts; `bun tools/replay.ts record` writes one there).
    routes: {
      "/": index,
      [PANORAMA_FRAME_PATH]: (req) => panoramaFrameResponse(req.method),
      "/__bench": { POST: benchRoute },
      "/replays/:name": async (req) => {
        const file = /^[\w.-]+\.json$/.test(req.params.name) ? Bun.file(`replays/${req.params.name}`) : null;
        return file && (await file.exists()) ? new Response(file) : new Response("Not found", { status: 404 });
      },
    },
    development: { hmr: false, console: true },
  });
}

const server = await (isProduction ? serveBuilt() : serveDev());

console.log(`\n  Scrim is running at ${server.url}${isProduction ? " (the build in dist/)" : ""}\n`);
