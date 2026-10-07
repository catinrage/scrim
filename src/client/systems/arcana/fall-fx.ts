/**
 * What comes down out of the sky burning, as it is seen (a meteor: a projectile whose look has a `fall`, a `FallLook`;
 * its body is the projectile renderer's, its blast the blast effects', its fires their areas'):
 *
 * - **In the air**: its body wrapped in a boiling ball of fire, white-hot at its nose; licks of flame laid along the
 *   way it came, cooling from yellow to a sooty red before they are gone; sparks shed off it and falling; black
 *   smoke after it once it is low; the light it carries, sweeping the ground under it, stronger the nearer it
 *   comes. Fire that keeps its colour by day (the lit batch's), with only a little glow for the bloom, fuller by
 *   night. It is shown under the lens as the renderer shows its body (client/altitude.ts `fallHeight`: in the
 *   picture all the way down).
 * - **Where it will land** (from its `incoming`): a shadow gathering on the ground, small and faint at first, wide
 *   and dark by the end; in its last three quarters of a second the ground at the shadow's middle going red-hot —
 *   a spot far smaller than the shadow, which stays dark round it —; its light there. Seen by whoever sees that
 *   ground — friend or foe: it is the warning.
 * - **Where it lands** (its `explode`; never on a roof): its crater — the decal map's `Crater` in the ground's own
 *   earth, its heart molten and cooling to nothing over its look's seconds, a light over it meanwhile —, a pillar of
 *   fire standing on it for a moment, rocks thrown high out of it trailing sparks, embers raining back.
 *
 * An enemy's meteor the local eye cannot see at its height is not drawn in the air (the rule the other effects
 * keep); its light spills. Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import { DECAL_KIND } from "../../../render/decal-layout";
import type { DecalStamp } from "../../../render/frame";
import type { SimEventMap } from "../../../sim/events";
import { PROJECTILE } from "../../../sim/projectiles/projectile";
import { onRoof } from "../../../sim/roofs";
import { fallHeight } from "../../altitude";
import type { DrawLists, LightInput } from "../../frame-builder";
import type { Pose } from "../../interpolate";
import { projectileLookOf, type CraterLook, type FallLook } from "../../looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { drift } from "../effects-blasts";
import { budgeted, PRIORITY, TIER, TimedLights } from "../effects-core";
import { CHIPS, DUST } from "../effects-palette";

const TAU = Math.PI * 2;
/** The shadow's colour (lit albedo: near black, a little warm). */
const SHADOW: RGB = [0.03, 0.025, 0.02];
/** The share of its fall (0..1) from which the ground under it starts to glow: until then the shadow is the whole warning. */
const GLOW_FROM = 0.7;
/** The shadow: a wide soft one and a tighter, darker heart in it — each this share of its look's width and darkness. */
const SHADE = { wide: [1.25, 0.6], heart: [0.7, 1] } as const;
/** The red-hot ground: this share of its look's width as it starts, and as the meteor lands. */
const HOT = [0.2, 0.7] as const;
/** How far the red-hot ground's light reaches, × how wide it is (`FallLook.spread`). */
export const GROUND_LIGHT = 2;
/** Its smoke is laid only once it is this low (m, true height): higher, a puff would stand against the lens. */
const SMOKE_BELOW = 12;
/** Tongues of flame and smoke puffs laid in one frame at most. */
const PER_FRAME = 14;
/** How long the pillar of fire stands (s), and how long after the strike the embers start raining back (s). */
const PILLAR_TIME = 0.55;
const RAIN_AFTER = 0.5;
/** How long after the strike its crater is stamped (s): after the blast's scorch. */
const STAMP_AFTER = 0.1;

/** `c` × `k`. */
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** One on its way down: where it will land and when, whose it is, and where its tail was last laid (as shown). */
interface Falling {
  look: FallLook;
  x: number;
  y: number;
  z: number;
  /** Sim time it was announced at, and the seconds it had left then. */
  since: number;
  eta: number;
  owner: number;
  team: number;
  /** Where its tail ended last frame (shown space); `laid`: has it one yet. */
  tx: number;
  ty: number;
  tz: number;
  laid: boolean;
  /** Flame tongues, smoke puffs and sparks owed (fractions of one). */
  flames: number;
  puffs: number;
  sparks: number;
  light: LightInput & { color: [number, number, number] };
  ground: LightInput & { color: [number, number, number] };
}

/** A crater cooling: where, how it looks, how old (s). */
interface Cooling {
  look: CraterLook;
  x: number;
  y: number;
  z: number;
  age: number;
  seed: number;
}

export function fallSystem(): ClientSystem {
  const rng = new Rng(0x57a2_f00d);
  const lights = new TimedLights();
  const falling = new Map<number, Falling>();
  const cooling: Cooling[] = [];
  const stamps: DecalStamp[] = [];
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const offs: (() => void)[] = [];
  /** What is owed later: at this time (s, the system's clock), do this. */
  const later: { at: number; run: () => void }[] = [];
  let dark = 0;
  let time = 0;
  let clock = 0;

  /** How bright a glow shows now: fuller by night, held well back against the sun (fire carries its own colour by day). */
  const glowScale = (): number => 0.25 + 0.75 * dark;

  function record(ctx: ClientContext, id: number, look: FallLook, owner: number, x: number, y: number, z: number, eta: number): Falling {
    const team = ctx.sim.soldier(owner)?.team ?? -1;
    const f: Falling = {
      look,
      x,
      y,
      z,
      since: ctx.sim.state.time,
      eta,
      owner,
      team,
      tx: 0,
      ty: 0,
      tz: 0,
      laid: false,
      flames: 0,
      puffs: 0,
      sparks: 0,
      light: { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: look.reach, shadows: true, priority: PRIORITY.flash },
      ground: { x, y, z: z + 1.2, color: [0, 0, 0], radius: look.spread * GROUND_LIGHT, shadows: false, priority: PRIORITY.muzzle },
    };
    falling.set(id, f);
    return f;
  }

  /** How far through its fall `f` is at sim time `t` (0 called .. 1 landing). */
  const progress = (f: Falling, t: number): number => Math.min(1, Math.max(0, (t - f.since) / Math.max(f.eta, 1e-3)));

  /** The way it came since the last frame, as shown: flame along it, sparks off it, smoke once it is low. */
  function tail(ctx: ClientContext, f: Falling, x: number, y: number, z: number, trueZ: number, vx: number, vy: number, vz: number, dt: number): void {
    const L = f.look;
    if (!f.laid) {
      f.tx = x;
      f.ty = y;
      f.tz = z;
      f.laid = true;
      return;
    }
    const gap = Math.hypot(x - f.tx, y - f.ty, z - f.tz);
    const k = glowScale();
    // Tongues of flame along the way: born at its head's size, shrinking, each a little off the line.
    f.flames += gap / L.every;
    let n = Math.min(PER_FRAME, Math.floor(f.flames));
    f.flames -= Math.floor(f.flames);
    n = budgeted(ctx.lit, n, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const u = (i + rng.next()) / n;
      const px = f.tx + (x - f.tx) * u + rng.range(-0.12, 0.12);
      const py = f.ty + (y - f.ty) * u + rng.range(-0.12, 0.12);
      const pz = f.tz + (z - f.tz) * u + rng.range(-0.08, 0.08);
      const life = L.flameLife * rng.range(0.7, 1.3);
      // Left behind with a little of its speed, so the tail streams back off it; its heat (its alpha) cools it from
      // yellow through orange to a sooty red as it fades.
      ctx.lit.spawn({ x: px, y: py, z: pz, vx: vx * 0.18, vy: vy * 0.18, vz: vz * 0.04, life, size: L.size * rng.range(0.3, 0.42), sizeEnd: L.size * 0.1, color: [L.flame[0] * rng.range(0.8, 1.1), 0, 0], alpha: 0.9, drag: 3, kind: LIT_KIND.Fire, fadeIn: 1e-3, fadeOut: life * 0.8 });
      if (dark > 0.3 && budgeted(ctx.glow, 1, TIER.Cosmetic) > 0) ctx.glow.spawn({ x: px, y: py, z: pz, vx: vx * 0.18, vy: vy * 0.18, life: life * 0.8, size: L.size * 0.5, sizeEnd: L.size * 0.14, color: scaled(L.glow, 0.22 * dark), kind: GLOW_KIND.Flame, fadeIn: 1e-3 });
    }
    // Sparks shed off it, falling behind.
    f.sparks += L.sparks * dt;
    for (let m = budgeted(ctx.glow, Math.floor(f.sparks), TIER.Cosmetic); f.sparks >= 1; f.sparks--) {
      if (m-- <= 0) continue;
      const a = rng.range(0, TAU);
      const v = rng.range(0.6, 3.2);
      const life = rng.range(0.4, 1.1);
      ctx.glow.spawn({ x: x + Math.cos(a) * 0.2, y: y + Math.sin(a) * 0.2, z, vx: vx * 0.3 + Math.cos(a) * v, vy: vy * 0.3 + Math.sin(a) * v, vz: rng.range(-1.5, 1.5), gravity: 4, drag: 1.1, life, size: rng.range(0.02, 0.045), color: scaled(L.flame, (1.6 + 1.4 * k) * rng.range(0.8, 1.5)), kind: GLOW_KIND.Spark, stretch: 0.05, fadeIn: 1e-3, fadeOut: life * 0.6 });
    }
    // Smoke, once it is low: what its fire goes to, drifting on the wind.
    if (trueZ < SMOKE_BELOW) {
      const S = L.smoke;
      f.puffs += gap / S.every;
      let p = Math.min(PER_FRAME, Math.floor(f.puffs));
      f.puffs -= Math.floor(f.puffs);
      p = budgeted(ctx.lit, p, TIER.Cosmetic);
      const D = drift(ctx);
      for (let i = 0; i < p; i++) {
        const u = (i + rng.next()) / p;
        const life = S.life * rng.range(0.75, 1.25);
        ctx.lit.spawn({ x: f.tx + (x - f.tx) * u, y: f.ty + (y - f.ty) * u, z: f.tz + (z - f.tz) * u, vx: D.x * S.drift + rng.range(-0.3, 0.3), vy: D.y * S.drift + rng.range(-0.3, 0.3), vz: S.rise * rng.range(0.6, 1.3), life, size: S.size * rng.range(0.8, 1.2), sizeEnd: S.sizeEnd * rng.range(0.8, 1.2), color: [S.color[0], S.color[1], S.color[2]], alpha: S.alpha * rng.range(0.8, 1.1), drag: 1.2, kind: LIT_KIND.Smoke, fadeIn: 0.08, fadeOut: life * 0.6 });
      }
    }
    f.tx = x;
    f.ty = y;
    f.tz = z;
  }

  /** The strike: its crater stamped and left to cool, a pillar of fire, rocks thrown out, embers raining back. */
  function strike(ctx: ClientContext, e: SimEventMap["explode"], L: CraterLook): void {
    const map = ctx.sim.map;
    if (onRoof(map, e.x, e.y, e.z)) return;
    const ground = map.groundAt(e.x, e.y);
    const surf = map.floorSurface(Math.floor(e.x), Math.floor(e.y));
    // (A moment after the blast's own scorch, so it is laid over it whatever order the two are drawn in.)
    const stamp: DecalStamp = { x: e.x, y: e.y, z: ground, radius: L.radius * L.rays, rot: rng.range(0, TAU), kind: DECAL_KIND.Crater, color: DUST[surf], alpha: 1, seed: rng.next(), p: [L.radius] };
    later.push({ at: clock + STAMP_AFTER, run: () => stamps.push(stamp) });
    cooling.push({ look: L, x: e.x, y: e.y, z: ground, age: 0, seed: rng.next() });
    lights.add({ x: e.x, y: e.y, z: ground + 0.9, color: L.light, radius: L.reach, shadows: true, priority: PRIORITY.explosion - 1, life: L.cool, hold: 0.25 });
    if (ctx.visibility.enabled && !ctx.visibility.canSee(e.x, e.y, 1)) return;
    const k = glowScale();
    // The pillar: fire driven straight up out of the bowl, a white-hot root, cooling as it climbs.
    const licks = budgeted(ctx.lit, Math.round(L.pillar * 5), TIER.Vital);
    for (let i = 0; i < licks; i++) {
      const a = rng.range(0, TAU);
      const r = rng.range(0, L.radius * 0.35);
      const life = PILLAR_TIME * rng.range(0.6, 1.3);
      const up = (L.pillar / PILLAR_TIME) * rng.range(0.45, 1.1);
      ctx.lit.spawn({ x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r, z: ground + rng.range(0.1, 0.8), vx: Math.cos(a) * 0.6, vy: Math.sin(a) * 0.6, vz: up, life, size: rng.range(0.5, 0.85), sizeEnd: rng.range(0.9, 1.5), color: [rng.range(2.2, 3.4), 1.2, 0.35], alpha: 1, drag: 1.6, kind: LIT_KIND.Fire, fadeIn: 1e-3, fadeOut: life * 0.75 });
    }
    ctx.glow.spawn({ x: e.x, y: e.y, z: ground + 0.06, life: 0.5, size: L.radius, sizeEnd: L.radius * 3.4, color: scaled(L.molten, 0.4 * k), kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.42 });
    // Rocks out of the bowl: high and far, tumbling, each trailing a spark.
    const rocks = budgeted(ctx.lit, L.rocks, TIER.Normal);
    for (let i = 0; i < rocks; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(3, 11);
      const vz = rng.range(7, 16);
      const hot = rng.chance(0.4);
      ctx.lit.spawn({ x: e.x, y: e.y, z: ground + 0.2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz, life: rng.range(3.5, 6), size: rng.range(0.06, 0.15), color: scaled(CHIPS[surf], rng.range(0.25, 0.6)), gravity: 9.8, drag: 0.15, kind: rng.chance(0.5) ? LIT_KIND.Brick : LIT_KIND.Chunk, walls: true, restitution: 0.25, friction: 0.5, slide: 7, angle: a, spin: rng.range(-12, 12), fadeIn: 1e-4, fadeOut: 1 });
      if (hot && budgeted(ctx.glow, 1, TIER.Cosmetic) > 0) ctx.glow.spawn({ x: e.x, y: e.y, z: ground + 0.2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz, life: rng.range(1.2, 2.2), size: rng.range(0.035, 0.06), color: scaled(L.molten, k * rng.range(0.8, 1.4)), kind: GLOW_KIND.Spark, stretch: 0.05, gravity: 9.8, drag: 0.15, walls: true, restitution: 0.25 });
    }
    // Embers raining back a moment later, drifting down over everything round it.
    const x = e.x;
    const y = e.y;
    later.push({
      at: clock + RAIN_AFTER,
      run: () => {
        const n = budgeted(ctx.glow, L.embers, TIER.Cosmetic);
        const D = drift(ctx);
        for (let i = 0; i < n; i++) {
          const a = rng.range(0, TAU);
          const r = L.radius * L.rays * Math.sqrt(rng.next()) * 1.2;
          const life = rng.range(1.6, 3.4);
          ctx.glow.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: ground + rng.range(2.5, 6.5), vx: rng.range(-0.4, 0.4), vy: rng.range(-0.4, 0.4), vz: rng.range(-1.6, -0.5), airX: D.x * 4, airY: D.y * 4, drag: 0.6, swirl: 1.6, life, size: rng.range(0.016, 0.034), color: scaled(L.molten, glowScale() * rng.range(0.5, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.02, walls: true, restitution: 0.1, fadeIn: life * 0.15, fadeOut: life * 0.5 });
        }
      },
    });
  }

  function clear(): void {
    lights.clear();
    falling.clear();
    cooling.length = 0;
    stamps.length = 0;
    later.length = 0;
  }

  return {
    name: "falls",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("incoming", (e) => {
          const L = projectileLookOf(e.def)?.fall;
          if (L) record(ctx, e.projectileId, L, e.ownerId, e.x, e.y, e.z, e.eta);
        }),
        ev.on("explode", (e) => {
          const L = projectileLookOf(e.def)?.fall;
          if (L) strike(ctx, e, L.crater);
        }),
        ev.on("entityEnd", (e) => falling.delete(e.entityId)),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      time = frame.time;
      clock += frame.dt;
      lights.update(frame.dt);
      for (let i = later.length - 1; i >= 0; i--) {
        if (later[i]!.at > clock) continue;
        const [job] = later.splice(i, 1);
        job!.run();
      }
      for (let i = cooling.length - 1; i >= 0; i--) {
        const c = cooling[i]!;
        c.age += frame.dt;
        if (c.age >= c.look.cool) cooling.splice(i, 1);
      }
      if (frame.dt <= 0) return;
      const camHeight = ctx.camera.view().height;
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        const f = falling.get(p.id);
        if (!f || p.dudAt >= 0) continue;
        if (!seenByEye(ctx, p.owner, p.team, p.x, p.y, p.z)) {
          f.laid = false;
          continue;
        }
        tail(ctx, f, p.x, p.y, fallHeight(p.z, camHeight), p.z, p.vx, p.vy, p.vz, frame.dt);
      }
    },
    draw(ctx: ClientContext, frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      for (const d of stamps) out.decals.push(d);
      stamps.length = 0;
      const k = glowScale();
      const camHeight = ctx.camera.view().height;
      const map = ctx.sim.map;
      for (const [id, f] of falling) {
        const L = f.look;
        const u = progress(f, time);
        // Where it will land: the shadow gathering, then the ground glowing under it. For whoever sees that ground.
        if (!ctx.visibility.enabled || ctx.visibility.canSee(f.x, f.y, f.z + 0.1)) {
          const grow = 0.18 + 0.82 * u * u;
          const darker = L.dark * (0.25 + 0.75 * u);
          ctx.lit.emit({ x: f.x, y: f.y, z: f.z + 0.02, size: (L.shadow / 2) * grow * SHADE.wide[0], color: SHADOW, alpha: darker * SHADE.wide[1], kind: LIT_KIND.Shade });
          ctx.lit.emit({ x: f.x, y: f.y, z: f.z + 0.025, size: (L.shadow / 2) * grow * SHADE.heart[0], color: SHADOW, alpha: darker * SHADE.heart[1], kind: LIT_KIND.Shade });
          const heat = Math.max(0, (u - GLOW_FROM) / (1 - GLOW_FROM));
          if (heat > 0) {
            const flick = 0.85 + 0.15 * Math.sin(time * 31 + id);
            // Red-hot at its middle (it keeps its colour by day), whiter as the heat comes down on it; a little glow for the bloom.
            ctx.lit.emit({ x: f.x, y: f.y, z: f.z + 0.03, size: (L.spread / 2) * (HOT[0] + (HOT[1] - HOT[0]) * heat), color: scaled(L.ground, (0.4 + 0.6 * heat) * flick), alpha: 0.05 + 0.4 * heat * heat, kind: LIT_KIND.Core, seed: (id % 83) / 83 });
            ctx.glow.emit({ x: f.x, y: f.y, z: f.z + 0.04, size: L.spread * (0.3 + 0.5 * heat), color: scaled(L.ground, heat * heat * flick * 0.4 * k), alpha: 1, kind: GLOW_KIND.Glow });
            f.ground.color[0] = L.ground[0] * heat * heat * flick;
            f.ground.color[1] = L.ground[1] * heat * heat * flick;
            f.ground.color[2] = L.ground[2] * heat * heat * flick;
            out.lights.add(f.ground);
          }
        }
        // In the air: its heart, its glow, its light — on its body as the renderer shows it.
        const p = ctx.sim.world.get(id);
        if (!p || p.kind !== PROJECTILE.id) continue;
        frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, pose);
        const trueZ = pose.z;
        const z = fallHeight(trueZ, camHeight);
        // Its light sweeps the ground whoever it belongs to: fuller the nearer it is.
        const near = 0.35 + 0.65 * u;
        const flick = 0.88 + 0.12 * Math.sin(time * 27 + id * 1.3);
        f.light.x = pose.x;
        f.light.y = pose.y;
        f.light.z = Math.max(z, map.groundAt(pose.x, pose.y) + 1.2);
        f.light.radius = L.reach * near;
        f.light.color[0] = L.light[0] * near * flick;
        f.light.color[1] = L.light[1] * near * flick;
        f.light.color[2] = L.light[2] * near * flick;
        out.lights.add(f.light);
        if (!seenByEye(ctx, f.owner, f.team, pose.x, pose.y, trueZ)) continue;
        const pulse = 1 + 0.08 * Math.sin(time * 19 + id);
        // The way it flies over the floor (its fire's tongues stream back along it), and its nose a little ahead.
        const level = Math.hypot(p.vx, p.vy);
        const dirX = level > 1e-6 ? p.vx / level : 1;
        const dirY = level > 1e-6 ? p.vy / level : 0;
        const seed = (id % 97) / 97;
        // A boiling ball of fire round its body: two of them turning over each other; white-hot at its nose.
        ctx.lit.emit({ x: pose.x, y: pose.y, z: z + 0.02, size: (L.size / 2) * 1.25 * pulse, color: [L.flame[0] * 1.1, 0, 0], alpha: 0.82, kind: LIT_KIND.Fire, dirX, dirY, seed });
        ctx.lit.emit({ x: pose.x + dirX * 0.12, y: pose.y + dirY * 0.12, z: z + 0.04, size: (L.size / 2) * 0.85 * (2 - pulse), color: [L.flame[0] * 1.3, 0, 0], alpha: 0.95, kind: LIT_KIND.Fire, dirX, dirY, seed: (seed + 0.37) % 1 });
        ctx.lit.emit({ x: pose.x + dirX * 0.22, y: pose.y + dirY * 0.22, z: z + 0.06, size: L.size * 0.17 * pulse, color: L.heart, alpha: 0.9, kind: LIT_KIND.Core, seed });
        ctx.glow.emit({ x: pose.x, y: pose.y, z, size: L.size * 1.3 * pulse, color: scaled(L.glow, k), alpha: 1, kind: GLOW_KIND.Glow });
      }
      // The craters cooling: the heart molten at first, a dull red by the end, embers lifting off it.
      for (const c of cooling) {
        if (ctx.visibility.enabled && !ctx.visibility.canSee(c.x, c.y, c.z + 0.1)) continue;
        const L = c.look;
        const heat = Math.pow(1 - c.age / L.cool, 1.6);
        const flick = 0.9 + 0.1 * Math.sin(time * 9 + c.seed * 40);
        ctx.glow.emit({ x: c.x, y: c.y, z: c.z + 0.05, size: L.radius * 0.95, color: scaled(L.molten, heat * flick * 0.4 * k), alpha: 1, kind: GLOW_KIND.Glow });
        // The molten heart itself: a few pools of it, each cooling at its own pace.
        for (let i = 0; i < 5; i++) {
          const a = c.seed * 17 + i * 2.4;
          const r = i === 0 ? 0 : L.radius * (0.25 + 0.12 * ((i * 7) % 3));
          const own = Math.max(0, heat - i * 0.09);
          if (own <= 0.02) continue;
          ctx.lit.emit({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r, z: c.z + 0.03, size: L.radius * (i === 0 ? 0.34 : 0.17) * (0.6 + 0.4 * own), color: scaled(L.molten, 0.25 + 0.75 * own), alpha: 0.25 + 0.6 * own, kind: LIT_KIND.Core, seed: (c.seed + i * 0.13) % 1 });
        }
      }
    },
    // A new round takes the same (client/round-clean.ts).
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      clear();
    },
  };
}
