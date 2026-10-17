/**
 * A script's engine (M10 SC3: src/script/engine/quickjs.ts): plain values cross both ways, a native's throw reaches
 * the guest, a budget in interrupts stops an endless loop at the same count every time, the memory cap stops a
 * runaway, deep recursion is a RangeError, the prelude leaves no clock and no host dice, and a module imports "scrim"
 * and nothing else.
 */
import { describe, expect, test } from "bun:test";
import { GuestError, ScriptEngine } from "../src/script/engine/quickjs";
import { PRELUDE } from "../src/script/guest/prelude";

const MB = 1024 * 1024;
const make = (memory = 16 * MB): Promise<ScriptEngine> => ScriptEngine.create({ memory, stack: 256 * 1024 });

/** A call that must throw a GuestError: the error. */
function stopped(fn: () => unknown): GuestError {
  try {
    fn();
  } catch (e) {
    if (e instanceof GuestError) return e;
    throw e;
  }
  throw new Error("it did not stop");
}

describe("the engine", () => {
  test("plain values cross both ways; a native's throw is the guest's to catch", async () => {
    const e = await make();
    e.native("twice", (n) => (n as number) * 2);
    e.native("hello", (s) => `hello ${String(s)}`);
    e.native("boom", () => {
      throw new Error("no such thing");
    });
    e.evalScript(`globalThis.__guest = { f(a, b, c, d, z) { return [__n.twice(a), __n.hello(b), c === true, d === null, z === undefined].join("|"); }, g() { try { __n.boom(); return "nothing"; } catch (x) { return "caught " + x.message; } }, h() { return { not: "plain" }; } };`, "t.js", 1000);
    expect(e.call("f", [21, "you", true, null, undefined], 1000)).toBe("42|hello you|true|true|true");
    expect(e.call("g", [], 1000)).toBe("caught no such thing");
    expect(stopped(() => e.call("h", [], 1000)).message).toContain("not plain");
    e.dispose();
    expect(e.alive).toBe(false);
  });

  test("an endless loop stops at its budget — the same count of interrupts every time — and the engine is still there", async () => {
    const counts: number[] = [];
    for (let i = 0; i < 2; i++) {
      const e = await make();
      e.evalScript(`globalThis.__guest = { spin() { let x = 0; for (;;) x = (x + 1) | 0; }, spinCaught() { try { for (;;) {} } catch (e) { return "caught"; } }, ok() { return 1; } };`, "t.js", 1000);
      const err = stopped(() => e.call("spin", [], 7));
      expect(err.stop).toBe("budget");
      counts.push(e.used);
      // (The guest cannot catch it.)
      expect(stopped(() => e.call("spinCaught", [], 5)).stop).toBe("budget");
      expect(e.call("ok", [], 5)).toBe(1);
      e.dispose();
    }
    expect(counts[0]).toBe(counts[1]!);
    expect(counts[0]).toBe(8);
  });

  test("the memory cap stops a runaway: out of memory, which the guest cannot catch", async () => {
    const e = await make(8 * MB);
    e.evalScript(`globalThis.__guest = { hog() { const keep = []; try { for (let i = 0; ; i++) keep.push("x".repeat(1000) + i); } catch (e) { return "caught"; } } };`, "t.js", 1000);
    const err = stopped(() => e.call("hog", [], 1e9));
    expect(err.stop).toBe("memory");
    expect(e.bytes).toBeLessThanOrEqual(24 * MB + 65536);
    e.dispose();
  });

  test("deep recursion is a RangeError (where: file and line)", async () => {
    const e = await make();
    e.evalScript(`globalThis.__guest = {\n  deep: function r(n) { return r(n + 1) + 1; },\n};`, "deep.js", 1000);
    const err = stopped(() => e.call("deep", [0], 1e9));
    expect(err.stop).toBe("throw");
    expect(err.message).toContain("RangeError");
    expect(err.where).toBe("deep.js:2");
  });

  test("the prelude: no Math.random, no Date, no timers, no performance; Math frozen; console to the host's log", async () => {
    const e = await make();
    const said: string[] = [];
    e.native("log", (level, text) => void said.push(`${String(level)}: ${String(text)}`));
    e.evalScript(PRELUDE, "prelude.js", 1000);
    e.evalScript(
      `globalThis.__guest = { probe() {
        const out = [];
        try { Math.random(); out.push("random!"); } catch (x) { out.push("random banned"); }
        out.push(typeof Date, typeof setTimeout, typeof performance, typeof WeakRef, typeof eval, Object.isFrozen(Math));
        console.log("hi", { a: 1 });
        return out.join(",");
      } };`,
      "t.js",
      1000,
    );
    expect(e.call("probe", [], 1000)).toBe("random banned,undefined,undefined,undefined,undefined,undefined,true");
    expect(said).toEqual(['info: hi {"a":1}']);
  });

  test("a module imports what its loader gives (\"scrim\"), and a module there is none of is an error that says so", async () => {
    const e = await make();
    e.evalScript(`globalThis.got = []; globalThis.__guest = { got() { return globalThis.got.join(","); } };`, "t.js", 1000);
    e.evalModule(`import { two } from "scrim"; globalThis.got.push(two * 21);`, "mod.js", (name) => (name === "scrim" ? "export const two = 2;" : null), 1000);
    expect(e.call("got", [], 1000)).toBe("42");
    const err = stopped(() => e.evalModule(`import { x } from "./other.js"; x();`, "bad.js", () => null, 1000));
    expect(err.message).toContain("no module");
    const thrown = stopped(() => e.evalModule(`throw new TypeError("at the top");`, "top.js", () => null, 1000));
    expect(thrown.message).toContain("TypeError: at the top");
  });
});
