import index from "./src/index.html";
import { benchRoute } from "./tools/bench-route";

const isProduction = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT ?? 3000);

const server = Bun.serve({
  port,
  // `/__bench` (dev only; 404 in production): the shader bench's results (src/client/boot/shader-bench.ts,
  // tools/bench-route.ts).
  routes: { "/": index, "/__bench": { POST: isProduction ? () => new Response("Not found", { status: 404 }) : benchRoute } },
  development: isProduction ? false : { hmr: false, console: true },
});

console.log(`\n  Echo Strike is running at ${server.url}\n`);
