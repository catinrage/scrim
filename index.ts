import index from "./src/index.html";
import { benchRoute } from "./tools/bench-route";

const isProduction = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT ?? 3000);

const server = Bun.serve({
  port,
  // `/__bench` (dev only; 404 in production): the shader bench's results (src/client/boot/shader-bench.ts,
  // tools/bench-route.ts).
  // `/replays/<name>.json` (dev only): a recorded match from ./replays, for `?replay=/replays/<name>.json`
  // (src/sim/replay.ts; `bun tools/replay.ts record` writes one there).
  routes: {
    "/": index,
    "/__bench": { POST: isProduction ? () => new Response("Not found", { status: 404 }) : benchRoute },
    "/replays/:name": async (req) => {
      const file = /^[\w.-]+\.json$/.test(req.params.name) ? Bun.file(`replays/${req.params.name}`) : null;
      return !isProduction && file && (await file.exists()) ? new Response(file) : new Response("Not found", { status: 404 });
    },
  },
  development: isProduction ? false : { hmr: false, console: true },
});

console.log(`\n  Scrim is running at ${server.url}\n`);
