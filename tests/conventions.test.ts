import { describe, expect, test } from "bun:test";
import { Glob } from "bun";

const ROOT = `${import.meta.dir}/..`;

async function sources(pattern: string): Promise<{ path: string; text: string }[]> {
  const out: { path: string; text: string }[] = [];
  for await (const path of new Glob(pattern).scan({ cwd: ROOT })) out.push({ path, text: await Bun.file(`${ROOT}/${path}`).text() });
  return out;
}

const importsOf = (text: string): string[] => [...text.matchAll(/(?:import|export)[^;]*?from\s+"([^"]+)"/g)].map((m) => m[1]!);

describe("project conventions", () => {
  test("the sim imports only itself and the pure core modules (no DOM, WebGL or client code)", async () => {
    const allowed = new Set(["../core/events", "../core/rng", "../core/math"]);
    for (const { path, text } of await sources("src/sim/**/*.ts")) {
      for (const spec of importsOf(text)) {
        const ok = spec.startsWith("./") || allowed.has(spec);
        if (!ok) throw new Error(`${path} imports "${spec}"`);
      }
    }
  });

  test("the sim and the core modules it uses never read the clock or Math.random", async () => {
    const files = [...(await sources("src/sim/**/*.ts")), ...(await sources("src/core/{events,rng,math}.ts"))];
    for (const { path, text } of files) {
      const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect({ path, bad: /Math\.random|performance\.now|Date\.now|new Date\(|document\.|window\./.test(code) }).toEqual({ path, bad: false });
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
      for (const spec of importsOf(text)) expect({ path, spec, outside: spec.includes("sonic-sense") || spec.startsWith("../../../") }).toEqual({ path, spec, outside: false });
    }
  });
});
