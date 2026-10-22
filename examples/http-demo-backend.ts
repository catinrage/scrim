/** Local example backend: bun examples/http-demo-backend.ts. It listens only on loopback. */
Bun.serve({
  hostname: "127.0.0.1", port: 8080,
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/profile") return Response.json({ name: url.searchParams.get("name"), coins: 100 });
    if (request.method === "POST" && url.pathname === "/match") return Response.json({ accepted: true, result: await request.json() }, { status: 201 });
    return new Response("Not found", { status: 404 });
  },
});
process.stdout.write("Demo backend: http://127.0.0.1:8080\n");
