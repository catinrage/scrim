/**
 * A test's own definitions in the global registries (not a test file
 * itself). `bun run test` gives every test file fresh modules; plain
 * `bun test` runs them all in one process, where the registries are shared —
 * so a definition a file adds is taken out again when that file is done, and
 * the next file starts from the content alone (docs/plan M0.3).
 *
 *   withTestDefs(ITEMS, HEAVY, BANDAGE);   // at the top of the file, or in a describe block
 *
 * A test file never adds to a registry itself (tests/test-defs.test.ts
 * checks); ids start with TEST_PREFIX. A fixture module several files share
 * exports a `use…()` that calls this, and each file calls it (a module's own
 * top level runs once per process).
 */
import { afterAll } from "bun:test";
import { TEST_PREFIX, type Def, type Registry } from "../src/sim/registry";

/**
 * Register `defs` now — the rest of the file can use them at once — and
 * remove them after the tests of the file (or of the `describe` block) this
 * is called in.
 */
export function withTestDefs<T extends Def>(registry: Registry<T>, ...defs: readonly T[]): void {
  registry.add(...defs);
  afterAll(() => {
    for (const d of defs) registry.remove(d.id);
  });
}

/** `defs` without the tests' own: what a check of "every … has a look / a definition" goes through. */
export const shipped = <T extends Def>(defs: readonly T[]): T[] => defs.filter((d) => !d.id.startsWith(TEST_PREFIX));
