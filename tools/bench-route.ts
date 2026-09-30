/**
 * The dev server's `/__bench` route (index.ts, never in production): the shader bench's results
 * (src/client/boot/shader-bench.ts) appended one JSON line each to out/bench/shader-bench.jsonl (BENCH_OUT to move
 * it), and any translated sources a result carries (`files`) written beside it under hlsl/. tools/fxc-bench.ts
 * reads them back.
 */
import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Where the results go (a JSON line per program; `out/` is not tracked). */
export const BENCH_FILE = process.env.BENCH_OUT ?? "out/bench/shader-bench.jsonl";

/** A file name the route will write: letters, digits, dot, dash, underscore only (no paths). */
export function safeFileName(name: string): string | null {
  return /^[a-zA-Z0-9_.-]{1,120}$/.test(name) && !name.startsWith(".") ? name : null;
}

export async function benchRoute(req: Request): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return new Response("bad json", { status: 400 });
  }
  const { files, ...line } = body;
  await mkdir(dirname(BENCH_FILE), { recursive: true });
  if (files && typeof files === "object") {
    const dir = join(dirname(BENCH_FILE), "hlsl");
    await mkdir(dir, { recursive: true });
    for (const [name, text] of Object.entries(files as Record<string, unknown>)) {
      const safe = safeFileName(name);
      if (safe && typeof text === "string") await Bun.write(join(dir, safe), text);
    }
  }
  await appendFile(BENCH_FILE, `${JSON.stringify({ at: new Date().toISOString(), ...line })}\n`);
  return new Response("ok");
}
