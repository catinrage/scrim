/**
 * What shows round projectiles in flight that are not thrown grenades (those
 * are effects-grenades'), as their looks say (PROJECTILE_LOOKS: a rocket, a
 * 40 mm round) — or, without one, P4's plain look (a test rocket, a mortar
 * shell):
 *
 *  - a rocket's motor while it burns (the sim's `thrustShare`): a flame at its
 *    tail — a glow for the bloom and a small ball of fire that keeps its colour
 *    by day —, a warm light round it, and its smoke: puffs laid along the path
 *    it flew every `every` m, born thin and swelling, lingering and drifting on
 *    the one wind, so the trail stays where it was fired, thickens and slowly
 *    breaks up; once the motor is spent, its tracer's thinner smoke (`coast`).
 *    A rocket whose trail is smoke in the sim (`ProjectileDef.trail`, drawn as
 *    a smoke grenade's cloud is: client/systems/effects-clouds.ts) has its
 *    look say only the first wisp at the nozzle here, and no `coast`;
 *  - a faint glowing trail behind anything fast (its look's `trail`), and a
 *    glint on it, so the eye follows it.
 *
 * Their bodies are the projectile renderer's (client/renderers/projectile.ts,
 * flying.ts, shell.ts). An enemy's projectile the local eye cannot see shows
 * none of it (the fog of war). High in its flight all of it is laid at the
 * height its body is shown at, under the lens (client/altitude.ts).
 *
 * Debug (`__scrim.ext.projectiles`, for scenarios): `define(def)` registers a
 * test-only projectile definition (plain JSON under a `test-` id: content is
 * data), `launch(l)` launches one (a sandbox action, as a debug teleport is),
 * `flying()` lists what is in the world.
 */
import type { RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import { PROJECTILES } from "../../sim/content";
import type { SimEventMap } from "../../sim/events";
import type { Launch } from "../../sim/projectiles/launch";
import { thrustShare } from "../../sim/projectiles/motion-rocket";
import { PROJECTILE, type ProjectileEntity } from "../../sim/projectiles/projectile";
import type { ProjectileDef } from "../../sim/projectiles/types";
import { TEST_PREFIX } from "../../sim/registry";
import { friendly } from "../../sim/teams/teams";
import { shownHeight } from "../altitude";
import { debugOp, registerDebug } from "../debug-ext";
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import { lookOf, projectileLookOf, type MotorLook, type ProjectileLook, type TrailSmoke } from "../looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { flyingTail } from "../renderers/flying";
import { shellSize } from "../renderers/shell";
import type { ClientContext, ClientSystem } from "../system";
import { drift } from "./effects-blasts";
import { budgeted, TIER } from "./effects-core";
import type { Known } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** P4's plain motor, for what flies without a look of its own (a test rocket). */
const PLAIN_MOTOR: MotorLook = {
  flame: [4.5, 2.2, 0.7],
  flameLife: 0.07,
  light: [1.0, 0.62, 0.3],
  lightRadius: 4,
  smoke: { color: [0.33, 0.32, 0.3], every: 0.4, size: 0.28, sizeEnd: 1.1, life: 2.2, alpha: 0.65, rise: 0.3, drift: 0 },
  coast: 0,
};
/** P4's plain glow trail, and how fast a thing must fly to leave one (m/s) and to glint. */
const PLAIN_TRAIL = { color: [1.2, 1.0, 0.8] as RGB, size: 0.05, life: 0.18 } as const;
const TRAIL_SPEED = 20;
/** Smoke puffs a trail lays in one frame at most. */
const PUFFS_PER_FRAME = 24;
/** A rocket's first metres out of the tube smoke thicker (its booster's burn). */
const BOOSTER = { reach: 4, alpha: 1.5 } as const;
const GLINT = { size: 0.1, color: [2.4, 2.0, 1.5] as const, alpha: 0.85 } as const;
/** The trails' own cosmetic randomness (seeded: a still shows the same trail every run). */
const RNG = new Rng(0x5eed7a11);

const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
/** The per-frame glint a fast projectile shows (emit copies it). */
const glint: FrameParticle = { x: 0, y: 0, z: 0, size: GLINT.size, color: [...GLINT.color], alpha: GLINT.alpha, kind: GLOW_KIND.Glow };

/**
 * It has a grenade look (its trail is effects-grenades'), or is an energy bolt (the portal gun's: its own effects), and
 * no projectile look of its own — or it falls out of the sky as a picture of its own (a meteor: its look's `fall`,
 * client/systems/arcana/fall-fx.ts); else these effects are its.
 */
const thrown = (p: Known<ProjectileEntity>): boolean => {
  const flies = projectileLookOf(p.def);
  if (flies) return flies.fall !== undefined;
  const look = lookOf(p.item);
  return look?.grenade !== undefined || look?.fire === "energy";
};

/** Where each smoking projectile's trail was last laid and how far it has laid it (by id; dropped when it goes). */
interface Trail {
  x: number;
  y: number;
  z: number;
  laid: number;
  /** Where its flame was last frame (its exhaust streaks from there). */
  fx: number;
  fy: number;
  fz: number;
}

export function projectilesSystem(): ClientSystem {
  const trails = new Map<number, Trail>();
  const offs: (() => void)[] = [];
  return {
    name: "projectiles",
    attach(ctx) {
      offs.push(
        ctx.sim.events.on("entityEnd", (e) => trails.delete(e.entityId)),
        // Through a portal (the portal gun): its trail ends at the face it went into and starts afresh at the other.
        ctx.sim.events.on("transit", (e) => {
          const p = ctx.sim.world.get(e.id);
          if (p?.kind === PROJECTILE.id && trails.has(e.id)) breakTrail(ctx, p as Known<ProjectileEntity>, e, trails);
        }),
      );
      registerDebug("projectiles", {
        define: (def: ProjectileDef) => {
          if (!def.id.startsWith(TEST_PREFIX)) throw new Error(`A projectile defined from outside the content starts with "${TEST_PREFIX}" (got "${def.id}")`);
          if (!PROJECTILES.has(def.id)) PROJECTILES.add(def);
          return def.id;
        },
        // A launch is the sim's to make: its debug operation (sim/debug-ops.ts), dispatched like any action.
        launch: (l: Launch) => debugOp(ctx, "projectiles.launch", l),
        flying: () => ctx.sim.world.all(PROJECTILE).map((p) => ({ id: p.id, def: p.def, x: p.x, y: p.y, z: p.z, speed: Math.hypot(p.vx, p.vy, p.vz), resting: p.resting, dud: p.dudAt >= 0 })),
        trails: () => trails.size,
      });
    },
    update(ctx, frame) {
      if (frame.dt <= 0) return;
      const camHeight = ctx.camera.view().height;
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        if (thrown(p) || p.resting || hidden(ctx, p, p.x, p.y, p.z)) continue;
        trail(ctx, p, trails, camHeight);
      }
    },
    draw(ctx, frame, out) {
      const camHeight = ctx.camera.view().height;
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        if (thrown(p) || p.resting) continue;
        frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, pose);
        if (hidden(ctx, p, pose.x, pose.y, pose.z)) continue;
        // On its body as drawn: under the lens when it flies high (client/altitude.ts).
        pose.z = shownHeight(pose.z, camHeight);
        drawOn(ctx, out, p, PROJECTILES.get(p.def), projectileLookOf(p.def));
      }
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      trails.clear();
    },
  };
}

/** A projectile of anyone but the local player's friends (sim/teams/teams.ts `friendly`) that the local eye cannot see at its height. */
function hidden(ctx: ClientContext, p: Known<ProjectileEntity>, x: number, y: number, z: number): boolean {
  const vis = ctx.visibility;
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (!vis.enabled || !me || friendly(ctx.sim.state, me, { id: p.owner, team: p.team })) return false;
  return !vis.canSee(x, y, z);
}

/** Its motor's look while it burns (none when it has a look without a motor, or is a dud). */
const motorOf = (p: Known<ProjectileEntity>, look: ProjectileLook | undefined): MotorLook | undefined => (p.dudAt >= 0 ? undefined : look ? look.motor : PLAIN_MOTOR);

/** How far behind the point drawn its tail is (m), and how far above the sim's point its axis runs. */
function bodyOf(def: ProjectileDef, look: ProjectileLook | undefined): { tail: number; lift: number } {
  if (look) return { tail: flyingTail(look), lift: 0 };
  const { half, radius } = shellSize(def);
  return { tail: half, lift: radius };
}

/** What shows on it at the interpolated pose (its body is the projectile renderer's): a glint when it is fast, a burning motor's light. */
function drawOn(ctx: ClientContext, out: DrawLists, p: Known<ProjectileEntity>, def: ProjectileDef, look: ProjectileLook | undefined): void {
  const { tail, lift } = bodyOf(def, look);
  // A glint on anything fast: a round in flight is a bright point the eye follows.
  if (Math.hypot(p.vx, p.vy, p.vz) >= TRAIL_SPEED) {
    glint.x = pose.x;
    glint.y = pose.y;
    glint.z = pose.z + lift;
    ctx.glow.emit(glint);
  }
  const motor = motorOf(p, look);
  if (!motor || thrustShare(def, p.age) <= 0) return;
  // The motor: a warm light at its tail.
  const t = tailOf(p, tail);
  out.lights.add({ x: t.x, y: t.y, z: t.z + lift, color: [motor.light[0], motor.light[1], motor.light[2]], radius: motor.lightRadius, priority: 1 });
}

const tailAt = { x: 0, y: 0, z: 0 };

/** The back end of it, `back` m behind the drawn pose along its flight. */
function tailOf(p: Known<ProjectileEntity>, back: number): { x: number; y: number; z: number } {
  const speed = Math.hypot(p.vx, p.vy, p.vz);
  const k = speed > 1e-6 ? back / speed : 0;
  tailAt.x = pose.x - p.vx * k;
  tailAt.y = pose.y - p.vy * k;
  tailAt.z = pose.z - p.vz * k;
  return tailAt;
}

/**
 * A burning motor's flame at the tail, its smoke along the path flown since the last frame, and a glow behind anything
 * fast — laid at the height its body is shown at under a camera `camHeight` up (client/altitude.ts).
 */
function trail(ctx: ClientContext, p: Known<ProjectileEntity>, trails: Map<number, Trail>, camHeight: number): void {
  const def = PROJECTILES.get(p.def);
  const look = projectileLookOf(p.def);
  const speed = Math.hypot(p.vx, p.vy, p.vz);
  const { tail, lift } = bodyOf(def, look);
  const motor = motorOf(p, look);
  const burning = motor !== undefined && thrustShare(def, p.age) > 0;
  const back = speed > 1e-6 ? tail / speed : 0;
  const tx = p.x - p.vx * back;
  const ty = p.y - p.vy * back;
  const tz = shownHeight(p.z - p.vz * back, camHeight) + lift;
  if (burning) flame(ctx, p, motor, tx, ty, tz, trails);
  else {
    const glow = look ? look.trail : PLAIN_TRAIL;
    if (glow && speed >= TRAIL_SPEED && budgeted(ctx.glow, 1, TIER.Cosmetic) > 0) {
      ctx.glow.spawn({ x: tx, y: ty, z: tz, life: glow.life, size: glow.size, sizeEnd: glow.size * 0.4, color: [glow.color[0], glow.color[1], glow.color[2]], kind: GLOW_KIND.Glow, fadeIn: 1e-4 });
    }
  }
  // Its motor's smoke (thinner once spent), or the wake of a round without one.
  const wake = motor ? motor.smoke : look?.wake;
  const share = motor ? (burning ? 1 : motor.coast) : wake ? 1 : 0;
  if (!wake || share <= 0 || p.dudAt >= 0) {
    trails.delete(p.id);
    return;
  }
  smoke(ctx, p, wake, share, burning || !motor, tx, ty, tz, trails);
}

/**
 * Its trail through a portal (the portal gun: `transit`, in the tick it went through): the smoke laid on to the face
 * it went into, then the trail — smoke and exhaust — taken up again at the face it came out of, so nothing is strung
 * across the ground between the two ends.
 */
function breakTrail(ctx: ClientContext, p: Known<ProjectileEntity>, e: SimEventMap["transit"], trails: Map<number, Trail>): void {
  const def = PROJECTILES.get(p.def);
  const look = projectileLookOf(p.def);
  const { lift } = bodyOf(def, look);
  const motor = motorOf(p, look);
  const burning = motor !== undefined && thrustShare(def, p.age) > 0;
  const wake = motor ? motor.smoke : look?.wake;
  const share = motor ? (burning ? 1 : motor.coast) : wake ? 1 : 0;
  if (wake && share > 0 && !hidden(ctx, p, e.x, e.y, e.z)) smoke(ctx, p, wake, share, burning || !motor, e.x, e.y, e.z + lift, trails);
  const t = trails.get(p.id);
  if (!t) return;
  t.x = t.fx = e.x2;
  t.y = t.fy = e.y2;
  t.z = t.fz = e.z2 + lift;
}

/** Exhaust glows laid along the way its tail went this frame: one every this many metres, at most this many. */
const EXHAUST = { every: 0.3, most: 10 } as const;

/**
 * The flame at its tail this frame: a glow for the bloom (strong at night), a small ball of fire that keeps its colour
 * by day, and its exhaust streaked back along the way it came since the last frame, cooling as it goes.
 */
function flame(ctx: ClientContext, p: Known<ProjectileEntity>, motor: MotorLook, x: number, y: number, z: number, trails: Map<number, Trail>): void {
  const speed = Math.hypot(p.vx, p.vy, p.vz);
  const ux = speed > 1e-6 ? p.vx / speed : 0;
  const uy = speed > 1e-6 ? p.vy / speed : 0;
  const uz = speed > 1e-6 ? p.vz / speed : 0;
  const t = trails.get(p.id);
  if (t) {
    const gap = Math.hypot(x - t.fx, y - t.fy, z - t.fz);
    const n = budgeted(ctx.glow, Math.min(EXHAUST.most, Math.floor(gap / EXHAUST.every)), TIER.Normal);
    for (let i = 1; i <= n; i++) {
      const f = i / (n + 1);
      const k = 0.35 + 0.4 * f;
      ctx.glow.spawn({ x: t.fx + (x - t.fx) * f, y: t.fy + (y - t.fy) * f, z: t.fz + (z - t.fz) * f, life: motor.flameLife * (0.5 + 0.7 * f), size: 0.13 * (0.6 + 0.4 * f), sizeEnd: 0.03, color: [motor.flame[0] * k, motor.flame[1] * k * 0.8, motor.flame[2] * k * 0.6], kind: GLOW_KIND.Flame, fadeIn: 1e-4 });
    }
    t.fx = x;
    t.fy = y;
    t.fz = z;
  }
  if (budgeted(ctx.glow, 2, TIER.Normal) > 0) {
    ctx.glow.spawn({ x, y, z, vx: -ux * 6, vy: -uy * 6, vz: -uz * 6, life: motor.flameLife, size: 0.2, sizeEnd: 0.06, color: [motor.flame[0], motor.flame[1], motor.flame[2]], kind: GLOW_KIND.Flame, fadeIn: 1e-4 });
    ctx.glow.spawn({ x: x - ux * 0.25, y: y - uy * 0.25, z: z - uz * 0.25, vx: -ux * 4, vy: -uy * 4, vz: -uz * 4, life: motor.flameLife * 1.6, size: 0.14, sizeEnd: 0.04, color: [motor.flame[0] * 0.5, motor.flame[1] * 0.4, motor.flame[2] * 0.3], kind: GLOW_KIND.Flame, fadeIn: 1e-4 });
  }
  if (budgeted(ctx.lit, 1, TIER.Normal) > 0) {
    ctx.lit.spawn({ x, y, z, vx: -ux * 5, vy: -uy * 5, vz: -uz * 5, life: 0.05, size: 0.1, sizeEnd: 0.05, color: [3, 1.5, 0.5], alpha: 1, kind: LIT_KIND.Fire, fadeIn: 1e-4, fadeOut: 0.05 });
  }
}

/**
 * Its smoke, laid along the path from the last puff to its tail now, every `every` m (× 1 / `share` once its motor
 * is spent): born thin and swelling, lingering, drifting on the wind, a little turbulence spreading the trail; thicker
 * in its first metres out of the tube.
 */
function smoke(ctx: ClientContext, p: Known<ProjectileEntity>, m: TrailSmoke, share: number, burning: boolean, x: number, y: number, z: number, trails: Map<number, Trail>): void {
  let t = trails.get(p.id);
  if (!t) {
    t = { x, y, z, laid: 0, fx: x, fy: y, fz: z };
    trails.set(p.id, t);
    return;
  }
  const gap = Math.hypot(x - t.x, y - t.y, z - t.z);
  const every = m.every / Math.max(share, 1e-3);
  const want = Math.min(PUFFS_PER_FRAME, Math.floor(gap / every));
  if (want <= 0) return;
  const n = budgeted(ctx.lit, want, burning ? TIER.Normal : TIER.Cosmetic);
  const D = drift(ctx);
  const rng = (): number => RNG.next();
  for (let i = 1; i <= n; i++) {
    // Every `every` m along the way (the budget may thin them).
    const f = (i * want * every) / (n * gap);
    const laid = t.laid + gap * f;
    const thick = laid < BOOSTER.reach ? BOOSTER.alpha : 1;
    const life = m.life * (0.75 + 0.5 * rng());
    const size = m.size * (0.8 + 0.4 * rng());
    ctx.lit.spawn({
      x: t.x + (x - t.x) * f + (rng() - 0.5) * 0.06,
      y: t.y + (y - t.y) * f + (rng() - 0.5) * 0.06,
      z: t.z + (z - t.z) * f + (rng() - 0.5) * 0.04,
      vx: D.x * m.drift + (rng() - 0.5) * 0.5,
      vy: D.y * m.drift + (rng() - 0.5) * 0.5,
      vz: m.rise + (rng() - 0.5) * 0.12,
      life,
      size,
      sizeEnd: m.sizeEnd * (0.8 + 0.4 * rng()) * (burning ? 1 : 0.7),
      color: [m.color[0], m.color[1], m.color[2]],
      alpha: Math.min(1, m.alpha * thick * (0.8 + 0.3 * rng()) * (burning ? 1 : 0.75)),
      drag: 1.2,
      kind: LIT_KIND.Smoke,
      walls: true,
      restitution: 0,
      fadeIn: 0.05,
      fadeOut: life * 0.6,
    });
  }
  // Moved on to where the last puff went (the rest of the gap is laid next frame).
  const f = (want * every) / gap;
  t.x += (x - t.x) * f;
  t.y += (y - t.y) * f;
  t.z += (z - t.z) * f;
  t.laid += gap * f;
}
