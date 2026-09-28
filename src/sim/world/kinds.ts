/**
 * ENTITY_KINDS (foundation §3.2, §3.3): the code registry of entity kinds,
 * by the `kind` string every entity record carries. A plain record built
 * here in a fixed order; a new kind is its module plus one line below.
 * Tests may add kinds of their own under ids starting with `test-`
 * (`addTestKind`).
 */
import { DUMMY } from "../dummies";
import { PROJECTILE } from "../grenades";
import type { Entity, EntityKindDef, EntityKindId } from "./entity";

const KINDS: Record<EntityKindId, EntityKindDef> = {};

/** Every entity kind by id. */
export const ENTITY_KINDS: Readonly<Record<EntityKindId, EntityKindDef>> = KINDS;

function add(def: EntityKindDef): void {
  if (Object.hasOwn(KINDS, def.id)) throw new Error(`Duplicate entity kind "${def.id}"`);
  KINDS[def.id] = def;
}

add(DUMMY);
add(PROJECTILE);

/** The kind of an entity (throws on a kind nobody registered: the state and the code disagree). */
export function kindOf<E extends Entity>(e: E): EntityKindDef<E> {
  const def = KINDS[e.kind];
  if (!def) throw new Error(`Unknown entity kind "${e.kind}" (known: ${Object.keys(KINDS).join(", ")})`);
  return def as unknown as EntityKindDef<E>;
}

/** A test's own kind (id starting with `test-`); adding the same one again is a no-op. */
export function addTestKind<E extends Entity>(def: EntityKindDef<E>): EntityKindDef<E> {
  if (!def.id.startsWith("test-")) throw new Error(`Test entity kinds start with "test-" (got "${def.id}")`);
  if (KINDS[def.id] !== (def as unknown as EntityKindDef)) add(def as unknown as EntityKindDef);
  return def;
}
