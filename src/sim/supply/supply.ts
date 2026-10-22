import { ammoChange } from "../hooks/control-values";
/**
 * The `supply` entity kind (Phase 6: the ammo box, foundation §4 "Phase 6"):
 * a crate an ammo box's deploy action puts down on the floor (its `deploy`
 * factory: owned by the soldier who placed it and its team), stepping with
 * the deployed things. Each tick every friend of its owner (the owner too)
 * standing within its reach, with a clear floor line to it, is offered what
 * it restocks (`SupplyDef.stocks`, the RESTOCKS below): "rounds" tops up
 * every gun the soldier carries — its magazine and its spare rounds — when it
 * is short of at least `need` of a full load, and spends one of the crate's
 * uses (`supply` event). Empty, it lingers open for `linger` s, then goes
 * ("empty"); full or not, it goes after `life` s ("expired").
 *
 * The hook for what comes later (a mortar pit's shells, an emplacement's
 * belts): a restock of its own in RESTOCKS — `soldier` for what a soldier
 * carries, `entity` for a thing within the crate's reach (every entity in
 * reach is offered to it, found through the world's hash) — and its id in a
 * crate's `stocks`.
 */
import * as smath from "../../core/smath";
import { ITEMS, SUPPLIES } from "../content";
import type { SimContext } from "../context";
import { tilesClear } from "../los";
import { restockMounts } from "../seats/restock";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import { TICK_DT } from "../types";
import { LAYER, PHASE, type DeploySpot, type Entity, type EntityKindDef } from "../world/entity";
import type { SupplyDef, SupplyEntity } from "./types";
import type { OwnSoldier } from "../known";

export type { SupplyDef, SupplyEntity } from "./types";

/** What a restock asks of what hands it out: the share of a full load its taker must be short of (a crate's `need`, a depot's). */
export type RestockRule = Pick<SupplyDef, "need">;

/**
 * What a crate hands out: to a soldier within reach, or to a thing within reach (true: it took some — one use spent).
 * `box` is what hands it out — an ammo box's crate, or a building that is a store (sim/build/work-supply.ts) —,
 * `def` its rule.
 */
export interface Restock {
  soldier?(ctx: SimContext, s: Soldier, box: Entity, def: RestockRule): boolean;
  entity?(ctx: SimContext, e: Entity, box: Entity, def: RestockRule): boolean;
}

/** Rounds short of a full load, and the full load, over every gun `s` carries (an item with a magazine). */
export function roundsShort(s: Pick<OwnSoldier, "items">): { short: number; full: number } {
  let short = 0;
  let full = 0;
  for (const it of s.items) {
    const ammo = ITEMS.get(it.def).ammo;
    if (!ammo || ammo.regen) continue;
    const load = ammo.magazine + ammo.reserve;
    full += load;
    short += Math.max(0, load - it.mag - it.reserve);
  }
  return { short, full };
}

/** "rounds": every gun `s` carries full — magazine and spare rounds — when it is short of `need` of a full load. */
function restockRounds(ctx: SimContext, s: Soldier, _box: Entity, def: RestockRule): boolean {
  if (ctx.state.rules.infiniteAmmo) return false;
  const { short, full } = roundsShort(s);
  if (full <= 0 || short < def.need * full) return false;
  for (const it of s.items) {
    const ammo = ITEMS.get(it.def).ammo;
    if (!ammo || ammo.regen) continue;
    ammoChange(ctx, s.id, it, { mag: Math.max(it.mag, ammo.magazine), reserve: Math.max(it.reserve, ammo.reserve) }, "refill");
  }
  return true;
}

/**
 * "grenades": every kind of thing `s` throws that it has used up is back on its belt (one of it, as a fresh soldier
 * carries) — true when one was. Under infinite ammo there is nothing to restock.
 */
function restockThrown(ctx: SimContext, s: Soldier): boolean {
  if (ctx.state.rules.infiniteAmmo) return false;
  let any = false;
  for (const it of s.items) {
    if (it.count >= 1 || ITEMS.get(it.def).fire?.kind !== "throw") continue;
    if (ammoChange(ctx, s.id, it, { count: 1 }, "refill")) any = true;
  }
  return any;
}

/** Every restock by id (code, append-only): what a crate's `stocks` may name. */
export const RESTOCKS: Readonly<Record<string, Restock>> = {
  rounds: { soldier: restockRounds },
  // An emplacement's belts and shells (sim/seats/restock.ts).
  mounts: { entity: (ctx, e, _box, def) => restockMounts(ctx, e, def.need) },
  // appended (Buildings: the Supply Depot) what is thrown: grenades used up, back on the belt.
  grenades: { soldier: restockThrown },
};

const near: number[] = [];

/** One tick of a crate: it ages, tops up whoever needs it within reach, runs out, goes. */
function stepSupply(ctx: SimContext, box: SupplyEntity): void {
  const def = SUPPLIES.get(box.def);
  box.age += TICK_DT;
  if (box.left <= 0) {
    box.empty += TICK_DT;
    if (box.empty >= def.linger) ctx.world.remove(box, "empty");
    return;
  }
  if (box.age >= def.life) {
    ctx.world.remove(box, "expired");
    return;
  }
  const side = { id: box.owner, team: box.team };
  for (const s of ctx.state.soldiers) {
    if (box.left <= 0) return;
    if (!s.alive || !friendly(ctx.state, side, s) || smath.hypot(s.x - box.x, s.y - box.y) > def.reach) continue;
    if (!tilesClear(ctx.map, box.x, box.y, s.x, s.y)) continue;
    for (const id of def.stocks) if (RESTOCKS[id]?.soldier?.(ctx, s, box, def)) spend(ctx, box, s.id, id);
  }
  // Things within reach (an MG nest, a mortar pit: "mounts"), for the restocks that serve them.
  if (!def.stocks.some((id) => RESTOCKS[id]?.entity)) return;
  for (const id of ctx.world.near(box.x, box.y, def.reach, LAYER.Body | LAYER.Interact, near)) {
    const e = ctx.world.get(id);
    if (!e || e === box || box.left <= 0) continue;
    for (const stock of def.stocks) if (RESTOCKS[stock]?.entity?.(ctx, e, box, def)) spend(ctx, box, e.id, stock);
  }
}

/** One use of the crate goes to `to` (a soldier's id, or a thing's): the `supply` event; the last one leaves it empty. */
function spend(ctx: SimContext, box: SupplyEntity, to: number, stock: string): void {
  box.left = Math.max(0, box.left - 1);
  ctx.emit("supply", { entityId: box.id, to, def: box.def, stock, left: box.left, x: box.x, y: box.y });
}

/** The ammo box's deploy: a crate of definition `def` where the spot is, facing the way its owner faced. */
function deploySupply(ctx: SimContext, by: Soldier, def: string, at: DeploySpot): SupplyEntity {
  const d = SUPPLIES.get(def);
  return ctx.world.spawn(SUPPLY, { x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, angle: at.angle, owner: by.id, team: by.team, def: d.id, left: d.uses, age: 0, empty: 0 });
}

export const SUPPLY: EntityKindDef<SupplyEntity> = {
  id: "supply",
  phase: PHASE.Deployed,
  layers: 0,
  extent: () => 0.4,
  interpolate: false,
  roundScoped: true,
  step: stepSupply,
  deploy: deploySupply,
};
