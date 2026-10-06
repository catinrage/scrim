/**
 * The `bomb` entity kind (docs/plan M6.4): Strike's objective, one a round (definition: BOMBS, content/strike-bomb.ts;
 * issued at the round's start: bomb-issue.ts). It says its word to the round through the objective's hooks
 * (sim/strike/objective.ts), never by being special to the round machine.
 *
 * - **Carried** by one attacker, it rides with him — on his back — and nobody else knows he has it (the carried bomb
 *   is its side's: sim/interest/kinds.ts). If he dies or leaves the match it lies where he was: **dropped**. Any
 *   living attacker takes it up by walking over it, or with E; a defender cannot.
 * - **Plant**: a carrier in a site, in a live round, holds E for the definition's `plantTime` s — standing still,
 *   unhurt, the bomb his. Let go, walked off, hit, dead, or out of the site, the work is lost. Done, the bomb stands
 *   where he was, **planted**: the objective is live for the attackers (the clock stops ending the round), the fuse
 *   runs, and the planter is paid the "planted" bonus.
 * - **Defuse**: a living defender, not standing by, holds E at a planted bomb — `defuse.time` s, `defuse.kit` with a
 *   defuse kit —, standing still, unhurt, in reach. Interrupted, nothing is lost: another starts from nothing. Done,
 *   the round is the defenders' and the defuser is paid the "defused" bonus — unless the fuse ran out on that very
 *   tick: the fuse wins.
 * - **The fuse** (bomb-fuse.ts): it beeps, quickening, and goes off as the clock says — the round the attackers' —,
 *   its blast killing what is near.
 *
 * The bomb is the sim's one held-E thing that is neither a lock nor a switch: E acts on it by its state (`can`,
 * `channel`, `done`), through the world's own E (sim/world/interact.ts) — the HUD's hint asks the same questions of
 * what a client knows.
 */
import * as smath from "../../core/smath";
import { objectiveBonus, objectiveEnds, objectiveLive, objectiveOff } from "./objective";
import { tilesClear } from "../los";
import type { SimContext, SimRead } from "../context";
import type { Known, OwnSoldier } from "../known";
import { NO_ITEM } from "../items/inventory";
import type { Soldier } from "../state";
import { LAYER, PHASE, type EntityFields, type EntityKindDef, type HoldDef } from "../world/entity";
import { bombEvent } from "./bomb-event";
import { fuseOut, stepPlanted } from "./bomb-fuse";
import { attacks, bombDef, defusable, defuseTime, plantable, roundOn } from "./bomb-read";
import { BOMB_KIND, BOMB_STATE, DEFUSE_BOMB, PLANT_BOMB, type BombEntity } from "./bomb-types";
import { inRegion } from "../map-regions";
import { siteAt, STRIKE_SIDE } from "./map";

/** How near a soldier's centre must be to the bomb's (m) for E to act on it: an arm's reach, as for a safe. */
export const BOMB_REACH = 1.3;
/** An attacker walking over a dropped bomb — its centre this near the bomb's (m) — takes it up. */
export const BOMB_PICKUP = 0.8;

export const BOMB: EntityKindDef<BombEntity> = {
  id: BOMB_KIND,
  // After the soldiers have moved: a carried bomb is where its carrier stands this tick; a planted one ticks.
  phase: PHASE.Deployed,
  layers: LAYER.Interact,
  extent: () => BOMB_REACH,
  interpolate: false,
  // Each round brings its own: the last one's is cleared as a round begins (sim/round-reset.ts), a survivor's kept by being handed on.
  roundScoped: true,
  step: stepBomb,
  interact: {
    reach: BOMB_REACH,
    hold: 0,
    prompt: "bomb",
    can: canUse,
    // A press alone: a dropped bomb is taken up. (Planting and defusing ask for a held E: `channel`.)
    use: (ctx, s, e) => takeBomb(ctx, s, e, "used"),
    channel: holdFor,
    done: finishHold,
  },
};

/** E acts on the bomb by its state: an attacker takes up one that lies, plants one he carries; a defender defuses one planted. */
function canUse(ctx: SimRead, s: Readonly<OwnSoldier>, e: Known<BombEntity>): boolean {
  if (!s.alive) return false;
  if (e.state === BOMB_STATE.Dropped) return attacks(ctx, s);
  return plantable(ctx, s, e) || defusable(ctx, s, e);
}

/** The held E the bomb asks of `s` now: its plant, or its defuse (null: a press does it, or nothing). */
function holdFor(_ctx: SimContext, s: Soldier, e: BombEntity): HoldDef | null {
  const def = bombDef(e);
  if (e.state === BOMB_STATE.Carried) return { what: PLANT_BOMB, time: def.plantTime, tool: NO_ITEM };
  if (e.state === BOMB_STATE.Planted) return { what: DEFUSE_BOMB, time: defuseTime(s, e), tool: NO_ITEM };
  return null;
}

/** A held E ran its time on the bomb. */
function finishHold(ctx: SimContext, s: Soldier, e: BombEntity, what?: string): void {
  if (what === PLANT_BOMB) plantBomb(ctx, s, e);
  else if (what === DEFUSE_BOMB) defuseBomb(ctx, s, e);
}

/** One tick of the bomb by its state. */
function stepBomb(ctx: SimContext, e: BombEntity): void {
  if (e.state === BOMB_STATE.Carried) stepCarried(ctx, e);
  else if (e.state === BOMB_STATE.Dropped) stepDropped(ctx, e);
  else if (e.state === BOMB_STATE.Planted) stepPlanted(ctx, e);
}

/** The bomb's one factory (the record's keys in a fixed order): `def` carried by attacker `s`. */
export function spawnBomb(ctx: SimContext, def: string, s: Soldier): BombEntity {
  const fields: EntityFields<BombEntity> = {
    x: s.x,
    y: s.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: s.aim,
    owner: s.id,
    team: s.team,
    def,
    state: BOMB_STATE.Carried,
    carrier: s.id,
    by: -1,
    site: "",
    plantedAt: -1,
    until: -1,
    defuser: -1,
    beepAt: -1,
  };
  return ctx.world.spawn(BOMB, fields);
}

/** The bomb rides with its carrier, turned as he is. */
function ride(e: BombEntity, s: Soldier): void {
  e.x = s.x;
  e.y = s.y;
  e.angle = s.aim;
}

/** Carried: it is where he is; he gone or dead, it lies where he was. */
function stepCarried(ctx: SimContext, e: BombEntity): void {
  const s = ctx.world.soldier(e.carrier);
  if (!s || !s.alive) return dropBomb(ctx, e, s ? "died" : "gone");
  ride(e, s);
}

/** Dropped: an attacker walking over it takes it up. */
function stepDropped(ctx: SimContext, e: BombEntity): void {
  let best: Soldier | null = null;
  let bestD = BOMB_PICKUP;
  for (const id of ctx.world.near(e.x, e.y, BOMB_PICKUP, LAYER.Body, near)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || s.summon !== null || !attacks(ctx, s)) continue;
    const d = smath.hypot(s.x - e.x, s.y - e.y);
    if (d > bestD || !tilesClear(ctx.map, s.x, s.y, e.x, e.y)) continue;
    best = s;
    bestD = d;
  }
  if (best) takeBomb(ctx, best, e, "walked");
}

const near: number[] = [];

/** Attacker `s` takes the dropped bomb up (`how`: "walked", "used"). */
export function takeBomb(ctx: SimContext, s: Soldier, e: BombEntity, how: string): void {
  if (e.state !== BOMB_STATE.Dropped) return;
  e.state = BOMB_STATE.Carried;
  e.carrier = s.id;
  e.owner = s.id;
  e.team = s.team;
  ride(e, s);
  bombEvent(ctx, "taken", e, s.id, how);
}

/** The bomb is let go of where it was (`why`: "died", "gone"). */
export function dropBomb(ctx: SimContext, e: BombEntity, why: string): void {
  const by = e.carrier;
  e.state = BOMB_STATE.Dropped;
  e.carrier = -1;
  bombEvent(ctx, "dropped", e, by, why);
}

/**
 * Where bomb `e` is put down by `s`: a step ahead of him, where that is open floor, no prop and still in the site; else
 * where he stands.
 */
function plantSpot(ctx: SimContext, s: Soldier, e: BombEntity, site: NonNullable<ReturnType<typeof siteAt>>): { x: number; y: number } {
  const x = s.x + smath.cos(s.aim) * bombDef(e).ahead;
  const y = s.y + smath.sin(s.aim) * bombDef(e).ahead;
  const open = ctx.map.isWalkable(Math.floor(x), Math.floor(y)) && tilesClear(ctx.map, s.x, s.y, x, y) && inRegion(site, x, y);
  const blocked = ctx.map.obstacles.some((o) => smath.hypot(x - o.x, y - o.y) < o.r);
  return open && !blocked ? { x, y } : { x: s.x, y: s.y };
}

/** `s` finished planting the bomb it carries: it stands, the fuse runs, the objective is live for the attackers. */
function plantBomb(ctx: SimContext, s: Soldier, e: BombEntity): void {
  const site = siteAt(ctx.map.data, s.x, s.y);
  if (e.state !== BOMB_STATE.Carried || e.carrier !== s.id || !site) return;
  const def = bombDef(e);
  // (Answers false outside a live round: nothing is planted then.)
  if (!objectiveLive(ctx, STRIKE_SIDE.Attackers, "planted", s.id, def.fuse)) return;
  const now = ctx.state.time;
  const at = plantSpot(ctx, s, e, site);
  e.state = BOMB_STATE.Planted;
  e.carrier = -1;
  e.owner = s.id;
  e.team = s.team;
  e.x = at.x;
  e.y = at.y;
  e.z = 0;
  e.by = s.id;
  e.site = site.name;
  e.plantedAt = now;
  e.until = now + def.fuse;
  e.beepAt = now;
  bombEvent(ctx, "planted", e, s.id, site.name);
  objectiveBonus(ctx, s.id, "planted");
}

/** `s` finished defusing the planted bomb — unless its fuse ran out on this very tick: it goes off then. */
function defuseBomb(ctx: SimContext, s: Soldier, e: BombEntity): void {
  if (e.state !== BOMB_STATE.Planted || !roundOn(ctx) || fuseOut(ctx.state.time, e)) return;
  e.state = BOMB_STATE.Defused;
  e.defuser = -1;
  e.until = -1;
  objectiveOff(ctx);
  if (!objectiveEnds(ctx, STRIKE_SIDE.Defenders, "defused", s.id)) return;
  bombEvent(ctx, "defused", e, s.id);
  objectiveBonus(ctx, s.id, "defused");
}
