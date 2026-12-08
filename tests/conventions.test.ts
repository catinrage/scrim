import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { posix } from "node:path";

const ROOT = `${import.meta.dir}/..`;

async function sources(pattern: string): Promise<{ path: string; text: string }[]> {
  const out: { path: string; text: string }[] = [];
  for await (const raw of new Glob(pattern).scan({ cwd: ROOT })) {
    const path = raw.replaceAll("\\", "/");
    out.push({ path, text: await Bun.file(`${ROOT}/${path}`).text() });
  }
  return out;
}

const importsOf = (text: string): string[] => [...text.matchAll(/(?:import|export)[^;]*?from\s+"([^"]+)"/g)].map((m) => m[1]!);

/** The core modules the sim may use: pure, no DOM, no clock, no Math.random (checked below). */
const PURE_CORE = new Set(["src/core/events", "src/core/rng", "src/core/math", "src/core/smath", "src/core/light-cone", "src/core/integrity"]);

/**
 * Where an import of `spec` from the file at `from` (a path from the project root) leads, without its `.ts`
 * extension; null for a bare specifier (a package, `node:` or `bun:`), which the sim never imports.
 */
function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith("./") && !spec.startsWith("../")) return null;
  return posix.normalize(posix.join(posix.dirname(from), spec)).replace(/\.ts$/, "");
}

/** A sim module may import anything under src/sim/ (any folder) and the pure core modules. */
function simMayImport(from: string, spec: string): boolean {
  const target = resolveImport(from, spec);
  return target !== null && (target.startsWith("src/sim/") || PURE_CORE.has(target));
}

describe("project conventions", () => {
  test("the sim imports only itself (any folder under src/sim) and the pure core modules (no DOM, WebGL or client code)", async () => {
    for (const { path, text } of await sources("src/sim/**/*.ts")) {
      for (const spec of importsOf(text)) {
        if (!simMayImport(path, spec)) throw new Error(`${path} imports "${spec}"`);
      }
    }
  });

  test("the sim's import rule resolves paths: folders inside the sim pass, anything outside it fails", () => {
    const cases: readonly (readonly [string, string, boolean])[] = [
      ["src/sim/sim.ts", "./world/world", true],
      ["src/sim/items/trigger.ts", "../world/entity", true],
      ["src/sim/items/trigger.ts", "./behaviours.ts", true],
      ["src/sim/content/items/rifles.ts", "../../registry", true],
      ["src/sim/sim.ts", "../core/math", true],
      ["src/sim/items/trigger.ts", "../../core/smath", true],
      ["src/sim/items/trigger.ts", "../../core/rng", true],
      ["src/sim/sim.ts", "../core/noise", false],
      ["src/sim/sim.ts", "../core/input", false],
      // (A build's number is no part of a match: core/build-info.ts.)
      ["src/sim/sim.ts", "../core/build-info", false],
      ["src/sim/items/trigger.ts", "../../core/input", false],
      ["src/sim/items/trigger.ts", "../../client/aim", false],
      ["src/sim/world/world.ts", "../../render/frame", false],
      ["src/sim/sim.ts", "../simulation/x", false],
      ["src/sim/sim.ts", "bun", false],
      ["src/sim/sim.ts", "node:fs", false],
    ];
    for (const [from, spec, ok] of cases) expect({ from, spec, ok: simMayImport(from, spec) }).toEqual({ from, spec, ok });
  });

  test("the sim and the core modules it uses never read the clock or Math.random", async () => {
    const files = [...(await sources("src/sim/**/*.ts")), ...(await sources("src/core/{events,rng,math,smath,light-cone}.ts")), ...(await sources("src/core/smath/*.ts"))];
    for (const { path, text } of files) {
      const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect({ path, bad: /Math\.random|performance\.now|Date\.now|new Date\(|document\.|window\./.test(code) }).toEqual({ path, bad: false });
    }
  });

  // (The replay file — src/replay: what the server's recorder writes and whoever keeps tapes reads — is held to the same.)
  test("the server, the link and the replay file are plain TypeScript: they import the sim, the pure core and each other — nothing of the client, the page or Bun", async () => {
    const files = [...(await sources("src/server/**/*.ts")), ...(await sources("src/net/**/*.ts")), ...(await sources("src/replay/**/*.ts"))];
    expect(files.length).toBeGreaterThanOrEqual(11);
    for (const { path, text } of files) {
      for (const spec of importsOf(text)) {
        const target = resolveImport(path, spec);
        const ok = target !== null && (["src/sim/", "src/net/", "src/server/", "src/replay/"].some((dir) => target.startsWith(dir)) || PURE_CORE.has(target));
        if (!ok) throw new Error(`${path} imports "${spec}"`);
      }
      const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect({ path, bad: /Math\.random|performance\.now|Date\.now|new Date\(|document\.|window\.|requestAnimationFrame|setTimeout|setInterval|\bBun\./.test(code) }).toEqual({ path, bad: false });
    }
  });

  test("the renderer never imports upward from client, ui, audio, or server (M4.4 layer boundary)", async () => {
    for (const { path, text } of await sources("src/render/**/*.ts")) {
      for (const spec of importsOf(text)) {
        const target = resolveImport(path, spec);
        if (target && ["src/client/", "src/ui/", "src/audio/", "src/server/", "src/maps/"].some((dir) => target.startsWith(dir))) {
          throw new Error(`${path} imports "${spec}" (${target}) — src/render/ must stay independent of client/ui/audio/server/maps`);
        }
      }
    }
  });

  test("no runtime import cycles outside src/sim and leaf registries stay acyclic (M4.5)", async () => {
    const all = await sources("src/**/*.ts");
    const fileSet = new Set(all.map((f) => f.path));
    const resolveFile = (from: string, spec: string): string | null => {
      const base = resolveImport(from, spec);
      if (!base) return null;
      if (fileSet.has(`${base}.ts`)) return `${base}.ts`;
      if (fileSet.has(`${base}/index.ts`)) return `${base}/index.ts`;
      return null;
    };
    const adj = new Map<string, string[]>();
    for (const { path, text } of all) {
      const clean = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      const edges: string[] = [];
      for (const m of clean.matchAll(/(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)"/g)) {
        const tgt = resolveFile(path, m[1]!);
        if (tgt) edges.push(tgt);
      }
      adj.set(path, edges);
    }
    let idx = 0;
    const index = new Map<string, number>();
    const low = new Map<string, number>();
    const onStack = new Set<string>();
    const stack: string[] = [];
    const sccs: string[][] = [];
    const dfs = (v: string): void => {
      index.set(v, idx);
      low.set(v, idx);
      idx++;
      stack.push(v);
      onStack.add(v);
      for (const w of adj.get(v) ?? []) {
        if (!index.has(w)) {
          dfs(w);
          low.set(v, Math.min(low.get(v)!, low.get(w)!));
        } else if (onStack.has(w)) {
          low.set(v, Math.min(low.get(v)!, index.get(w)!));
        }
      }
      if (low.get(v) === index.get(v)) {
        const comp: string[] = [];
        while (true) {
          const w = stack.pop()!;
          onStack.delete(w);
          comp.push(w);
          if (w === v) break;
        }
        if (comp.length > 1) sccs.push(comp.sort());
      }
    };
    for (const { path } of all) if (!index.has(path)) dfs(path);

    const leafRegistries = new Set([
      "src/sim/world/kind-registry.ts",
      "src/sim/teams/mode-registry.ts",
      "src/sim/build/work-registry.ts",
      "src/sim/items/behaviour-registry.ts",
      "src/sim/brain-registry.ts",
    ]);
    const outsideSimCycles: string[] = [];
    const leafCycles: string[] = [];
    let simCycleFiles = 0;
    for (const comp of sccs) {
      for (const f of comp) {
        if (!f.startsWith("src/sim/")) outsideSimCycles.push(f);
        else simCycleFiles++;
        if (leafRegistries.has(f)) leafCycles.push(f);
      }
    }
    expect(outsideSimCycles).toEqual([]);
    expect(leafCycles).toEqual([]);
    // Ratchet ceiling for remaining internal sim cycles (down from 293 files across 8 SCCs).
    expect(simCycleFiles).toBeLessThanOrEqual(77);
  });

  test("the engine <- kits <- games layer boundaries only point downward (M4.4 / D9)", async () => {
    for (const { path, text } of await sources("src/engine/**/*.ts")) {
      for (const spec of importsOf(text)) {
        const target = resolveImport(path, spec);
        if (target && ["src/kits/", "src/games/", "src/maps/", "src/custom-games/", "src/client/", "src/ui/"].some((dir) => target.startsWith(dir))) {
          throw new Error(`${path} imports "${spec}" (${target}) — src/engine/ must never depend on kits, games, maps, client, or ui`);
        }
      }
    }
    for (const { path, text } of await sources("src/kits/**/*.ts")) {
      for (const spec of importsOf(text)) {
        const target = resolveImport(path, spec);
        if (target && ["src/games/", "src/maps/", "src/custom-games/", "src/client/", "src/ui/"].some((dir) => target.startsWith(dir))) {
          throw new Error(`${path} imports "${spec}" (${target}) — src/kits/ must never depend on games, maps, client, or ui`);
        }
      }
    }
    for (const { path, text } of await sources("src/games/**/*.ts")) {
      for (const spec of importsOf(text)) {
        const target = resolveImport(path, spec);
        if (target && ["src/render/", "src/client/", "src/ui/"].some((dir) => target.startsWith(dir))) {
          throw new Error(`${path} imports "${spec}" (${target}) — src/games/ definitions must stay client/renderer-agnostic`);
        }
      }
    }
  });

  test("no console.log in game code (tools may log)", async () => {
    for (const { path, text } of await sources("src/**/*.ts")) expect({ path, log: text.includes("console.log") }).toEqual({ path, log: false });
  });

  test("modules stay under 800 lines", async () => {
    for (const { path, text } of await sources("{src,tools,tests}/**/*.ts")) {
      expect({ path, big: text.split("\n").length > 800 }).toEqual({ path, big: false });
    }
  });

  test("nothing imports across projects (Sonic Sense code is copied in, never imported)", async () => {
    for (const { path, text } of await sources("{src,tools,tests}/**/*.ts")) {
      // Outside: a path that climbs out of the project's root (resolved: a deep module may climb three folders inside it).
      for (const spec of importsOf(text)) {
        const outside = spec.includes("sonic-sense") || (resolveImport(path, spec) ?? "").startsWith("..");
        expect({ path, spec, outside }).toEqual({ path, spec, outside: false });
      }
    }
  });
});
