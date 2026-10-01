/**
 * The HUD's hint line for the heist's things (docs/plan M14): by a shut safe with a lockpick, that E must be held and
 * for how long; without the tool, what it needs; by the loot, how to take it; with it on the back and standing still,
 * how to put it down (on the move the line stays clear). Nothing while his hands are busy (the dial says, as by a
 * door: ui/fixture-hints.ts), nor once a heist is over. The rest of the heist's HUD is its own track's.
 */
import { ITEMS, SAFES } from "../sim/content";
import { carried } from "../sim/doors/door";
import { carriedBy, LOOT } from "../sim/heist/loot";
import { SAFE, SAFE_REACH } from "../sim/heist/safe";
import { heistOf, heistOn } from "../sim/heist/state";
import type { SafeEntity } from "../sim/heist/types";
import type { Soldier } from "../sim/state";
import type { SimView } from "../sim/view";
import type { Entity } from "../sim/world/entity";

/** What the tool a safe asks for is called: the first item tagged so (its name), else the tag. */
const toolName = (tag: string): string => ITEMS.all.find((d) => d.tags.includes(tag))?.name.toLowerCase() ?? tag;

/** A carrier slower than this (m/s) stands: the hint says how to put the loot down. */
const STANDING = 0.5;

/** The hint for `s` (near: what E acts on, if anything), or "" when the heist has nothing to say. */
export function heistHint(sim: SimView, s: Readonly<Soldier>, near: Entity | null): string {
  const heist = heistOf(sim.state);
  if (s.busy || (heist && !heistOn(heist))) return "";
  if (near?.kind === LOOT.id) return "[E] Take the loot";
  if (near?.kind === SAFE.id) return `Hold [E] Pick the lock · ${SAFES.get((near as SafeEntity).def).time} s`;
  if (carriedBy(sim, s.id)) return Math.hypot(s.vx, s.vy) < STANDING ? "[G] Put the loot down" : "";
  // A shut safe in reach that E does nothing to: it asks for a tool he does not carry.
  for (const e of sim.world.all(SAFE)) {
    if (e.open || Math.hypot(e.x - s.x, e.y - s.y) > SAFE_REACH) continue;
    const def = SAFES.get(e.def);
    if (!carried(s, def.tool)) return `The safe needs a ${toolName(def.tool)}`;
  }
  return "";
}
