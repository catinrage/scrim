// Candidate 1: QuickJS compiled to WebAssembly (quickjs-emscripten 0.32, sync build). The wasm is compiled once per
// process; every script gets its own instance with its own linear memory (a `WebAssembly.Memory` whose `maximum` is
// the script's cap: past it, malloc fails and QuickJS throws "out of memory"), a stack limit, and an interrupt handler
// that ends a call once the slice's deadline has passed.
// QuickJS's own `setMemoryLimit` cannot be trusted in this build: without malloc_usable_size it counts 8 bytes per
// allocation whatever its size (a 4 MB limit let 120 MB of strings through). Linear memory never shrinks, so a script
// stopped for memory loses its instance.

import { newQuickJSWASMModuleFromVariant, newVariant, type QuickJSContext, type QuickJSHandle } from "quickjs-emscripten-core";
import qjsVariant from "@jitl/quickjs-wasmfile-release-sync";
import ngVariant from "@jitl/quickjs-ng-wasmfile-release-sync";
// Imported as files so that `bun build --compile` embeds them.
import qjsWasm from "@jitl/quickjs-wasmfile-release-sync/wasm" with { type: "file" };
import ngWasm from "@jitl/quickjs-ng-wasmfile-release-sync/wasm" with { type: "file" };
import { GUEST_SRC, PRELUDE } from "./guest.ts";
import { errText, type Ev, type Factory, type Guarded, type Runner } from "./runner.ts";

export type QjsFlavour = "quickjs" | "quickjs-ng";

const PAGE = 65536;
const compiled = new Map<QjsFlavour, Promise<WebAssembly.Module>>();
function wasmModule(flavour: QjsFlavour): Promise<WebAssembly.Module> {
  let m = compiled.get(flavour);
  if (!m) {
    const path = flavour === "quickjs-ng" ? ngWasm : qjsWasm;
    m = import("node:fs/promises").then(fs => fs.readFile(path)).then(b => WebAssembly.compile(b)); // Bun or Node
    compiled.set(flavour, m);
  }
  return m;
}

async function instantiate(flavour: QjsFlavour, memBytes: number) {
  const module = await wasmModule(flavour);
  // The instance starts at 16 MB (the build's INITIAL_MEMORY); the script's cap comes on top.
  const memory = new WebAssembly.Memory({ initial: 256, maximum: 256 + Math.ceil(memBytes / PAGE) });
  const base = flavour === "quickjs-ng" ? ngVariant : qjsVariant;
  const qjs = await newQuickJSWASMModuleFromVariant(newVariant(base, { wasmModule: module, wasmMemory: memory }));
  return { qjs, memory };
}

export function quickjsFactory(flavour: QjsFlavour = "quickjs"): Factory {
  return async (host, opts) => {
    const { qjs, memory } = await instantiate(flavour, opts.memBytes);
    const rt = qjs.newRuntime();
    rt.setMaxStackSize(opts.stackBytes);
    let deadline = Infinity;
    let interrupts = 0;
    rt.setInterruptHandler(() => {
      interrupts++;
      return performance.now() > deadline;
    });
    const vm: QuickJSContext = rt.newContext();

    const num = (n: number) => vm.newNumber(n);
    const expose = (name: string, f: (n: number) => number) => {
      const h = vm.newFunction(name, a => num(f(vm.getNumber(a))));
      vm.setProp(vm.global, name, h);
      h.dispose();
    };
    expose("__h_getHp", host.getHp);
    expose("__h_getX", host.getX);
    const dice = vm.newFunction("__h_dice", () => num(host.dice()));
    vm.setProp(vm.global, "__h_dice", dice);
    dice.dispose();

    for (const [src, file] of [[PRELUDE, "prelude.js"], [GUEST_SRC, "guest.js"]] as const) {
      vm.unwrapResult(vm.evalCode(src, file)).dispose();
    }
    const fns = new Map<string, QuickJSHandle>();
    const fn = (name: string) => {
      let h = fns.get(name);
      if (!h) { h = vm.getProp(vm.global, name); fns.set(name, h); }
      return h;
    };

    const call = (name: string, args: QuickJSHandle[]): QuickJSHandle => {
      const r = vm.callFunction(fn(name), vm.undefined, args);
      for (const a of args) a.dispose();
      if (r.error) { const e = vm.dump(r.error); r.error.dispose(); throw new Error(JSON.stringify(e)); }
      return r.value;
    };
    const callNum = (name: string, args: QuickJSHandle[]): number => {
      const v = call(name, args);
      const n = vm.getNumber(v);
      v.dispose();
      return n;
    };
    const objOf = (ev: Ev) => {
      const o = vm.newObject();
      for (const k of ["victim", "attacker", "amount", "armor"] as const) {
        const v = num(ev[k]);
        vm.setProp(o, k, v);
        v.dispose();
      }
      return o;
    };

    const runner: Runner & { interrupts(): number; heapMB(): number } = {
      name: flavour,
      interrupts: () => interrupts,
      heapMB: () => memory.buffer.byteLength / 2 ** 20,
      slice(budgetMs) { deadline = performance.now() + budgetMs; },
      call0() { call("onEmpty", []).dispose(); },
      call4: (a, b, c, d) => callNum("onArgs", [num(a), num(b), num(c), num(d)]),
      callObj: ev => callNum("onObj", [objOf(ev)]),
      callJson: ev => callNum("onJson", [vm.newString(JSON.stringify(ev))]),
      hook: (k, s, a, b) => callNum("onHook", [num(k), num(s), num(a), num(b)]),
      tick: t => callNum("onTick", [num(t)]),
      bfs: () => callNum("bfs", []),
      digest: () => callNum("digest", []),
      probeEnv() { const v = call("probeEnv", []); const s = vm.getString(v); v.dispose(); return s; },
      guarded(name, budgetMs): Guarded {
        const t0 = performance.now();
        deadline = t0 + budgetMs;
        try { call(name, [num(0)]).dispose(); return { stopped: false, ms: performance.now() - t0, error: "" }; }
        catch (e) { return { stopped: true, ms: performance.now() - t0, error: errText(e) }; }
        finally { deadline = Infinity; }
      },
      dispose() { for (const h of fns.values()) h.dispose(); vm.dispose(); rt.dispose(); },
    };
    return runner;
  };
}
