/**
 * A test's own entity kinds and game modes — the code registries
 * (sim/world/kinds.ts, sim/teams/modes.ts) — not a test file itself. Like
 * tests/test-defs.ts for definitions: registered at once, and out again when
 * the test file (or the `describe` block) that asked is done, so a kind's
 * `begin` or a toy mode never runs in another file's sims when the whole
 * suite shares one process (plain `bun test`).
 *
 *   const BLOB = withTestKind<Blob>({ id: "test-blob", … });
 *
 * A test file never calls `addTestKind` or `addTestMode` itself
 * (tests/test-defs.test.ts checks).
 */
import { afterAll } from "bun:test";
import { addTestMode, removeTestMode, type GameModeDef, type ModeState } from "../src/sim/teams/modes";
import type { Entity, EntityKindDef } from "../src/sim/world/entity";
import { addTestKind, removeTestKind } from "../src/sim/world/kinds";

/** Register `def` (an id starting with `test-`) now; it is removed after the tests of the file or block this is called in. Returns it. */
export function withTestKind<E extends Entity>(def: EntityKindDef<E>): EntityKindDef<E> {
  addTestKind(def);
  afterAll(() => removeTestKind(def.id));
  return def;
}

/** The same for a game mode. */
export function withTestMode<S extends ModeState>(def: GameModeDef<S>): GameModeDef<S> {
  const mode = addTestMode(def);
  afterAll(() => removeTestMode(def.id));
  return mode;
}
