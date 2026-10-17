// Candidate 2: the host's own engine (JavaScriptCore under Bun) in a separate global.
//  - vm-direct:  a `node:vm` context; hooks are called as plain functions (no budget once loaded).
//  - vm-timeout: the same context, but every call goes through a precompiled `vm.Script` with `timeout` (JSC's
//                watchdog), which is the only way Bun's vm can stop a running guest.
//  - realm:      a `ShadowRealm` (only primitives and callables cross; no budget at all).

import vm from "node:vm";
import { GUEST_SRC, PRELUDE } from "./guest.ts";
import { errText, type Factory, type Guarded, type Runner } from "./runner.ts";

export function vmFactory(withTimeout: boolean): Factory {
  return (host) => {
    const sandbox: Record<string, unknown> = {
      __h_getHp: host.getHp, __h_getX: host.getX, __h_dice: host.dice, __a: new Float64Array(4), __s: "",
    };
    const ctx = vm.createContext(sandbox);
    vm.runInContext(PRELUDE, ctx, { timeout: 1000 });
    vm.runInContext(GUEST_SRC, ctx, { timeout: 1000 });
    const g = ctx as Record<string, any>;
    const args = g.__a as Float64Array;
    let budget = 1000;
    let deadline = Infinity;
    const scripts = new Map<string, vm.Script>();
    const via = (name: string, call: string) => {
      let s = scripts.get(name);
      if (!s) { s = new vm.Script(call); scripts.set(name, s); }
      // The watchdog needs a whole number of milliseconds; what is left of the slice, at least 1.
      const left = Math.max(1, Math.ceil(Math.min(budget, deadline - performance.now())));
      return s.runInContext(ctx, { timeout: left }) as number;
    };
    const run4 = (name: string, a: number, b: number, c: number, d: number) => {
      if (!withTimeout) return g[name](a, b, c, d) as number;
      args[0] = a; args[1] = b; args[2] = c; args[3] = d;
      return via(name, `${name}(__a[0], __a[1], __a[2], __a[3])`);
    };
    const runner: Runner = {
      name: withTimeout ? "vm-timeout" : "vm-direct",
      slice(ms) { budget = ms; deadline = performance.now() + ms; },
      call0() { if (withTimeout) via("onEmpty", "onEmpty()"); else g.onEmpty(); },
      call4: (a, b, c, d) => run4("onArgs", a, b, c, d),
      callObj: ev => {
        if (!withTimeout) return g.onObj({ ...ev });
        g.__ev = { ...ev };
        return via("onObj", "onObj(__ev)");
      },
      callJson: ev => {
        if (!withTimeout) return g.onJson(JSON.stringify(ev));
        g.__s = JSON.stringify(ev);
        return via("onJson", "onJson(__s)");
      },
      hook: (k, s, a, b) => run4("onHook", k, s, a, b),
      tick: t => run4("onTick", t, 0, 0, 0),
      bfs: () => (withTimeout ? via("bfs", "bfs()") : g.bfs()),
      digest: () => g.digest(),
      probeEnv: () => g.probeEnv(),
      guarded(name, budgetMs): Guarded {
        const t0 = performance.now();
        try {
          new vm.Script(`${name}(0)`).runInContext(ctx, { timeout: Math.max(1, Math.round(budgetMs)) });
          return { stopped: false, ms: performance.now() - t0, error: "" };
        } catch (e) { return { stopped: true, ms: performance.now() - t0, error: errText(e) }; }
      },
      dispose() {},
    };
    return runner;
  };
}

export const realmFactory: Factory = (host) => {
  const R = (globalThis as any).ShadowRealm;
  const realm = new R();
  realm.evaluate(PRELUDE);
  realm.evaluate(GUEST_SRC);
  realm.evaluate("(a, b, c) => { globalThis.__h_getHp = a; globalThis.__h_getX = b; globalThis.__h_dice = c; }")(
    host.getHp, host.getX, host.dice);
  const fn = (name: string) => realm.evaluate(`(...a) => ${name}(...a)`) as (...a: unknown[]) => any;
  const onEmpty = fn("onEmpty"), onArgs = fn("onArgs"), onJson = fn("onJson"), onHook = fn("onHook");
  const onTick = fn("onTick"), digest = fn("digest"), probe = fn("probeEnv");
  return {
    name: "shadowrealm",
    slice() {},
    call0: () => onEmpty(),
    call4: (a, b, c, d) => onArgs(a, b, c, d),
    callObj: ev => onJson(JSON.stringify(ev)), // objects cannot cross a ShadowRealm boundary
    callJson: ev => onJson(JSON.stringify(ev)),
    hook: (k, s, a, b) => onHook(k, s, a, b),
    tick: t => onTick(t),
    bfs: () => fn("bfs")(),
    digest: () => digest(),
    probeEnv: () => probe(),
    guarded(name) {
      // No way to interrupt a realm: running `spin` would hang the process. Recursion is the one case it survives.
      if (name !== "recurse") return { stopped: false, ms: NaN, error: "cannot be interrupted (would hang)" };
      const t0 = performance.now();
      try { fn("recurse")(0); return { stopped: false, ms: performance.now() - t0, error: "" }; }
      catch (e) { return { stopped: true, ms: performance.now() - t0, error: errText(e) }; }
    },
    dispose() {},
  };
};
