/**
 * The `unit` entity kind (sim/units/types.ts `UnitEntity`): one fighter of the base-war mode. It steps in the control
 * phase — it looks for a target, turns its gun and fires it (sim/units/fight.ts), and walks its lane
 * (sim/units/move.ts) — and is a body under LAYER.Body: rounds, blades and blasts meet it, and its friends' rounds pass
 * it by (`friendsPass`).
 *
 * A blow lands through the one damage path (sim/damage/damage.ts `applyDamage`: its profile's resistance), then the
 * bonus of its source against its tags (a rocket's against a "vehicle"). At 0 it is down: the `unitDown` event,
 * the mode's `onUnitDeath` (its bounty), and it leaves the world.
 */
import { UNITS } from "../content";
import type { SimContext } from "../context";
import type { DamageInfo } from "../damage/types";
import { unitDiedFor } from "../teams/mode-registry";
import { friendly } from "../teams/teams";
import { TICK_DT } from "../types";
import { LAYER, PHASE, type BodyShape, type EntityKindDef } from "../world/entity";
import { stepFight } from "./fight";
import { stepMove } from "./move";
import { UNIT_KIND, type UnitDef, type UnitEntity, type UnitRecord } from "./types";

export const UNIT: EntityKindDef<UnitEntity> = {
  id: UNIT_KIND,
  phase: PHASE.Control,
  layers: LAYER.Body,
  extent: (e) => unitDef(e).radius,
  interpolate: true,
  // A match's own fighters: a new round of nothing clears them (the mode ends a match).
  roundScoped: false,
  body: (e): BodyShape => bodyOf(unitDef(e)),
  step: stepUnit,
  damage: damageUnit,
  friendsPass: true,
};

/** A unit's definition. */
export const unitDef = (e: Readonly<UnitRecord>): UnitDef => UNITS.get(e.def);

/** Each definition's body, made once. */
const BODIES = new Map<string, BodyShape>();

function bodyOf(def: UnitDef): BodyShape {
  let b = BODIES.get(def.id);
  if (!b) {
    b = Object.freeze({ shape: "circle", r: def.radius, hw: 0, z0: def.lift, z1: def.lift + def.height, profile: def.profile });
    BODIES.set(def.id, b);
  }
  return b;
}

/** One tick of a unit: it fights, then walks (one that is firing stands, unless its lane falls back). */
function stepUnit(ctx: SimContext, e: UnitEntity): void {
  const def = unitDef(e);
  const firing = stepFight(ctx, e, def);
  stepMove(ctx, e, def, firing);
  stepMend(ctx, e, def);
}

/** A medic's pulse: once a second, every hurt friendly unit within its reach gets `heal` hit points back. */
function stepMend(ctx: SimContext, e: UnitEntity, def: UnitDef): void {
  if (def.heal <= 0) return;
  e.mend -= TICK_DT;
  if (e.mend > 0) return;
  e.mend += 1;
  for (const id of ctx.world.near(e.x, e.y, def.healRange, LAYER.Body, mendIds)) {
    const o = ctx.world.get(id);
    if (!o || o.kind !== UNIT_KIND || !friendly(ctx.state, e, o)) continue;
    const u = o as UnitEntity;
    if (u.hp >= u.maxHp) continue;
    const amount = Math.min(def.heal, u.maxHp - u.hp);
    u.hp += amount;
    ctx.emit("heal", { targetId: u.id, targetKind: UNIT_KIND, amount, hpLeft: u.hp, source: def.id });
  }
}

const mendIds: number[] = [];

/** A blow lands on unit `e` (its resistance applied already): its dealer's bonus, the hit, and at 0 its end. */
function damageUnit(ctx: SimContext, e: UnitEntity, info: DamageInfo): number {
  if (e.hp <= 0) return 0;
  const damage = Math.max(0, Math.round(info.damage * bonusOf(info.source, unitDef(e))));
  e.hp = Math.max(0, e.hp - damage);
  ctx.emit("hit", {
    targetId: e.id,
    targetKind: UNIT_KIND,
    attackerId: info.attackerId,
    source: info.source,
    damage,
    armourDamage: 0,
    hpLeft: e.hp,
    x: info.x,
    y: info.y,
    z: info.z,
    angle: info.angle,
    headshot: false,
    ...(info.distance !== undefined ? { distance: info.distance } : {}),
    damageType: info.type,
    ...(info.zone !== undefined ? { zone: info.zone } : {}),
    ...(info.byId >= 0 ? { byId: info.byId } : {}),
  });
  if (e.hp <= 0) unitDown(ctx, e, info);
  return damage;
}

/**
 * What a blow from `source` (its item) adds against a target of `def`'s tags: the bonus of the units that fire that
 * item (a rocket trooper's RPG against a "vehicle" — a rocket's, whoever launched it: the design's hard tag).
 */
function bonusOf(source: string, def: UnitDef): number {
  let k = 1;
  for (const by of UNITS.all) {
    if (by.item !== source) continue;
    for (const tag of def.tags) if (Object.hasOwn(by.bonus, tag)) k *= by.bonus[tag]!;
    break;
  }
  return k;
}

/** Unit `e` is down: it says so (`unitDown`), the mode is told (its bounty), and it leaves the world. */
function unitDown(ctx: SimContext, e: UnitEntity, info: DamageInfo): void {
  const killerTeam = killerTeamOf(ctx, info);
  ctx.emit("unitDown", {
    unitId: e.id,
    def: e.def,
    team: e.team,
    squad: e.squad,
    killerId: info.attackerId,
    byId: info.byId,
    killerTeam,
    source: info.source,
    x: e.x,
    y: e.y,
    angle: info.angle,
  });
  unitDiedFor(ctx, { unit: e.def, team: e.team, killerTeam, killerOwner: info.attackerId });
  ctx.world.remove(e, "killed");
}

/** The side whose blow it was: the dealing entity's, else the credited soldier's (-1: the world's). */
function killerTeamOf(ctx: SimContext, info: DamageInfo): number {
  const by = info.byId >= 0 ? ctx.world.get(info.byId) : undefined;
  if (by && by.team >= 0) return by.team;
  if (info.attackerId < 0) return -1;
  const s = ctx.world.soldier(info.attackerId);
  return s ? s.team : -1;
}
