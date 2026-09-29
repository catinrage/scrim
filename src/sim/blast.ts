/**
 * What grenades do when they go off (PLAN §4 "Grenades"):
 *
 * - **HE**: `explode`, then every body within HE.radius takes up to 95
 *   damage, falling off linearly with the distance to its nearest point, if
 *   the blast reaches its torso through the tile height field (`clearLine`:
 *   walls stop it, a crate shields a blast on the floor, a grenade on a crate
 *   top reaches over the block). It hurts the thrower, and teammates only with
 *   friendly fire. Armour, god mode and deaths go through `applyDamage`
 *   (sim/damage/damage.ts), as an `explosive` blow.
 *   It shoves loose weapons and grenades (sim/blast-push.ts) and blows a
 *   hole through smoke (sim/smoke-carve.ts).
 * - **Flashbang**: `flash`, then each living soldier who could see it
 *   (`lineOfSight` from the flash to their eyes: the height field, and dense
 *   smoke) is blinded by how directly they faced it
 *   and how close it was (`blind`). The whiteout holds, then fades
 *   (`decayBlind`, once per tick).
 * - **Smoke**: a cloud of SMOKE_RADIUS that blocks sight until 15 s after it
 *   starts (its size and density over time are `smokeExtent()`), then ends.
 *   Bullets and HE blasts carve holes through it for a moment
 *   (sim/smoke-carve.ts). It drifts downwind on the one wind (sim/weather.ts
 *   `windAt`, gusts and all: `smokeDrift`), its holes with it, from the
 *   canister (`originX`, `originY`), never off the ground the canister lies
 *   on: everything that reads the cloud — sight, the eye's row, the veil, the
 *   puffs — follows its centre in the state.
 */
import { smoothstep } from "../core/math";
import type { SimContext } from "./context";
import { pushLoose } from "./blast-push";
import { applyDamage } from "./damage/damage";
import { DUMMY, type DummyEntity } from "./dummies";
import type { Target } from "./hitscan";
import { clearLine, lineOfSight } from "./los";
import { SMOKE_BLOCKS_SIGHT, SMOKE_FADE } from "./smoke";
import { carveBlast, pruneCarves } from "./smoke-carve";
import type { ProjectileEntity } from "./grenades";
import type { SimRules, SmokeCloud, Soldier } from "./state";
import { eyeHeight } from "./stance";
import { TICK_DT } from "./types";
import { windAt, type WindNow } from "./weather";
import { LAYER } from "./world/entity";

export const HE = {
  /** Damage at the body, before armour. */
  damage: 95,
  /** Nothing beyond this reach (m, to the body's nearest point). */
  radius: 4.5,
  /** The blast's centre above the grenade (m), and the torso height it must reach. */
  lift: 0.2,
  bodyZ: 1.0,
  /** What it beats of facing armour (foundation F2: a Humvee's sides, not a tank's). */
  penetration: 0.5,
} as const;

export const FLASH = {
  /** Full effect up to `near` (m), none from `far`. */
  near: 3,
  far: 20,
  /** Share of the effect left when facing directly away. */
  behind: 0.1,
  /** Seconds a full whiteout holds before it fades (scaled by the amount), and the fade per second. */
  holdMax: 1.8,
  decay: 0.45,
  /** Weaker than this does nothing. */
  min: 0.03,
  /** The flash's height above the grenade (m). */
  lift: 0.2,
} as const;

/** Full radius of a smoke cloud (m). */
export const SMOKE_RADIUS = 3.5;
/** Seconds a cloud lasts: dense enough to block sight for 15 s, then thinning away. */
export const SMOKE_DURATION = 15 + SMOKE_FADE * SMOKE_BLOCKS_SIGHT;
/** Clouds at once; the oldest ends first. */
export const MAX_SMOKES = 16;
/**
 * A cloud's centre drifts at this share of the wind (sim/weather.ts windAt):
 * the canister keeps feeding it where it lies, so the cloud leans downwind
 * rather than sailing off — about 1.5 m over its life in the default breeze
 * (2 m/s) — and never faster than SMOKE_DRIFT_MAX (m/s) in a gale.
 */
export const SMOKE_WIND_SHARE = 0.05;
export const SMOKE_DRIFT_MAX = 0.3;

const gusting: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };

/** How fast a cloud's centre drifts at sim time `time` (m/s), on the rules' wind; written into `out`. */
export function smokeDrift(rules: Readonly<SimRules>, time: number, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  const w = windAt(rules, time, gusting);
  const k = Math.min(SMOKE_WIND_SHARE, SMOKE_DRIFT_MAX / Math.max(w.speed, 1e-9));
  out.x = w.x * k;
  out.y = w.y * k;
  return out;
}

/** HE damage (whole points) at `reach` metres from the body: 95 at the body, 0 from 4.5 m. */
export function heDamageAt(reach: number): number {
  if (reach >= HE.radius) return 0;
  return Math.round(HE.damage * (1 - Math.max(0, reach) / HE.radius));
}

/** Flash whiteout 0..1 for a soldier facing it at `facingCos` (1 = straight at it) from `distance` m. */
export function flashAmount(facingCos: number, distance: number): number {
  const facing = 1 - (1 - FLASH.behind) * (1 - smoothstep(-0.3, 0.85, facingCos));
  const near = 1 - smoothstep(FLASH.near, FLASH.far, distance);
  return Math.min(1, Math.max(0, facing * near));
}

/** One tick of a soldier's flash blindness: it holds, then fades. */
export function decayBlind(s: Soldier, dt = TICK_DT): void {
  if (s.flashHold > 0) {
    s.flashHold = Math.max(0, s.flashHold - dt);
    return;
  }
  if (s.flashBlind > 0) s.flashBlind = Math.max(0, s.flashBlind - FLASH.decay * dt);
}

/** An HE grenade goes off. */
export function explodeHe(ctx: SimContext, g: ProjectileEntity): void {
  ctx.emit("explode", { grenadeId: g.id, ownerId: g.owner, x: g.x, y: g.y, z: g.z, radius: HE.radius });
  // It blows a hole through any smoke it reaches (sim/smoke-carve.ts), which fills back in,
  // and shoves the weapons on the floor and the grenades about (sim/blast-push.ts).
  carveBlast(ctx, g.x, g.y, HE.radius);
  pushLoose(ctx, g);
  const oz = g.z + HE.lift;
  for (const t of blastTargets(ctx, g)) {
    const distance = Math.hypot(t.x - g.x, t.y - g.y);
    const damage = heDamageAt(distance - t.r);
    // To the torso, crouched or not: a grenade on the low wall a soldier crouches behind still reaches him.
    if (damage <= 0 || !clearLine(ctx.map, g.x, g.y, oz, t.x, t.y, HE.bodyZ)) continue;
    const angle = distance > 1e-6 ? Math.atan2(t.y - g.y, t.x - g.x) : 0;
    applyDamage(ctx, t.id, {
      attackerId: g.owner,
      source: "he",
      damage,
      angle,
      x: t.x - Math.cos(angle) * t.r,
      y: t.y - Math.sin(angle) * t.r,
      z: HE.bodyZ,
      distance,
      type: "explosive",
      penetration: HE.penetration,
      byId: g.id,
      fromAbove: false,
    });
  }
}

const near: number[] = [];

/**
 * Bodies an HE blast can hurt: living soldiers (the thrower too; teammates
 * only with friendly fire), then standing dummies — those whose reach comes
 * within HE.radius (the world's hash: ids ascending, soldiers in roster order).
 */
function blastTargets(ctx: SimContext, g: ProjectileEntity): Target[] {
  const ff = ctx.state.rules.friendlyFire;
  const out: Target[] = [];
  const ids = ctx.world.near(g.x, g.y, HE.radius, LAYER.Body, near);
  for (const id of ids) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || (!ff && s.team === g.team && s.id !== g.owner)) continue;
    out.push({ kind: "soldier", id: s.id, x: s.x, y: s.y, r: s.radius });
  }
  for (const id of ids) {
    const d = ctx.world.get(id);
    if (d?.kind === DUMMY.id && (d as DummyEntity).resetTimer <= 0) out.push({ kind: "dummy", id: d.id, x: d.x, y: d.y, r: (d as DummyEntity).radius });
  }
  return out;
}

/** A flashbang pops: blind everyone who could see it, by how they faced it. */
export function popFlash(ctx: SimContext, g: ProjectileEntity): void {
  const st = ctx.state;
  ctx.emit("flash", { grenadeId: g.id, ownerId: g.owner, x: g.x, y: g.y, z: g.z });
  const oz = g.z + FLASH.lift;
  for (const s of st.soldiers) {
    if (!s.alive) continue;
    const dx = g.x - s.x;
    const dy = g.y - s.y;
    const distance = Math.hypot(dx, dy);
    const facing = distance > 1e-6 ? (dx * Math.cos(s.aim) + dy * Math.sin(s.aim)) / distance : 1;
    const amount = flashAmount(facing, distance);
    if (amount < FLASH.min) continue;
    // To its eyes, where its stance holds them (a crouched soldier behind a low wall may be shielded).
    if (!lineOfSight(ctx.map, st.smokes, g.x, g.y, s.x, s.y, oz, eyeHeight(s))) continue;
    s.flashBlind = Math.max(s.flashBlind, amount);
    s.flashHold = Math.max(s.flashHold, amount * FLASH.holdMax);
    ctx.emit("blind", { soldierId: s.id, amount, fromX: g.x, fromY: g.y });
  }
}

/** A smoke grenade starts its cloud where it lies. */
export function popSmoke(ctx: SimContext, g: Readonly<Pick<ProjectileEntity, "id" | "x" | "y">>): void {
  const st = ctx.state;
  const cloud: SmokeCloud = { id: st.nextId++, x: g.x, y: g.y, originX: g.x, originY: g.y, age: 0, duration: SMOKE_DURATION, radius: SMOKE_RADIUS, carves: [] };
  st.smokes.push(cloud);
  ctx.emit("smoke", { grenadeId: g.id, smokeId: cloud.id, x: cloud.x, y: cloud.y, radius: cloud.radius, duration: cloud.duration });
  while (st.smokes.length > MAX_SMOKES) ctx.emit("smokeEnd", { smokeId: st.smokes.shift()!.id });
}

/** Clouds age and drift; spent ones end. */
export function stepSmokes(ctx: SimContext): void {
  const st = ctx.state;
  for (let i = 0; i < st.smokes.length; ) {
    const c = st.smokes[i]!;
    c.age += TICK_DT;
    if (c.age < c.duration) {
      pruneCarves(c);
      driftSmoke(ctx, c);
      i++;
      continue;
    }
    st.smokes.splice(i, 1);
    ctx.emit("smokeEnd", { smokeId: c.id });
  }
}

const drift = { x: 0, y: 0 };

/**
 * One tick of wind: the centre moves smokeDrift × TICK_DT, its holes with
 * it, as long as it stays over ground as high as the canister's (not into a
 * wall, not off a crate top); blocked on one axis, it slides along the other.
 */
function driftSmoke(ctx: SimContext, c: SmokeCloud): void {
  c.originX ??= c.x;
  c.originY ??= c.y;
  const ground = ctx.map.groundAt(c.originX, c.originY);
  const over = (x: number, y: number) => ctx.map.inBounds(Math.floor(x), Math.floor(y)) && ctx.map.groundAt(x, y) === ground;
  smokeDrift(ctx.state.rules, ctx.state.time, drift);
  let dx = drift.x * TICK_DT;
  let dy = drift.y * TICK_DT;
  if (!over(c.x + dx, c.y + dy)) {
    if (over(c.x + dx, c.y)) dy = 0;
    else if (over(c.x, c.y + dy)) dx = 0;
    else return;
  }
  c.x += dx;
  c.y += dy;
  for (const k of c.carves) {
    k.ax += dx;
    k.ay += dy;
    k.bx += dx;
    k.by += dy;
  }
}
