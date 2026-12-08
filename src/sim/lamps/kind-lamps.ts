/**
 * Lamps that are things in the world (`EntityKindDef.lamp`): a kind of entity that gives light — Beacon's lantern
 * (sim/beacon/beacon.ts) — says, entity by entity, the lamp it is now; the dark rule reads them beside the map's lamps
 * and the built ones (sim/dark-sight.ts), by the same rule: whoever stands in a lamp's bright pool with a line to it
 * is lit, friend and foe alike. Nothing is asked where no kind gives light, or none of them is in the world (most
 * matches: the one empty list).
 */
import type { SimRead } from "../context";
import type { AnyKindDef, KindLamp } from "../world/entity";
import { entityKinds } from "../world/kind-registry";

const NONE: readonly KindLamp[] = [];

/** The kinds that give light, and the kind registry they were read from (a test's kind added since: read again). */
let lit: readonly AnyKindDef[] = [];
let readFrom = -1;

function lampKinds(): readonly AnyKindDef[] {
  const kinds = entityKinds();
  const n = Object.keys(kinds).length;
  if (n !== readFrom) {
    lit = Object.values(kinds).filter((k) => k.lamp !== undefined);
    readFrom = n;
  }
  return lit;
}

/** Every lamp an entity is now, in kind order and id order within a kind (none: the one empty list). */
export function kindLamps(ctx: SimRead): readonly KindLamp[] {
  let out: KindLamp[] | null = null;
  for (const kind of lampKinds()) {
    for (const e of ctx.world.all(kind)) {
      const l = kind.lamp!(ctx, e);
      if (l) (out ??= []).push(l);
    }
  }
  return out ?? NONE;
}
