/**
 * The mine kind (ROADMAP Phase 5; docs/design/foundation.md §4 Phase 5):
 * what a soldier plants and leaves armed — an AP mine in the dirt, an AT
 * plate, a tripwire's box on a wall — is an entity of the `mine` kind,
 * configured by its definition (MINES, content: sim/deployables/types.ts
 * `MineDef`), stepping in the deployed phase.
 *
 * - **Placed** (`deploy`, the deploy behaviour's factory: sim/items/deploy.ts)
 *   where the spot is, owned by the soldier and its team, known to its team;
 *   on a wall its beam runs along the face's normal to the first solid, no
 *   longer than its trigger's length, at the height it was mounted at.
 * - **One tick** (id order): enemies that see it learn where it is
 *   (sim/deployables/spotting.ts); unarmed, it arms (`mineArmed`: its click
 *   and blink) once its arming time has run; armed, its trigger looks for an
 *   enemy to set it off (sim/deployables/triggers.ts) — `mineTrip`, then its
 *   delay: a bounding charge leaps meanwhile and bursts in the air, a
 *   tripwire clicks — and it goes off.
 * - **Going off**: out of the world ("went-off"), then its payload where it
 *   is (PAYLOADS: a blast, a directional one along a tripwire's beam),
 *   credited to its owner with its item (the kill feed's icon).
 * - **A body** (in a band of heights: a blast reaches it; a round aimed at it
 *   strikes a tripwire's box, but passes a land mine by — its body's
 *   `roundsPass`, the gadgets playtest): a blow takes its hp (`mineHit`); at 0
 *   it cooks off where it lies after its definition's `cookoff` — a tripwire
 *   shot, or any mine set off by the blast of another (a chain of them goes off
 *   one after another).
 */
import * as smath from "../../core/smath";
import { MINES } from "../content";
import type { SimContext, SimRead } from "../context";
import type { DamageInfo } from "../damage/types";
import { traceLine } from "../hitscan";
import { setOff, type PayloadSource } from "../projectiles/payloads";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { gone, LAYER, PHASE, type BodyShape, type DeploySpot, type EntityKindDef } from "../world/entity";
import { spotMine, teamBit } from "./spotting";
import { triggeredBy } from "./triggers";
import type { MineDef, MineEntity } from "./types";
import type { Known } from "../known";

export type { MineEntity } from "./types";

/** A mine's definition. */
export const mineDef = (m: Readonly<Pick<MineEntity, "def">>): MineDef => MINES.get(m.def);

export const MINE: EntityKindDef<MineEntity> = {
  id: "mine",
  phase: PHASE.Deployed,
  // A body (rounds and blasts meet it), and what a body walking in sets off.
  layers: LAYER.Body | LAYER.Trigger,
  extent: (m) => mineDef(m).body.r,
  // A bounding charge leaps: its height glides between ticks.
  interpolate: true,
  roundScoped: true,
  step: stepMine,
  body: bodyOf,
  damage: damageMine,
  deploy: placeMine,
  refuse: tooClose,
};

/** A mine of `def` at `at` would be closer to another mine (of anyone's) than either's spacing: "too-close". */
function tooClose(ctx: SimRead, _by: unknown, def: string, at: DeploySpot): string | null {
  const spacing = MINES.get(def).spacing;
  for (const m of ctx.world.all(MINE)) {
    if (gone(m)) continue;
    if (smath.hypot(m.x - at.x, m.y - at.y) < Math.max(spacing, mineDef(m).spacing)) return "too-close";
  }
  return null;
}

/** Every mine in the world, in id order. */
export const mines = (ctx: SimContext): readonly MineEntity[] => ctx.world.all(MINE);

/** A mine of definition `def` placed at `at` by `by` (the kind's one factory: the record's keys in a fixed order). */
function placeMine(ctx: SimContext, by: Soldier, def: string, at: DeploySpot): MineEntity {
  const d = MINES.get(def);
  const wall = d.mount === "wall";
  const nx = wall ? smath.cos(at.angle) : 0;
  const ny = wall ? smath.sin(at.angle) : 0;
  return ctx.world.spawn(MINE, {
    x: at.x,
    y: at.y,
    z: at.z,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: at.angle,
    owner: by.id,
    team: by.team,
    def: d.id,
    item: itemOf(by),
    armIn: d.arm,
    hp: d.body.hp,
    fuse: -1,
    by: -1,
    nx,
    ny,
    beam: d.trigger.kind === "beam" ? beamLength(ctx, at.x, at.y, at.z, nx, ny, d.trigger.length) : 0,
    seen: teamBit(by.team),
    lift: 0,
    seenAt: ctx.state.time,
  });
}

/** What the soldier has in hand (the item placing it, when it places at once). */
function itemOf(s: Soldier): string {
  for (const it of s.items) if (it.uid === s.hand) return it.def;
  return "world";
}

/** How far a beam from (x, y), `z` up, along (nx, ny) runs: to the first solid or thin post, at most `max` m. */
export function beamLength(ctx: SimContext, x: number, y: number, z: number, nx: number, ny: number, max: number): number {
  if (nx === 0 && ny === 0) return 0;
  const hit = traceLine(ctx.map, x, y, z, nx, ny, 0, max);
  return hit ? hit.t : max;
}

/**
 * What blasts meet — and rounds, but for a land mine (`roundsPass`): its disc in its band over where it sits (a leaping
 * charge's with it); nothing once it went off.
 */
function bodyOf(m: Known<MineEntity>): BodyShape | null {
  if (gone(m)) return null;
  const b = mineDef(m).body;
  const z0 = m.z + m.lift + b.z0;
  const z1 = m.z + m.lift + b.z1;
  return b.roundsPass ? { shape: "circle", r: b.r, hw: 0, z0, z1, profile: b.profile, roundsPass: true } : { shape: "circle", r: b.r, hw: 0, z0, z1, profile: b.profile };
}

/** One tick of a mine: spotted, arming, watching its trigger, or on its way to going off. */
function stepMine(ctx: SimContext, m: MineEntity): void {
  const def = mineDef(m);
  if (m.fuse >= 0) {
    fly(m, def);
    m.fuse = Math.max(0, m.fuse - TICK_DT);
    if (m.fuse === 0) goOff(ctx, m, def);
    return;
  }
  spotMine(ctx, m, def);
  if (m.armIn > 0) {
    m.armIn = Math.max(0, m.armIn - TICK_DT);
    if (m.armIn === 0) ctx.emit("mineArmed", { entityId: m.id, def: m.def, item: m.item, owner: m.owner, x: m.x, y: m.y, z: m.z });
    return;
  }
  const by = triggeredBy(ctx, m, def.trigger);
  if (by >= 0) trip(ctx, m, def, by);
}

/** Set off by `by` (its trigger): it goes off after its delay (at once with none), a bounding charge leaping first. */
function trip(ctx: SimContext, m: MineEntity, def: MineDef, by: number): void {
  m.by = by;
  m.fuse = def.delay;
  ctx.emit("mineTrip", { entityId: m.id, def: m.def, item: m.item, by, x: m.x, y: m.y, z: m.z, delay: def.delay, bound: def.bound?.height ?? 0 });
  if (m.fuse <= 0) goOff(ctx, m, def);
}

/**
 * A bounding charge set off by a body leaps: up to its height over its delay, slowing as it rises (it is thrown up and
 * bursts near the top of its leap). One cooking off from a blow does not leap.
 */
function fly(m: MineEntity, def: MineDef): void {
  if (!def.bound || m.by < 0 || def.delay <= 0) return;
  const t = Math.min(1, 1 - (m.fuse - TICK_DT) / def.delay);
  m.lift = def.bound.height * (1 - (1 - t) * (1 - t));
  m.vz = (2 * def.bound.height * (1 - t)) / def.delay;
}

/** It goes off: out of the world, then its payload where it is — facing out of its wall, for a directional one. */
function goOff(ctx: SimContext, m: MineEntity, def: MineDef): void {
  ctx.world.remove(m, "went-off");
  const at: PayloadSource = { id: m.id, owner: m.owner, team: m.team, item: m.item, x: m.x, y: m.y, z: m.z + m.lift };
  setOff(ctx, def.mount === "wall" ? { ...at, nx: m.nx, ny: m.ny, nz: 0 } : at, def.payload);
}

/** A blow (a round, a blast) takes its hp; at 0 it cooks off where it lies. The damage it took. */
function damageMine(ctx: SimContext, m: MineEntity, info: DamageInfo): number {
  if (m.fuse >= 0 && m.by >= 0) return 0;
  const def = mineDef(m);
  const dealt = Math.max(0, Math.min(m.hp, info.damage));
  m.hp -= dealt;
  ctx.emit("mineHit", { entityId: m.id, def: m.def, attackerId: info.attackerId, source: info.source, x: info.x, y: info.y, z: info.z, damage: dealt, hpLeft: m.hp });
  if (m.hp <= 0 && m.fuse < 0) {
    m.by = -1;
    m.fuse = def.cookoff;
    if (m.fuse <= 0) goOff(ctx, m, def);
  }
  return dealt;
}

/** Soldier `owner` left the game: what it planted goes with it. */
export function clearMinesOf(ctx: SimContext, owner: number): void {
  for (const m of [...ctx.world.all(MINE)]) if (m.owner === owner) ctx.world.remove(m, "left");
}
