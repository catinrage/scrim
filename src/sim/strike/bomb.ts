/**
 * The `bomb` entity kind (docs/plan M6.4): Strike's objective as it lies in the world (definition: BOMBS,
 * content/strike-bomb.ts). Carried, the bomb is an item — its own slot, one attacker's (bomb-issue.ts hands it out) —;
 * this kind is what that item lies as, and what it is planted as. It says its word to the round through the
 * objective's hooks (sim/strike/objective.ts), never by being special to the round machine.
 *
 * - **Dropped** — let go of by G, at its carrier's death or as he leaves (`ItemDef.lies`, sim/items/lies.ts) — it lies
 *   where he was. Any living attacker takes it up by walking over it (he who let go of it, after a moment), or with E:
 *   the item is his again (not raised).
 *   A defender cannot.
 * - **Plant**: the item in hand, Fire held in a site in a live round (the item's `deploy` action: the channel a
 *   medkit's use is — a step, a blow or Fire let go breaks it off; `refuse` says why not here). Done, the bomb stands a
 *   step ahead of the planter, **planted**: the objective is live for the attackers (the clock stops ending the
 *   round), the fuse runs, the planter is paid the "planted" bonus.
 * - **Defuse**: a living defender, not standing by, holds E at a planted bomb — `defuse.time` s, `defuse.kit` with a
 *   defuse kit —, standing still, unhurt, in reach. Interrupted, nothing is lost: another starts from nothing. Done,
 *   the round is the defenders' and the defuser is paid the "defused" bonus — unless the fuse ran out on that very
 *   tick: the fuse wins.
 * - **The fuse** (bomb-fuse.ts): it beeps, quickening, and goes off as the clock says — the round the attackers' —,
 *   its blast killing what is near.
 */
import * as smath from "../../core/smath";
import { objectiveBonus, objectiveEnds, objectiveLive, objectiveOff } from "./objective";
import { tilesClear } from "../los";
import { isPrediction, type SimContext, type SimRead } from "../context";
import type { Known, OwnSoldier } from "../known";
import { newItem, NO_ITEM, unstow, type ItemInstance } from "../items/inventory";
import { OWN_DROP_WAIT, takeItem } from "../pickup";
import type { Soldier } from "../state";
import { LAYER, PHASE, type DeploySpot, type EntityFields, type EntityKindDef, type HoldDef } from "../world/entity";
import { bombEvent } from "./bomb-event";
import { fuseOut, stepPlanted } from "./bomb-fuse";
import { attacks, bombCarried, bombDef, bombOfItem, defusable, defuseTime, plantRefusal, roundOn } from "./bomb-read";
import { BOMB_KIND, BOMB_STATE, DEFUSE_BOMB, type BombEntity } from "./bomb-types";
import { siteAt, STRIKE_SIDE } from "./map";
import { modeOf } from "../teams/mode-registry";

/** How near a soldier's centre must be to the bomb's (m) for E to act on it: an arm's reach, as for a safe. */
export const BOMB_REACH = 1.3;
/** An attacker walking over a dropped bomb — its centre this near the bomb's (m) — takes it up. */
export const BOMB_PICKUP = 0.8;

export const BOMB: EntityKindDef<BombEntity> = {
  id: BOMB_KIND,
  // After the soldiers have moved: a planted one ticks, a dropped one is walked over.
  phase: PHASE.Deployed,
  layers: LAYER.Interact,
  extent: () => BOMB_REACH,
  interpolate: false,
  // Each round brings its own: what the last one left lying, planted or defused is cleared as a round begins (sim/round-reset.ts).
  roundScoped: true,
  step: stepBomb,
  interact: {
    reach: BOMB_REACH,
    hold: 0,
    prompt: "bomb",
    can: canUse,
    // A press alone: a dropped bomb is taken up. (Defusing asks for a held E: `channel`.)
    use: (ctx, s, e) => takeBomb(ctx, s, e, "used"),
    channel: holdFor,
    done: finishHold,
  },
  deploy: plantBomb,
  refuse: (ctx, by, _def, at) => plantRefusal(ctx, by, at),
  // (A prediction lets go of the item in its hands — its own — and puts nothing into the world: the server's word comes after.)
  letGo: (ctx, s, item, why) => {
    if (!isPrediction(ctx)) dropBomb(ctx, s, item, why);
  },
};

/** E acts on the bomb by its state: an attacker takes up one that lies; a defender defuses one planted. */
function canUse(ctx: SimRead, s: Readonly<OwnSoldier>, e: Known<BombEntity>): boolean {
  if (!s.alive) return false;
  if (e.state === BOMB_STATE.Dropped) return !s.handsUp && attacks(ctx, s);
  return defusable(ctx, s, e);
}

/** The held E the bomb asks of `s` now: its defuse (null: a press does it, or nothing). */
function holdFor(_ctx: SimContext, s: Soldier, e: BombEntity): HoldDef | null {
  return e.state === BOMB_STATE.Planted ? { what: DEFUSE_BOMB, time: defuseTime(s, e), tool: NO_ITEM } : null;
}

/** A held E ran its time on the bomb. */
function finishHold(ctx: SimContext, s: Soldier, e: BombEntity, what?: string): void {
  if (what === DEFUSE_BOMB) defuseBomb(ctx, s, e);
}

/** One tick of the bomb by its state. */
function stepBomb(ctx: SimContext, e: BombEntity): void {
  if (e.state === BOMB_STATE.Dropped) stepDropped(ctx, e);
  else if (e.state === BOMB_STATE.Planted) stepPlanted(ctx, e);
}

/** The kind's one factory (the record's keys in a fixed order): `def` in `state` at `at`, `owner`'s and `team`'s. */
function spawnBomb(ctx: SimContext, def: string, state: string, at: { readonly x: number; readonly y: number; readonly angle: number }, owner: number, team: number): BombEntity {
  const fields: EntityFields<BombEntity> = {
    x: at.x,
    y: at.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: at.angle,
    owner,
    team,
    def,
    state,
    by: -1,
    site: "",
    plantedAt: -1,
    until: -1,
    defuser: -1,
    beepAt: -1,
    droppedAt: -1,
  };
  return ctx.world.spawn(BOMB, fields);
}

/** Dropped: an attacker walking over it takes it up. */
function stepDropped(ctx: SimContext, e: BombEntity): void {
  let best: Soldier | null = null;
  let bestD = BOMB_PICKUP;
  for (const id of ctx.world.near(e.x, e.y, BOMB_PICKUP, LAYER.Body, near)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || s.handsUp || s.summon !== null || !attacks(ctx, s) || bombCarried(s)) continue;
    // (Whoever let go of it does not take it back up at his feet at once: G would be undone. E does, at once.)
    if (s.id === e.owner && ctx.state.time - e.droppedAt < OWN_DROP_WAIT) continue;
    const d = smath.hypot(s.x - e.x, s.y - e.y);
    if (d > bestD || !tilesClear(ctx.map, s.x, s.y, e.x, e.y)) continue;
    best = s;
    bestD = d;
  }
  if (best) takeBomb(ctx, best, e, "walked");
}

const near: number[] = [];

/** Attacker `s` takes the dropped bomb up (`how`: "walked", "used"): the item is his again, in its slot (not raised); the thing on the floor is gone. */
export function takeBomb(ctx: SimContext, s: Soldier, e: BombEntity, how: string): void {
  if (e.state !== BOMB_STATE.Dropped || isPrediction(ctx) || s.handsUp) return;
  const def = bombDef(e);
  takeItem(ctx, s, newItem(ctx.state, def.item), false);
  bombEvent(ctx, "taken", e, s.id, how);
  ctx.world.remove(e, "picked-up");
}

/** Soldier `s` let go of the bomb's item where it stands (`why`: "dropped", "died", "gone"): it lies there. */
function dropBomb(ctx: SimContext, s: Soldier, item: ItemInstance, why: string): BombEntity {
  const def = bombOfItem(item.def);
  if (!def) throw new Error(`Item "${item.def}" is no bomb's (BombDef.item)`);
  return spawnDroppedBomb(ctx, def.id, { x: s.x, y: s.y, angle: s.aim }, s.id, s.team, why);
}

/** A map/script's objective item, or a player's dropped bomb, through the same factory and event path. */
export function spawnDroppedBomb(ctx: SimContext, def: string, at: { x: number; y: number; angle: number }, owner = -1, team = -1, why = "placed"): BombEntity {
  const e = spawnBomb(ctx, def, BOMB_STATE.Dropped, at, owner, team);
  e.droppedAt = ctx.state.time;
  bombEvent(ctx, "dropped", e, owner, why);
  return e;
}

/**
 * The kind's `deploy`: attacker `by` finished planting the bomb in hand at `at` (the deploy's spot: a step ahead,
 * the site's — `refuse` saw to it). It stands, the fuse runs, the objective is live for the attackers; the item is
 * spent (out of his inventory: what was in hand before is raised).
 */
function plantBomb(ctx: SimContext, by: Soldier, defId: string, at: DeploySpot): BombEntity {
  const def = bombDef({ def: defId });
  // (A prediction puts nothing into the world, and says nothing to the round: the server's word comes after.)
  if (isPrediction(ctx)) return spawnBomb(ctx, def.id, BOMB_STATE.Planted, at, by.id, by.team);
  const carried = bombCarried(by);
  if (carried) unstow(by, carried.uid);
  // (Answers false outside a live round — `refuse` keeps a plant out of one —: then it only lies there.)
  if (!objectiveLive(ctx, STRIKE_SIDE.Attackers, "planted", by.id, def.fuse) && !(modeOf(ctx).bombs && roundOn(ctx))) return dropBomb(ctx, by, newItem(ctx.state, def.item), "dropped");
  const now = ctx.state.time;
  const site = siteAt(ctx.map.data, at.x, at.y);
  const e = spawnBomb(ctx, def.id, BOMB_STATE.Planted, at, by.id, by.team);
  e.by = by.id;
  e.site = site?.name ?? "";
  e.plantedAt = now;
  e.until = now + def.fuse;
  e.beepAt = now;
  bombEvent(ctx, "planted", e, by.id, e.site);
  objectiveBonus(ctx, by.id, "planted");
  return e;
}

/** `s` finished defusing the planted bomb — unless its fuse ran out on this very tick: it goes off then. */
function defuseBomb(ctx: SimContext, s: Soldier, e: BombEntity): void {
  if (e.state !== BOMB_STATE.Planted || !roundOn(ctx) || fuseOut(ctx.state.time, e)) return;
  e.state = BOMB_STATE.Defused;
  e.defuser = -1;
  e.until = -1;
  objectiveOff(ctx);
  if (!objectiveEnds(ctx, STRIKE_SIDE.Defenders, "defused", s.id) && !modeOf(ctx).bombs) return;
  bombEvent(ctx, "defused", e, s.id);
  objectiveBonus(ctx, s.id, "defused");
}
