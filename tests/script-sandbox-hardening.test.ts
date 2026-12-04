/**
 * Regression tests for Track 2A (fix-script-sandbox):
 * 1. SQLite persistent worker, tight per-query/per-tick timeouts, capped external() extension, timeout error accounting.
 * 2. QuickJS Promise throw crash, load-time wall-clock backstop, single-player clock, pending job draining.
 * 3. Reserved `$` key prefix blocking (except `$screen` owner) & hiding `globalThis.__n`.
 * 4. JSON string/value/bag/saved size caps & prototype key blocking on `saved`.
 * 5. `visibilityCheck` per-tick CPU & call budget + safe deferred detach (no mid-query state mutation).
 * 6. World/soldier/actor bounds + entity cap + native work accounting, `restartScripts` timer/state reset, and derived registry eviction.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sqliteDatabases } from "../server/sqlite";
import { hostAddons, closeAddons } from "../src/client/addons";
import type { DesktopBridge } from "../src/client/desktop-api";
import { mapById } from "../src/maps";
import { GuestError, ScriptEngine } from "../src/script/engine/quickjs";
import { ScriptHost } from "../src/script/host/host";
import { MatchServer } from "../src/server/match-server";
import { ITEMS } from "../src/sim/content";
import { canSee } from "../src/sim/perception/sight";
import { encodeReplay, parseReplay, playReplay, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import { contentEntry, installEntry, pruneScriptContent } from "../src/sim/script-content";
import { hostedMatch, hostOn, NONE, run, source } from "./script-host-fixtures";
import { addAt, rangeSim } from "./sim-fixtures";

const dirs: string[] = [];
const hosts: ScriptHost[] = [];
const dbs: ReturnType<typeof sqliteDatabases>[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.close();
  for (const d of dbs.splice(0)) (d as { close?: () => void }).close?.();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const tempDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), "scrim-sandbox-"));
  dirs.push(d);
  return d;
};
const RECIPE: ReplayRecipe = { mode: "dm", map: "dust-yard", bots: [2], seed: 0x2a };

describe("Issue 1: SQLite persistent worker, tight timeouts, external cap, and timeout error accounting", () => {
  test("persistent worker bounds runaway query to ~100ms, rolls back cleanly, and keeps DB writable", () => {
    const db = sqliteDatabases(tempDir());
    dbs.push(db);
    const exec = (sql: string) => JSON.parse(db.execute("game", JSON.stringify([{ sql }])));
    expect(exec("CREATE TABLE t (x INTEGER)").error).toBeUndefined();
    const t0 = performance.now();
    const res = JSON.parse(
      db.execute(
        "game",
        JSON.stringify([
          { sql: "INSERT INTO t VALUES (1)" },
          { sql: "WITH RECURSIVE x(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM x) SELECT sum(n) FROM x" },
        ]),
      ),
    );
    const elapsed = performance.now() - t0;
    expect(res.error).toBeDefined();
    expect(elapsed).toBeLessThan(600);
    // Transaction rolled back and file is immediately readable & writable (no SQLITE_BUSY).
    expect(exec("SELECT * FROM t").results[0].rows).toEqual([]);
    expect(exec("INSERT INTO t VALUES (42)").error).toBeUndefined();
    expect(exec("SELECT * FROM t").results[0].rows).toEqual([{ x: 42 }]);
  });

  test("caught SQL timeouts increment script errors, cap per-tick SQL wait, disable at maxErrors, and replay identically", async () => {
    const db = sqliteDatabases(tempDir());
    dbs.push(db);
    const slowCode = `import { database, hook, store } from "scrim";
      hook("postStep", () => {
        let errs = 0;
        for (let i = 0; i < 4; i++) {
          try {
            database.query("WITH RECURSIVE x(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM x) SELECT sum(n) FROM x");
          } catch { errs++; }
        }
        store.set("errs", (store.get("errs") ?? 0) + errs);
      });`;
    const h = await hostedMatch(RECIPE, [source("slowsql", slowCode)], { database: db, maxErrors: 3 });
    hosts.push(h.host);
    const recorder = new ReplayRecorder(h.sim, RECIPE);
    const t0 = performance.now();
    h.sim.step(NONE);
    recorder.record(NONE);
    const tickElapsed = performance.now() - t0;
    // Per-tick SQL wait is tightly bounded (not 4 * 1000ms = 4000ms) and script is disabled after 3 caught timeouts!
    expect(tickElapsed).toBeLessThan(800);
    expect(h.sim.scripts.has("slowsql")).toBe(false);
    expect(h.sim.state.scripts!.bags.slowsql!.host!.errors).toBe(3);
    const tape = parseReplay(encodeReplay(recorder.replay()));
    expect(playReplay(tape, mapById, undefined, await ScriptHost.resolver(tape.scripts!, { maxErrors: 3 }))).toMatchObject({ ok: true, final: tape.final });
  });

  test("ScriptEngine.external() caps deadline extension so runaway external wait cannot bypass wallMs", async () => {
    let now = 0;
    const h = await hostedMatch(
      RECIPE,
      [
        source(
          "slowext",
          `import { database, hook, store } from "scrim";
          hook("postStep", () => { database.query("SELECT 1"); let sum = 0; for (let i = 0; i < 20000; i++) sum += i; store.set("sum", sum); });`,
        ),
      ],
      {
        clock: () => now,
        wallMs: 100,
        budgets: { call: 1_000_000, tick: 1_000_000 },
        database: {
          execute: () => {
            now += 2000;
            return JSON.stringify({ results: [{ rows: [{ v: 1 }], changes: 0, lastInsertRowid: 0 }] });
          },
        },
      },
    );
    hosts.push(h.host);
    h.sim.step(NONE);
    expect(h.host.status()[0]!.running).toBe(false);
    expect(h.sim.scripts.has("slowext")).toBe(false);
  });
});

describe("Issue 2: QuickJS Promise throw crash, load-time wall clock, pending jobs, single-player clock", () => {
  test("throwing a Promise in guest call or module load returns GuestError without crashing host", async () => {
    const e = await ScriptEngine.create({ memory: 8 * 1024 * 1024, stack: 256 * 1024 });
    try {
      e.evalScript(`globalThis.__guest = { boom() { throw Promise.resolve(1); } };`, "t.js", 1000);
      expect(() => e.call("boom", [], 1000)).toThrow(GuestError);
      expect(() => e.evalModule(`throw Promise.resolve("top");`, "m.js", () => null, 1000)).toThrow(GuestError);
    } finally {
      e.dispose();
    }
  });

  test("evalScript and evalModule enforce wall-clock backstop when clock is provided", async () => {
    let now = 0;
    const e = await ScriptEngine.create({ memory: 8 * 1024 * 1024, stack: 256 * 1024, clock: () => (now += 100) });
    try {
      let err1: unknown;
      try {
        e.evalScript(`for (let i = 0; i < 1e8; i++) {}`, "s.js", 1_000_000, 50);
      } catch (x) {
        err1 = x;
      }
      expect(err1).toBeInstanceOf(GuestError);
      expect((err1 as GuestError).stop).toBe("wall");

      let err2: unknown;
      try {
        e.evalModule(`for (let i = 0; i < 1e8; i++) {}`, "m.js", () => null, 1_000_000, 50);
      } catch (x) {
        err2 = x;
      }
      expect(err2).toBeInstanceOf(GuestError);
      expect((err2 as GuestError).stop).toBe("wall");
    } finally {
      e.dispose();
    }
  });

  test("call() drains resolved Promise jobs and bounds infinite Promise chains under the call budget", async () => {
    const e = await ScriptEngine.create({ memory: 8 * 1024 * 1024, stack: 256 * 1024 });
    try {
      e.evalScript(
        `globalThis.ran = 0;
         globalThis.__guest = {
           once() { Promise.resolve().then(() => { globalThis.ran++; }); return globalThis.ran; },
           getRan() { return globalThis.ran; },
           loop() { function f() { Promise.resolve().then(f); } f(); return 1; },
         };`,
        "p.js",
        1000,
      );
      expect(e.call("once", [], 1000)).toBe(0);
      expect(e.call("getRan", [], 1000)).toBe(1);
      let err: unknown;
      try {
        e.call("loop", [], 20);
      } catch (x) {
        err = x;
      }
      expect(err).toBeInstanceOf(GuestError);
      expect((err as GuestError).stop).toBe("budget");
    } finally {
      e.dispose();
    }
  });

  test("single-player hostAddons passes wall clock to ScriptHost", async () => {
    const bridge = {
      addons: {
        list: async () => ["wall-sp.js"],
        read: async () => `import { hook, store } from "scrim";
          hook("postStep", () => { let x = 0; for (let i = 0; i < 200000; i++) x += i; store.set("x", x); });`,
      },
    } as unknown as DesktopBridge;
    const server = new MatchServer({ mode: "dm", map: mapById("dust-yard"), bots: [1], seed: 9 });
    const origNow = performance.now.bind(performance);
    let fakeNow = 0;
    try {
      hostAddons(server, ["wall-sp.js"], bridge);
      for (let i = 0; i < 50 && !server.sim.scripts.has("wall-sp"); i++) await Bun.sleep(20);
      expect(server.sim.scripts.has("wall-sp")).toBe(true);
      // Advance performance.now rapidly so a short loop (well under call interrupt budget 20) trips the wall-clock backstop.
      (performance as { now: () => number }).now = () => (fakeNow += 500);
      server.sim.step(NONE);
      expect(server.sim.state.scripts!.bags["wall-sp"]!.host!.off).toBe("ran past the wall clock");
      expect(server.sim.scripts.has("wall-sp")).toBe(false);
    } finally {
      (performance as { now: () => number }).now = origNow;
      closeAddons(server);
      server.close();
    }
  });
});

describe("Issue 3: Reserved $ key blocking & hidden globalThis.__n", () => {
  test("all $-prefixed keys are blocked in dSet/show except player $screen with owner visibility", async () => {
    const sim = rangeSim();
    const s = addAt(sim, 5, 4);
    const h = await hostOn(sim, [
      source(
        "dollar",
        `import { store, saved, show, players, screen } from "scrim";
         const p = players.all()[0];
         const blocked = [];
         for (const [label, fn] of [
           ["store:$actors", () => store.set("$actors", [1, 2, 3])],
           ["store:$sqlCursor", () => store.set("$sqlCursor", 0)],
           ["store:$future", () => store.set("$future", true)],
           ["store:$screen", () => store.set("$screen", {})],
           ["saved:$x", () => saved.set("$x", 1)],
           ["player:$actors", () => p.data.set("$actors", [1])],
           ["show:$actors", () => show("$actors", "public")],
           ["show:$screen:public", () => show("$screen", "public")],
           ["show:$future", () => show("$future", "public")],
         ]) {
           try { fn(); } catch { blocked.push(label); }
         }
         screen.set(p, { title: "OK", phase: "active", stage: 1, stageLabel: "W", remaining: 1, total: 1, deadline: 0, balance: 0, currency: "C", objective: "O" });
         store.set("blocked", blocked);
         store.set("hasN", "__n" in globalThis || typeof globalThis.__n !== "undefined");`,
      ),
    ]);
    hosts.push(h.host);
    const bag = sim.state.scripts!.bags.dollar!;
    expect((bag.data.blocked as string[]).length).toBe(9);
    expect(bag.data.$actors).toBeUndefined();
    expect(bag.data.$sqlCursor).toBeUndefined();
    expect(bag.data.hasN).toBe(false);
    expect(bag.soldiers[String(s.id)]?.$screen).toBeDefined();
    expect(bag.shown.$screen).toBe("owner");
  });
});

describe("Issue 4: JSON/bag/saved byte caps & prototype key guard on saved", () => {
  test("oversized strings, oversized values, bag/saved byte exhaustion, and prototype keys on saved are rejected", async () => {
    const sim = rangeSim();
    const h = await hostOn(sim, [
      source(
        "bounds",
        `import { store, saved } from "scrim";
         const rejected = [];
         const tryOp = (name, fn) => { try { fn(); } catch { rejected.push(name); } };
         tryOp("long-str", () => store.set("s", "a".repeat(20_000)));
         tryOp("big-val", () => store.set("big", Array.from({ length: 20 }, () => "b".repeat(10_000))));
         tryOp("saved-proto", () => saved.set("__proto__", { polluted: 1 }));
         tryOp("saved-ctor", () => saved.set("constructor", 1));
         tryOp("saved-prototype", () => saved.set("prototype", 1));
         // Try to fill bag past 512 KB across many keys.
         let bagRejected = false;
         for (let i = 0; i < 60; i++) {
           try { store.set("k" + i, "c".repeat(15_000)); } catch { bagRejected = true; break; }
         }
         if (bagRejected) rejected.push("bag-cap");
         // Try to fill saved past 256 KB across many keys.
         let savedRejected = false;
         for (let i = 0; i < 30; i++) {
           try { saved.set("sv" + i, "d".repeat(15_000)); } catch { savedRejected = true; break; }
         }
         if (savedRejected) rejected.push("saved-cap");
         // Clear temporary keys and store result.
         for (let i = 0; i < 60; i++) store.set("k" + i, undefined);
         store.set("rejected", rejected);`,
      ),
    ]);
    hosts.push(h.host);
    const bag = sim.state.scripts!.bags.bounds!;
    expect(bag.data.rejected).toEqual(["long-str", "big-val", "saved-proto", "saved-ctor", "saved-prototype", "bag-cap", "saved-cap"]);
    expect(Object.hasOwn(bag.host!.saved, "constructor")).toBe(false);
    expect(Object.hasOwn(bag.host!.saved, "prototype")).toBe(false);
  });
});

describe("Issue 5: visibilityCheck CPU/call budget and safe deferred stop", () => {
  test("heavy visibilityCheck exhausts per-tick query budget and skips remaining pairs without touching tick budget", async () => {
    const sim = rangeSim();
    const a = addAt(sim, 5, 4);
    const b = addAt(sim, 7, 4, { team: 1 });
    const h = await hostOn(
      sim,
      [
        source(
          "vis-heavy",
          `import { hook, store } from "scrim";
           let calls = 0;
           hook("beforeVisibilityCheck", () => {
             calls++;
             for (let i = 0; i < 200000; i++) {}
             return null;
           });
           hook("postStep", () => store.set("ran", calls));`,
        ),
      ],
      { budgets: { call: 10, tick: 20 }, maxErrors: 100 },
    );
    hosts.push(h.host);
    let hidden = 0;
    let visible = 0;
    for (let i = 0; i < 20; i++) {
      if (canSee(sim, a, b)) visible++;
      else hidden++;
    }
    // Once query budget is exhausted, remaining calls return neutral base visibility (true) without burning CPU.
    expect(visible).toBeGreaterThan(0);
    // Simulation tick hook still gets its own full tick budget!
    sim.step(NONE);
    expect(sim.state.scripts!.bags["vis-heavy"]!.data.ran).toBeLessThan(20);
  });

  test("fast visibilityCheck respects per-tick call cap (512)", async () => {
    const sim = rangeSim();
    const a = addAt(sim, 5, 4);
    const b = addAt(sim, 7, 4, { team: 1 });
    const h = await hostOn(sim, [
      source("vis-many", `import { hook } from "scrim"; hook("beforeVisibilityCheck", () => null);`),
    ]);
    hosts.push(h.host);
    let hidden = 0;
    let visible = 0;
    for (let i = 0; i < 600; i++) {
      if (canSee(sim, a, b)) visible++;
      else hidden++;
    }
    expect(hidden).toBe(512);
    expect(visible).toBe(88);
  });

  test("throwing visibilityCheck stops safely without mutating state mid-query and detaches on next tick", async () => {
    const sim = rangeSim();
    const a = addAt(sim, 5, 4);
    const b = addAt(sim, 7, 4, { team: 1 });
    const h = await hostOn(
      sim,
      [
        source(
          "vis-crash",
          `import { hook, players } from "scrim";
           players.spawn(0, "soldier", "OwnedBot", 6, 4);
           hook("beforeVisibilityCheck", () => { throw new Error("vis boom"); });`,
        ),
      ],
      { maxErrors: 2 },
    );
    hosts.push(h.host);
    const soldiersBefore = sim.state.soldiers.length;
    const hashBefore = sim.stateHash();
    canSee(sim, a, b);
    canSee(sim, a, b);
    // Stopped immediately (no further calls), but state was NOT mutated mid-query!
    expect(h.host.status()[0]!.running).toBe(false);
    expect(sim.state.soldiers.length).toBe(soldiersBefore);
    expect(sim.stateHash()).toBe(hashBefore);
    // On the next tick, deferred detach runs cleanly and removes the script + its owned bot.
    sim.step(NONE);
    expect(sim.scripts.has("vis-crash")).toBe(false);
    expect(sim.state.soldiers.some((s) => s.name === "OwnedBot")).toBe(false);
  });
});

describe("Issue 6: bounds, entity cap, native work, restartScripts, and registry eviction", () => {
  test("world spawns enforce map bounds and 512 entity cap; teleport and moveTo reject out-of-bounds; native work is bounded", async () => {
    const sim = rangeSim();
    addAt(sim, 5, 4);
    const h = await hostOn(sim, [
      source(
        "world-limits",
        `import { players, world, store, after } from "scrim";
         const p = players.all()[0];
         const out = {};
         out.tpOob = p.teleport(1e100, 1e100);
         out.tpNeg = p.teleport(-1, 4);
         out.pAt = [p.x, p.y];
         out.spawnOob = world.spawnItem("ak47", 1e100, 5);
         out.placeOob = world.place("mg", -5, 5, 0);
         const okId = world.spawnItem("ak47", 6, 4);
         const e = world.entity(okId);
         out.moveOob = e.moveTo(1e100, 4);
         out.eAt = [e.x, e.y];
         store.set("out", out);
         // Check native work budget stops blast spam inside a single callback.
         let hitBudget = false;
         after(1 / 64, () => {
           try {
             for (let i = 0; i < 500; i++) world.blast(6, 4, 1, 1);
           } catch (err) {
             hitBudget = String(err).includes("native work");
           }
         });
         after(2 / 64, () => store.set("blastCapped", hitBudget));`,
      ),
    ]);
    hosts.push(h.host);
    run(sim, 3);
    const data = sim.state.scripts!.bags["world-limits"]!.data;
    expect(data.out).toEqual({
      tpOob: false,
      tpNeg: false,
      pAt: [5, 4],
      spawnOob: -1,
      placeOob: false,
      moveOob: false,
      eAt: [6, 4],
    });
    expect(data.blastCapped).toBe(true);

    // Check 512 entity cap across multiple ticks.
    const sim2 = rangeSim();
    const h2 = await hostOn(sim2, [
      source(
        "spawn-cap",
        `import { hook, world, store } from "scrim";
         hook("postStep", () => {
           let spawned = 0;
           for (let i = 0; i < 100; i++) {
             if (world.spawnItem("ak47", 6, 4) >= 0) spawned++;
           }
           store.set("last", spawned);
         });`,
      ),
    ]);
    hosts.push(h2.host);
    run(sim2, 10);
    expect(sim2.state.entities.filter((e) => !e.dead).length).toBeLessThanOrEqual(512);
    expect(sim2.state.scripts!.bags["spawn-cap"]!.data.last).toBe(0);
  });

  test("restartScripts re-bases repeating timers, drops one-shot timers, clears zones/events/errors/rng, and preserves user data", async () => {
    const sim = rangeSim({ seed: 19 });
    const h = await hostOn(sim, [
      source(
        "restart-check",
        `import { after, every, store, world, tick, dice } from "scrim";
         store.set("keep", "yes");
         world.zone("old", { x: 5, y: 4, r: 1 });
         every(0.25, () => store.set("ticks", (store.get("ticks") ?? 0) + 1));
         after(5, () => store.set("staleShot", true));`,
      ),
    ]);
    hosts.push(h.host);
    // Advance 200 ticks so timers are scheduled past tick 200.
    run(sim, 200);
    const bagBefore = sim.state.scripts!.bags["restart-check"]!;
    bagBefore.host!.errors = 2;
    expect(bagBefore.data.ticks).toBe(12);
    expect(sim.state.scripts!.zones.length).toBe(1);

    sim.reset();
    const bagAfter = sim.state.scripts!.bags["restart-check"]!;
    expect(bagAfter.data.keep).toBe("yes");
    expect(sim.state.scripts!.zones).toEqual([]);
    expect(bagAfter.host!.errors).toBe(0);
    // One-shot timer dropped; repeating timer re-based to tick 16 (not stuck at 208!).
    expect(bagAfter.host!.timers).toHaveLength(1);
    expect(bagAfter.host!.timers[0]!.at).toBe(16);

    run(sim, 32);
    // Repeating timer fired twice immediately after reset (ticks 16 and 32)!
    expect(bagAfter.data.ticks).toBe(14);
    expect(bagAfter.data.staleShot).toBeUndefined();
  });

  test("derived registry definitions are cleaned up on host close and evict stale entries past 4096", async () => {
    pruneScriptContent();
    const baseline = ITEMS.derivedCount;
    // 1. Host close removes its match's derived definitions while preserving concurrent hosts' definitions.
    const a = await hostOn(rangeSim(), [
      source("evict-a", `import { items, store } from "scrim"; store.set("gun", items.define("g", { extends: "ak47", name: "Gun A", damage: 33 }));`),
    ]);
    const b = await hostOn(rangeSim(), [
      source("evict-b", `import { items, store } from "scrim"; store.set("gun", items.define("g", { extends: "ak47", name: "Gun B", damage: 44 }));`),
    ]);
    const idA = String(a.sim.state.scripts!.bags["evict-a"]!.data.gun);
    const idB = String(b.sim.state.scripts!.bags["evict-b"]!.data.gun);
    expect(ITEMS.has(idA)).toBe(true);
    expect(ITEMS.has(idB)).toBe(true);
    a.host.close();
    expect(ITEMS.has(idA)).toBe(false);
    expect(ITEMS.has(idB)).toBe(true);
    b.host.close();
    expect(ITEMS.has(idB)).toBe(false);

    // 2. Installing > 4096 unpinned definitions across matches evicts stale ones instead of throwing permanently.
    const active = await hostOn(rangeSim(), [
      source("pinned", `import { items, store } from "scrim"; store.set("gun", items.define("stay", { extends: "ak47", name: "Pinned", damage: 77 }));`),
    ]);
    hosts.push(active.host);
    const pinnedId = String(active.sim.state.scripts!.bags.pinned!.data.gun);
    let lastId = "";
    for (let i = 0; i < 4150; i++) {
      const e = contentEntry("churn", "item", "w", { extends: "ak47", name: `Churn ${i}`, damage: 10 + (i % 4000) });
      installEntry(e);
      lastId = e.id;
    }
    expect(ITEMS.has(pinnedId)).toBe(true);
    expect(ITEMS.has(lastId)).toBe(true);
    expect(ITEMS.derivedCount).toBeLessThanOrEqual(4096);
    active.host.close();
    pruneScriptContent();
    expect(ITEMS.has(pinnedId)).toBe(false);
    expect(ITEMS.has(lastId)).toBe(false);
    expect(ITEMS.derivedCount).toBeLessThanOrEqual(baseline);
  });
});
