import index from "./src/index.html";

const isProduction = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT ?? 3000);

const server = Bun.serve({
  port,
  routes: { "/": index },
  development: isProduction ? false : { hmr: false, console: true },
});

console.log(`\n  Echo Strike is running at ${server.url}\n`);
