/**
 * Pure leaf registry for entity kinds (`sim/world/kinds.ts` registers all built-in kinds here).
 * Kept dependency-free of any entity kind implementation so the sim and engine can look up entity
 * kinds without pulling in game-specific entity modules or creating runtime import cycles (M4.1/M4.5).
 */
import type { KnownEntity } from "../known";
import type { AnyKindDef, Entity, EntityKindDef, EntityKindId } from "./entity";

const KINDS: Record<EntityKindId, AnyKindDef> = Object.create(null) as Record<EntityKindId, AnyKindDef>;
let loader: (() => void) | null = null;
let loaded = false;

/** Register a single entity kind definition (throws on duplicate id). */
export function registerEntityKind(def: AnyKindDef): void {
  if (Object.hasOwn(KINDS, def.id)) throw new Error(`Duplicate entity kind "${def.id}"`);
  KINDS[def.id] = def;
}

/** Register the lazy built-in entity kinds loader (called by `sim/world/kinds.ts`). */
export function setEntityKindLoader(fn: () => void): void {
  loader = fn;
  loaded = false;
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  loader?.();
}

/** ENTITY_KINDS: every entity kind by id (a record: iterate it in registration order). */
export function entityKinds(): Readonly<Record<EntityKindId, AnyKindDef>> {
  ensureLoaded();
  return KINDS;
}

/**
 * The kind of an entity (throws on a kind nobody registered: the state and the code disagree) — of the sim's own
 * record `e`, or of what a client knows of one (`sim/known.ts`): the kind's questions take either.
 */
export function kindOf<E extends Entity>(e: E): EntityKindDef<E>;
export function kindOf<V extends KnownEntity>(e: V): EntityKindDef<Entity, V>;
export function kindOf(e: Pick<Entity, "kind">): AnyKindDef {
  ensureLoaded();
  const def = KINDS[e.kind];
  if (!def) throw new Error(`Unknown entity kind "${e.kind}" (known: ${Object.keys(KINDS).join(", ")})`);
  return def;
}

/** A test's own kind (id starting with `test-`); adding the same one again is a no-op. */
export function addTestKind<E extends Entity>(def: EntityKindDef<E>): EntityKindDef<E> {
  if (!def.id.startsWith("test-")) throw new Error(`Test entity kinds start with "test-" (got "${def.id}")`);
  ensureLoaded();
  if (KINDS[def.id] !== def) registerEntityKind(def);
  return def;
}

/** Take a test's own kind out again (a kind of the game is never removed: the id must start with `test-`). */
export function removeTestKind(id: EntityKindId): void {
  if (!id.startsWith("test-")) throw new Error(`Only test entity kinds (ids starting with "test-") are removed, not "${id}"`);
  delete KINDS[id];
}
