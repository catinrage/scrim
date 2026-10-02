/**
 * The `safe` entity kind (docs/plan M14): a floor safe where the map placed
 * one (`SPAWNERS` "safe", sim/placements.ts), configured by its definition
 * (SAFES, content/heist.ts).
 *
 * - **Shut**, its lock gives to a held E (sim/world/interact.ts: the
 *   progress dial) by someone carrying the tool it asks for (an item tagged
 *   with its definition's `tool`: a lockpick), for its definition's `time` s —
 *   E held, standing still, unhurt, the safe in reach; let go, walked off or
 *   hit, the work is lost. Anyone else's E does nothing.
 * - **Open** — for good — its loot (its definition's `loot`) lies in its
 *   mouth, the opener's side's to take with E (sim/heist/loot.ts); its bolts
 *   are heard (sim/noise.ts), and a `heist` "safe" event says who opened it.
 * - Soldiers walk round it (its footprint). It never steps.
 */
import * as smath from "../../core/smath";
import { LOOTS, SAFES } from "../content";
import type { SimContext } from "../context";
import { carried } from "../doors/door";
import type { EntityPlacement } from "../map-placements";
import { makeNoise } from "../noise";
import type { Soldier } from "../state";
import { LAYER, type EntityKindDef, type HoldDef } from "../world/entity";
import { spawnLoot } from "./loot";
import { announce } from "./state";
import type { LootEntity, SafeDef, SafeEntity } from "./types";

/** How near a soldier's centre must be to a safe's (m) to work its lock. */
export const SAFE_REACH = 1.3;
/** What a safe's lock being worked is called (`Soldier.busy.what`, the `busy` event: the dial's label is by it). */
export const CRACK_SAFE = "crack-safe";
/**
 * Its mouth: what it holds lies on the safe's floor (this high off the room's, m) with its middle this far inside the
 * safe's footprint — most of it out of the door's opening, where a camera overhead sees it, and still where nobody
 * stands on it.
 */
export const MOUTH = { inside: 0.05, z: 0.1 } as const;

export const SAFE: EntityKindDef<SafeEntity> = {
  id: "safe",
  layers: LAYER.Interact,
  extent: () => SAFE_REACH,
  interpolate: false,
  roundScoped: false,
  footprint: (e) => ({ x: e.x, y: e.y, r: safeDef(e).radius }),
  interact: {
    reach: SAFE_REACH,
    hold: 0,
    prompt: "safe",
    can: (_ctx, s, e) => s.alive && !e.open && carried(s, safeDef(e).tool) !== undefined,
    // A press alone does nothing to a lock: it asks for a held E (`channel`).
    use: () => {},
    channel: crackFor,
    done: openSafe,
  },
};

/** A safe's definition. */
export const safeDef = (e: Readonly<Pick<SafeEntity, "def">>): SafeDef => SAFES.get(e.def);

/** The held E a shut safe asks of someone with its tool: its definition's seconds, on the tool. */
function crackFor(_ctx: SimContext, s: Soldier, e: SafeEntity): HoldDef | null {
  const def = safeDef(e);
  const tool = e.open ? undefined : carried(s, def.tool);
  return tool ? { what: CRACK_SAFE, time: def.time, tool: tool.uid } : null;
}

/**
 * Its lock gave to `s`: its door stands open from now, what it holds shows in its mouth — `s`'s side's to take —,
 * its bolts are heard. Emits `heist` "safe".
 */
export function openSafe(ctx: SimContext, s: Soldier, e: SafeEntity): void {
  if (e.open) return;
  const def = safeDef(e);
  e.open = true;
  e.by = s.id;
  e.openedAt = ctx.state.time;
  announce(ctx, "safe", { by: s.id, entityId: e.id, x: e.x, y: e.y, note: def.id });
  makeNoise(ctx, { x: e.x, y: e.y, z: 0.6, reach: def.noise, by: s.id, source: def.id, sourceId: e.id });
  fillMouth(ctx, e, s.id, s.team);
}

/**
 * What safe `e` holds laid in its mouth — `owner`'s side's to take —: a bag of its definition's loot, on the safe's
 * own floor, most of it out of the door's opening. Null: its definition holds nothing.
 */
export function fillMouth(ctx: SimContext, e: SafeEntity, owner: number, team: number): LootEntity | null {
  const def = safeDef(e);
  const loot = LOOTS.find(def.loot);
  if (!loot) return null;
  const out = def.radius - MOUTH.inside;
  return spawnLoot(ctx, loot, { x: e.x + smath.cos(e.angle) * out, y: e.y + smath.sin(e.angle) * out, z: MOUTH.z, angle: e.angle, owner, team, safe: e.id });
}

/** A safe where placement `p` stands, its door facing the placement's angle: its `params.def` (SAFES; the first when absent), shut. */
export function placeSafe(ctx: SimContext, p: EntityPlacement): SafeEntity {
  const named = p.params?.def;
  const def = (typeof named === "string" ? SAFES.find(named) : undefined) ?? SAFES.all[0]!;
  return ctx.world.place(SAFE, { x: p.x, y: p.y, z: 0, vx: 0, vy: 0, vz: 0, angle: p.angle, owner: -1, team: -1, def: def.id, open: false, by: -1, openedAt: -1 });
}
