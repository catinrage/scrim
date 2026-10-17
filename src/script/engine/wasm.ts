/// <reference path="./quickjs-wasm.d.ts" />
/**
 * The QuickJS-ng wasm, compiled once a process (SC1: 3 ms to instantiate it per script after that). Imported as a file
 * so that `bun build --compile` embeds it (the dedicated server's program) and the page's bundle ships it beside
 * itself (tools/shipped.ts): in Bun its path is read, in Node (a V8 check) too, in a page it is fetched.
 */
import wasmFile from "@jitl/quickjs-ng-wasmfile-release-sync/wasm" with { type: "file" };

let compiled: Promise<WebAssembly.Module> | null = null;

/** Node's `fs/promises`, where there is a Node (or a Bun): got without an import, so the page's bundle names none. */
type ReadFile = (path: string) => Promise<Uint8Array>;
function nodeRead(): ReadFile | null {
  const p = (globalThis as { process?: { getBuiltinModule?: (name: string) => unknown } }).process;
  const fs = p?.getBuiltinModule?.("fs/promises") as { readFile?: ReadFile } | undefined;
  return fs?.readFile ?? null;
}

async function bytesOf(file: string): Promise<BufferSource> {
  const bun = (globalThis as { Bun?: { file(path: string): { arrayBuffer(): Promise<ArrayBuffer> } } }).Bun;
  if (bun) return bun.file(file).arrayBuffer();
  const read = nodeRead();
  if (read) return (await read(file)) as unknown as BufferSource;
  const res = await fetch(file);
  if (!res.ok) throw new Error(`The script engine could not be fetched (${res.status} ${file})`);
  return res.arrayBuffer();
}

/** The compiled module (the first call compiles it). */
export function quickjsWasm(): Promise<WebAssembly.Module> {
  compiled ??= bytesOf(wasmFile).then((b) => WebAssembly.compile(b));
  return compiled;
}
