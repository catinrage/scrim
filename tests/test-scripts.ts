/**
 * A test's own scripts (M10 SC2: sim/scripts/host.ts): TypeScript modules that register hooks and listeners through
 * the same API SC3's runtime will (`ScriptApi`), attached to a test's sim and taken off again — and the resolver a
 * replay of them is played back with. Not a test file itself. Ids start with TEST_PREFIX.
 *
 *   const off = withTestScripts(sim, testScript("test-low-grav", (api) => api.hook("damage", …)));
 */
import { TEST_PREFIX } from "../src/sim/registry";
import type { ScriptApi, ScriptModule, ScriptResolver } from "../src/sim/scripts/host";
import type { Sim } from "../src/sim/sim";

/** A test script: `id` (TEST_PREFIX first), what it registers, and a version its content (and so its hash) names. */
export function testScript(id: string, setup: (api: ScriptApi) => void, version = 1): ScriptModule {
  if (!id.startsWith(TEST_PREFIX)) throw new Error(`A test's script is named ${TEST_PREFIX}…, not "${id}"`);
  return { id, source: `${id}@${version}`, embed: false, setup };
}

/** Attach `modules` to `sim`, in order: the way to take them off again. */
export function withTestScripts(sim: Sim, ...modules: readonly ScriptModule[]): () => void {
  for (const m of modules) sim.scripts.attach(m);
  return () => {
    for (const m of modules) sim.scripts.detach(m.id);
  };
}

/** The resolver of a replay recorded with `modules` attached: each found by its id. */
export const resolverOf =
  (...modules: readonly ScriptModule[]): ScriptResolver =>
  (ref) =>
    modules.find((m) => m.id === ref.id) ?? null;
