import { control } from "../hooks/control";
/**
 * The one damage path (docs/design/foundation.md §3.4, F2): every blow — a
 * bullet, a pellet, a blade, a blast — is a `DamageInfo` handed to
 * `applyDamage(ctx, targetId, info)`, which returns the damage dealt:
 *
 * 1. The `damage` hooks, in their order, may change or cancel it (a mode's
 *    rules, later scripts; sim/hooks.ts); then the match's rules (sim/damage/ruled.ts:
 *    nothing off its attacker's screen where that is the rule, a friend's share, the damage scale).
 * 2. The target's resistance profile (sim/damage/profiles.ts): the type's
 *    scale, facing armour (the face struck, from its heading), the threshold;
 *    then what the statuses it carries make of a blow of that type (their
 *    `scale`: soaked doubles a current's).
 * 3. A soldier: a riot shield takes what it covers of a blow from where its
 *    plate stands (sim/melee/shield.ts); god mode spares humans (a rule, checked here), then its
 *    kevlar absorbs its share of an armour-taking type (half, floored, while
 *    it lasts: `absorbArmour`; less of a round that says how much of it goes
 *    through: `armourPierce`) — or, body armour worn, its reduction in the kevlar's place (sim/armour/damage.ts:
 *    the kevlar keeps its points) —; hp; `lastHit`; the `hit` event; at 0 hp its
 *    death (sim/death.ts: killer, weapon and direction — the body falls
 *    along it —, the score, the weapon flung loose).
 * 4. An entity: its kind's `damage` (a training dummy reports the whole blow
 *    and falls over at 0: sim/dummies.ts), while it is a body.
 * 5. The status its type carries (a blade's bleeding: DamageTypeDef.status),
 *    dosed on what it hurt and did not kill (sim/damage/status.ts).
 * 6. A round (a blow with a `punch`) jolts the aim of a soldier it hit and did
 *    not kill (sim/punch.ts): by the damage, halved through armour; the `hit`
 *    event says by how much.
 * 7. Body armour: its wearer's blows harder by its `strikes` (before 1.), and
 *    its thorns' share dealt back to whoever struck it (after 3.).
 *    (sim/armour/damage.ts.)
 *
 * A blow that is not a number (NaN, ±Infinity: a slip in a caller, a hook or
 * a definition) is no blow — refused as it comes in, as a hook leaves it and
 * as resistance and armour scale it, before anything is touched: NaN hit
 * points would never reach 0 (defect A10).
 *
 * Also here: a round's falloff with distance (`falloffDamage`).
 */
import { ownGod } from "../soldier-tools";
import * as smath from "../../core/smath";
import { DAMAGE_TYPES } from "../content";
import { KEVLAR_ABSORB } from "../content/profiles";
import type { SimContext } from "../context";
import { noteDamage } from "../assists";
import { killSoldier } from "../death";
import { hurtChannel } from "../items/channel";
import { kickPunch } from "../punch";
import { nextRandom } from "../random";
import type { Soldier } from "../state";
import { creditedId } from "../summons/bond";
import { kindOf } from "../world/kind-registry";
import { actorOf } from "../teams/actors";
import { guardBlow } from "../melee/shield";
import { struckBy } from "../bot-buildings";
import { deflectBlow, guarded } from "../spawn-guard";
import { armourShare, profileOf, resist } from "./profiles";
import { ruledBlow } from "./ruled";
import { applyStatus, damageScale, type StatusBearer } from "./status";
import { armourOf } from "../armour/worn";
import { dealBack, reducedBlow, reductionOf, struckHarder } from "../armour/damage";
import type { DamageInfo } from "./types";
import { guardedBlow } from "../drone/guard";
import { askHurt } from "../hooks/harm";

export type { DamageInfo } from "./types";

/** A round's damage and how it falls off with distance (a hitscan action's). */
export interface Falloff {
  readonly damage: number;
  readonly falloff: number;
  /** Metres of full damage (0 when absent). */
  readonly falloffStart?: number;
}

/**
 * Whole-point damage of one bullet or pellet after `distance` metres: full
 * within `falloffStart`, then damage × falloff^((distance − falloffStart) / 10 m), at least 1.
 */
export function falloffDamage(def: Falloff, distance: number): number {
  const past = Math.max(0, distance - (def.falloffStart ?? 0));
  return Math.max(1, Math.round(def.damage * smath.pow(def.falloff, past / 10)));
}

/** Split a hit between health and armour: armour takes `absorb` of it (rounded down; a soldier's kevlar: half) while it lasts. */
export function absorbArmour(damage: number, armour: number, absorb = KEVLAR_ABSORB): { hp: number; armour: number } {
  const toArmour = Math.min(Math.max(0, armour), Math.floor(damage * absorb));
  return { hp: damage - toArmour, armour: toArmour };
}

/**
 * Deal a blow to a soldier or an entity by id; the damage dealt (hp lost; a
 * dummy reports the whole blow). Nothing for an id that is neither, a dead
 * soldier, an entity that is not a body now, or a blow a hook cancelled.
 */
export function applyDamage(ctx: SimContext, targetId: number, info: DamageInfo): number {
  let blow: DamageInfo | null = info;
  if (!Number.isFinite(blow.damage)) return 0;
  for (const hook of ctx.hooks.damage.list) {
    blow = hook(ctx, targetId, blow);
    if (!blow || !Number.isFinite(blow.damage)) return 0;
  }
  // Its dealer's armour may make it harder (the exo-suit's melee: sim/armour/damage.ts), whatever it strikes.
  blow = struckHarder(ctx, blow);
  const s = ctx.state.soldiers.find((o) => o.id === targetId);
  if (s) {
    // The match's rules over it: off its attacker's screen, a friend's share, the damage scale (sim/damage/ruled.ts).
    const ruled = ruledBlow(ctx, s.id, s.x, s.y, s, blow);
    return ruled ? damageSoldier(ctx, s, ruled) : 0;
  }
  const e = ctx.world.get(targetId);
  if (!e) return 0;
  const kind = kindOf(e);
  const body = kind.body?.(e) ?? null;
  if (!kind.damage || !body) return 0;
  const ruled = ruledBlow(ctx, e.id, e.x, e.y, null, blow);
  if (!ruled) return 0;
  blow = ruled;
  const bearer = e as unknown as Partial<StatusBearer>;
  const resisted = resist(profileOf(body.profile), blow, e.angle, false, ctx.state.rules.centreHitScale);
  // What it carries may scale the blow (a status's `scale`), as a soldier's does.
  let landed = bearer.status ? scaledByStatus(bearer as StatusBearer, resisted) : resisted;
  if (!Number.isFinite(landed.damage)) return 0;
  if (ctx.hooks.entityDamage.size) {
    const p = control(ctx, "entityDamage", { entityId: e.id, kind: e.kind, attackerId: landed.attackerId, source: landed.source, damage: landed.damage });
    if (!p) return 0;
    landed = { ...landed, damage: p.damage };
  }
  const hp = (e as unknown as { hp?: number }).hp;
  if (hp !== undefined && landed.damage >= hp && ctx.hooks.entityDestroy.size && !control(ctx, "entityDestroy", { entityId: e.id, kind: e.kind, attackerId: landed.attackerId, source: landed.source })) landed = { ...landed, damage: Math.max(0, hp - 1) };
  const dealt = kind.damage(ctx, e, landed);
  if (bearer.status && !e.dead && kind.body?.(e)) carryStatus(ctx, bearer as StatusBearer, landed, dealt);
  return dealt;
}

/** The `hit` event's mark of a blow a piece of body armour took some of. */
const ARMOURED = { armoured: true } as const;

/** A blow lands on a soldier (the hooks have had their say). */
function damageSoldier(ctx: SimContext, victim: Soldier, info: DamageInfo): number {
  if (!victim.alive) return 0;
  // Inside an enclosed hull (sim/seats/seats.ts): only blows coming through the hull itself (blast share, crash,
  // wreck: `byId === victim.seat`), ongoing status pulses, or explicit script blows reach the occupant.
  if (victim.hidden && !info.pulse && !(victim.seat >= 0 && info.byId === victim.seat && (info.type === "explosive" || info.type === "crush")) && !info.source.startsWith("script:")) return 0;
  // Protected after its spawn (sim/spawn-guard.ts): the blow is turned away whole.
  if (guarded(victim)) return deflectBlow(ctx, victim, info);
  // A riot shield takes what it covers of a blow from where it stands (sim/melee/shield.ts): the rest reaches the body.
  const past = guardBlow(ctx, victim, info);
  if (!past) return 0;
  // Its body's profile (its actor's: "soldier").
  const profile = profileOf(actorOf(victim).profile);
  // ... and what it carries may scale it (a status's `scale`: soaked, a current bites twice as deep).
  // (A helmet counts while the armour it is worn with lasts.)
  const spared = (ctx.state.rules.godMode && !victim.isBot) || ownGod(victim);
  const protectedInfo = spared ? past : guardedBlow(ctx, victim, past);
  let blow = scaledByStatus(victim, resist(profile, protectedInfo, victim.aim, victim.helmet && victim.armour > 0, ctx.state.rules.centreHitScale));
  // (The match's god mode spares every person; a soldier's own — the console's `god` — spares it: sim/soldier-tools.ts.)
  // Body armour worn (sim/armour/damage.ts): its reduction stands in for the kevlar's share, whose points are kept.
  if (ctx.hooks.hitResolve.size) {
    const p = control(ctx, "hitResolve", { targetId: victim.id, attackerId: blow.attackerId, source: blow.source, damage: blow.damage, headshot: blow.headshot ?? false });
    if (!p) return 0;
    blow = { ...blow, damage: p.damage, headshot: p.headshot };
  }
  const worn = armourOf(victim);
  const share = worn ? 0 : armourShare(profile, blow.type);
  const landed = worn ? reducedBlow(worn, blow) : blow;
  // Armour worn as the blow lands, of a kind its type meets: it halves the aim punch (sim/punch.ts).
  const armoured = worn ? reductionOf(worn, blow.type) > 0 : victim.armour > 0 && share > 0;
  const absorbed = absorbArmour(spared ? 0 : Math.max(0, landed.damage), victim.armour, kevlarShare(share, blow));
  if (!Number.isFinite(absorbed.hp) || !Number.isFinite(absorbed.armour)) return 0;
  // What it takes of health and kevlar, as the hooks after armour leave it (sim/hooks/harm.ts): none, nothing lands.
  const split = askHurt(ctx, ctx.hooks.hurt, victim.id, blow, absorbed);
  if (!split) return 0;
  victim.armour = Math.max(0, victim.armour - split.armour);
  victim.hp = Math.max(0, victim.hp - split.hp);
  // An enemy's part in this life, for the assist when someone else kills it (sim/assists.ts): a summon's is its master's.
  noteDamage(ctx, victim, creditedId(ctx.state, blow.attackerId), split.hp);
  const headshot = blow.headshot ?? false;
  const source = blow.source;
  victim.lastHit = { attackerId: blow.attackerId, source, angle: blow.angle, damage: split.hp, tick: ctx.state.tick, headshot };
  // A blow that lands (not a status's own pulse) breaks a channel that a blow breaks: a bandage, a medkit (Phase 6).
  if (!blow.pulse) hurtChannel(ctx, victim);
  // A bot hurt by a thing that fights on its own (a building that fires) holds it against it (sim/bot-buildings.ts).
  if (victim.bot && blow.byId >= 0) struckBy(ctx, victim, blow.byId);
  // A round jolts the aim of the soldier it hit (god mode spares the health, not the jolt); a dead one's is moot.
  const punch = blow.punch !== undefined && victim.hp > 0 ? kickPunch(victim, blow.punch, blow.damage, blow.angle, armoured, ctx.state.tick) : 0;
  ctx.emit("hit", {
    targetId: victim.id,
    targetKind: "soldier",
    attackerId: blow.attackerId,
    source,
    damage: split.hp,
    armourDamage: split.armour,
    hpLeft: victim.hp,
    x: blow.x,
    y: blow.y,
    z: blow.z,
    angle: blow.angle,
    headshot,
    ...(blow.distance !== undefined ? { distance: blow.distance } : {}),
    damageType: blow.type,
    ...(blow.zone !== undefined ? { zone: blow.zone } : {}),
    ...(punch !== 0 ? { punch } : {}),
    ...(worn && armoured ? ARMOURED : {}),
    ...(blow.byId >= 0 ? { byId: blow.byId } : {}),
  });
  if (victim.hp <= 0) killSoldier(ctx, victim, blow);
  else carryStatus(ctx, victim, blow, split.hp);
  // Thorns deal their share of it back to whoever struck (sim/armour/damage.ts).
  if (worn?.thorns) dealBack(ctx, victim, worn, blow, split.hp, applyDamage);
  return split.hp;
}

/**
 * A blow as the statuses its target carries let it land (`StatusDef.scale`, sim/damage/status.ts `damageScale`): in
 * whole points. The same object when none of them scales its type.
 */
function scaledByStatus(bearer: StatusBearer, blow: DamageInfo): DamageInfo {
  const k = damageScale(bearer, blow.type);
  return k === 1 ? blow : { ...blow, damage: Math.round(blow.damage * k) };
}

/**
 * Share of a blow the wearer's armour takes: the profile's for its type (0: none, or not of this type), unless the
 * round says how much of it goes through (`armourPierce`: a Five-SeveN's 5.7 leaves the kevlar 9 %).
 */
function kevlarShare(profileShare: number, blow: DamageInfo): number {
  if (profileShare <= 0 || blow.armourPierce === undefined) return profileShare;
  return Math.min(1, Math.max(0, 1 - blow.armourPierce));
}

/**
 * The status a blow's type carries (DamageTypeDef.status: a blade's
 * bleeding), dosed on a bearer it hurt: `perDamage` of it per point dealt,
 * with probability `chance` (a draw from the state's RNG only when it is a
 * chance: no type carries one today).
 */
function carryStatus(ctx: SimContext, bearer: StatusBearer, blow: DamageInfo, dealt: number): void {
  const carried = DAMAGE_TYPES.get(blow.type).status;
  if (!carried || dealt <= 0) return;
  if (carried.chance < 1 && nextRandom(ctx.state) >= carried.chance) return;
  applyStatus(ctx, bearer, carried.id, carried.perDamage * dealt, { source: blow.source, by: blow.attackerId });
}
