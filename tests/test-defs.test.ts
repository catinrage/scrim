/**
 * Test isolation (docs/plan M0.3): a test's own definitions, entity kinds and
 * game modes are in the global registries only while its file (or `describe`
 * block) runs — `withTestDefs`, `withTestKind`, `withTestMode` — so plain
 * `bun test`, one process for every file, sees what `bun run test` sees; and
 * no test file registers anything by itself.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { Registry, TEST_PREFIX, type Def } from "../src/sim/registry";
import { modeById, modes, removeTestMode } from "../src/sim/teams/modes";
import { entityKinds, removeTestKind } from "../src/sim/world/kinds";
import { shipped, withTestDefs } from "./test-defs";
import { withTestKind, withTestMode } from "./test-kinds";

const THINGS = new Registry<Def>("thing").add({ id: "real" });
const A: Def = { id: `${TEST_PREFIX}a` };
const B: Def = { id: `${TEST_PREFIX}b` };
const ids = (): string[] => THINGS.all.map((d) => d.id);

describe("withTestDefs", () => {
  describe("in the block that asks", () => {
    withTestDefs(THINGS, A, B);
    // Read as the file loads: the definitions are registered at once, not when the tests start.
    const atLoad = ids();

    test("the definitions are registered at once, in order, for the code of the file and its tests", () => {
      expect(atLoad).toEqual(["real", A.id, B.id]);
      expect(ids()).toEqual(["real", A.id, B.id]);
      expect(THINGS.get(A.id)).toBe(A);
    });
  });

  test("after that block they are gone: what runs next (the next file, in one process) starts from the content", () => {
    expect(ids()).toEqual(["real"]);
    expect([THINGS.has(A.id), THINGS.has(B.id)]).toEqual([false, false]);
  });

  test("shipped: a list without the tests' own definitions", () => {
    expect(shipped([{ id: "real" }, A, { id: "testy" }, B]).map((d) => d.id)).toEqual(["real", "testy"]);
  });
});

describe("withTestKind and withTestMode", () => {
  const KIND_ID = "test-defs-kind";
  const MODE_ID = "test-defs-mode";

  describe("in the block that asks", () => {
    const kind = withTestKind({ id: KIND_ID, layers: 0, extent: () => 0, interpolate: false, roundScoped: false });
    const mode = withTestMode({ ...modeById("sandbox"), id: MODE_ID });

    test("the kind and the mode are registered at once", () => {
      expect(entityKinds()[KIND_ID]).toBe(kind);
      expect(modes()[MODE_ID]).toBe(mode);
    });
  });

  test("after that block they are gone", () => {
    expect([entityKinds()[KIND_ID], modes()[MODE_ID]]).toEqual([undefined, undefined]);
  });

  test("only a test's own are removed: the game's kinds and modes stay", () => {
    expect(() => removeTestKind("dummy")).toThrow('Only test entity kinds (ids starting with "test-") are removed, not "dummy"');
    expect(() => removeTestMode("sandbox")).toThrow('Only test modes (ids starting with "test-") are removed, not "sandbox"');
    expect([entityKinds()["dummy"] !== undefined, modes()["sandbox"] !== undefined]).toEqual([true, true]);
  });
});

describe("the test files", () => {
  test("none registers a definition, a kind or a mode itself: the helpers do, and take it out again", async () => {
    const direct = /\b[A-Z][A-Z0-9_]*\.add\(|\baddTest(?:Kind|Mode)[(<]/;
    const found: string[] = [];
    let files = 0;
    for await (const raw of new Glob("**/*.ts").scan({ cwd: import.meta.dir })) {
      const path = raw.replaceAll("\\", "/");
      files++;
      // The helper that wraps the sim's own test registrations.
      if (path === "test-kinds.ts") continue;
      const lines = (await Bun.file(`${import.meta.dir}/${path}`).text()).split("\n");
      // An assertion about the call itself is fine: a registration the test expects to be refused, or a no-op.
      lines.forEach((line, i) => {
        if (direct.test(line) && !line.includes("expect(")) found.push(`tests/${path}:${i + 1}`);
      });
    }
    expect(files).toBeGreaterThan(250);
    expect(found).toEqual([]);
  });
});
