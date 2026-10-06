/**
 * The throwables' own looks (Phases 4–5: fire and gas; their looks' `GrenadeLook.wick`, `shatter` and `vent`,
 * client/looks/fire-gas/): what a Molotov and a gas grenade show besides their models (the projectile renderer's)
 * and their areas (the areas system's):
 *
 * - **The wick** (a Molotov's rag): lit as the pin is pulled — a flare as it catches — it burns at the rag's tip in
 *   the hand (the rig's muzzle anchor: the model's front) and trails behind the bottle in flight: licks of flame,
 *   a glow for the bloom, embers, and a small warm light that flickers (a third of it by day).
 * - **The shatter** (its `area` starting, where the bottle broke): shards of green glass flung out, glinting,
 *   bouncing off walls; drops of burning fuel splashed round; the whoomph — a ball of flame boiling up and out, a
 *   glow, a flash of warm light.
 * - **The vent** (a gas canister's cloud starting): the canister lies at the cloud's heart (the projectile
 *   renderer draws it) jetting yellow-green gas out of its top — puffs pouring out along the jet, rising and
 *   swelling into the cloud — strong at first, dying down over its `time`.
 *
 * Particles belong to what threw them for the fog of war (an enemy's the local eye cannot see are not drawn); the
 * shatter's flash of light never hides. Cosmetic: its own RNG, nothing here is the sim's.
 */
import { Rng } from "../../core/rng";
import { held } from "../../sim/items/inventory";
import { PROJECTILE, type ProjectileEntity } from "../../sim/projectiles/projectile";
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import { lookOf, type ShatterLook, type VentLook, type WickLook } from "../looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { seenByEye } from "../renderers/fog";
import { muzzleAnchor, type Anchor } from "../rig/anchors";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { budgeted, TIER, TimedLights } from "./effects-core";
import { fireFlicker } from "./area-fire";
import type { Known, KnownSoldier } from "../../sim/known";

const TAU = Math.PI * 2;
/** A wick's flame trails this far behind the bottle per m/s of its speed (m), at most WICK_TRAIL_MAX. */
const WICK_TRAIL = 0.012;
const WICK_TRAIL_MAX = 0.16;

/** A canister venting: where it lies, when it started, how, whose. */
interface Vent {
  x: number;
  y: number;
  z: number;
  born: number;
  look: VentLook;
  /** The jet's heading (rad): the way the canister's top points, as it came to rest. */
  dir: number;
  owner: number;
  team: number;
  due: number;
}

type Emitted = FrameParticle & { color: [number, number, number] };

export function throwablesSystem(): ClientSystem {
  const rng = new Rng(0x7a41_0b5e);
  const vents = new Map<number, Vent>();
  const lights = new TimedLights();
  const offs: (() => void)[] = [];
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const anchor: Anchor = { x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 0 };
  const flame: Emitted = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: LIT_KIND.Fire, seed: 0 };
  const lick: Emitted & { dirX: number; dirY: number; stretch: number } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: LIT_KIND.Stream, seed: 0, dirX: 1, dirY: 0, stretch: 0 };
  const glow: Emitted = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Flame, seed: 0 };
  /** Embers owed per burning wick (fractions carry), by soldier id or projectile id + 1e6. */
  const embers = new Map<number, number>();
  let time = 0;
  let dark = 0;

  /** The wick's flame at (x, y, z) this frame, trailing (tx, ty) behind: licks, a glow, a light. `k` 0..1 how fully it burns. */
  const drawWick = (ctx: ClientContext, out: DrawLists, w: WickLook, id: number, x: number, y: number, z: number, tx: number, ty: number, k: number): void => {
    const fl = fireFlicker(time * 1.6, id);
    const I = w.bright * (0.85 + 0.3 * fl);
    // Two licks streaming back off the rag (the way it moves, else a slow sway), a hot ball at its tip.
    const trail = Math.hypot(tx, ty);
    const sway = time * 1.7 + id;
    const dx = trail > 1e-3 ? tx / trail : Math.cos(sway);
    const dy = trail > 1e-3 ? ty / trail : Math.sin(sway);
    for (let i = 0; i < 2; i++) {
      const u = 0.35 + 0.45 * i;
      const wob = Math.sin(time * 17 + id * 1.3 + i * 2.4) * 0.3;
      lick.x = x + dx * w.size * u * 1.4;
      lick.y = y + dy * w.size * u * 1.4;
      lick.z = z + 0.03 + 0.03 * i;
      lick.size = w.size * k * (1.15 - 0.3 * i) * (0.85 + 0.3 * fl);
      lick.dirX = dx * Math.cos(wob) - dy * Math.sin(wob);
      lick.dirY = dx * Math.sin(wob) + dy * Math.cos(wob);
      lick.stretch = 0.7 + Math.min(1, trail * 8);
      lick.color[0] = I;
      lick.color[1] = 0.78 - 0.25 * i;
      lick.color[2] = 0.35 + 0.3 * i;
      lick.alpha = 0.95;
      lick.seed = ((id * 0.618 + i * 0.29) % 1 + 1) % 1;
      ctx.lit.emit(lick);
    }
    flame.x = x;
    flame.y = y;
    flame.z = z + 0.02;
    flame.size = w.size * k * 0.7 * (0.85 + 0.3 * fl);
    flame.color[0] = I * 1.1;
    flame.color[1] = I * 0.55;
    flame.color[2] = I * 0.22;
    flame.alpha = 0.95;
    flame.seed = ((id * 0.37 + Math.floor(time * 9) * 0.13) % 1 + 1) % 1;
    ctx.lit.emit(flame);
    const g = (0.35 + 0.65 * dark) * k;
    glow.x = x + tx * 0.3;
    glow.y = y + ty * 0.3;
    glow.z = z + 0.04;
    glow.size = w.size * 2.4;
    glow.color[0] = 1.3 * g;
    glow.color[1] = 0.55 * g;
    glow.color[2] = 0.15 * g;
    glow.seed = (id * 0.37) % 1;
    ctx.glow.emit(glow);
    const L = k * (0.33 + 0.67 * dark) * (0.75 + 0.25 * fl);
    out.lights.add({ x, y, z: z + 0.1, color: [w.light[0] * L, w.light[1] * L, w.light[2] * L], radius: w.reach, shadows: false, priority: 2 });
  };

  /** Embers off a burning wick at (x, y, z), `dt` s of them. */
  const wickEmbers = (ctx: ClientContext, key: number, x: number, y: number, z: number, vx: number, vy: number, dt: number): void => {
    const owed = (embers.get(key) ?? 0) + 7 * dt;
    const n = budgeted(ctx.glow, Math.floor(owed), TIER.Cosmetic);
    embers.set(key, owed - Math.floor(owed));
    for (let i = 0; i < n; i++) {
      ctx.glow.spawn({ x, y, z, vx: vx * 0.3 + rng.range(-0.4, 0.4), vy: vy * 0.3 + rng.range(-0.4, 0.4), vz: rng.range(0.6, 1.6), life: rng.range(0.35, 0.8), size: rng.range(0.01, 0.018), color: [3.4, 1.1, 0.25], kind: GLOW_KIND.Spark, stretch: 0.015, gravity: 1.2, drag: 1.5 });
    }
  };

  /** A bottle broke at (x, y), `z` its ground: glass, burning fuel splashed round, the whoomph and its flash. */
  const shatter = (ctx: ClientContext, s: ShatterLook, x: number, y: number, z: number, owner: number, team: number): void => {
    const shown = seenByEye(ctx, owner, team, x, y, z + 0.5);
    lights.add({ x, y, z: z + 0.6, color: s.light, radius: s.reach, shadows: true, priority: 4, life: 0.55, hold: 0.15 });
    if (!shown) return;
    const shards = budgeted(ctx.lit, s.shards, TIER.Normal);
    for (let i = 0; i < shards; i++) {
      const a = rng.range(0, TAU);
      const v = s.speed * rng.range(0.45, 1.15);
      const glint = i % 3 === 0;
      const tint = rng.range(0.7, 1.4);
      ctx.lit.spawn({
        x: x + Math.cos(a) * 0.05,
        y: y + Math.sin(a) * 0.05,
        z: z + 0.08,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vz: rng.range(0.8, 3),
        life: rng.range(2.5, 5),
        size: glint ? rng.range(0.012, 0.02) : rng.range(0.018, 0.034),
        color: [s.glass[0] * tint, s.glass[1] * tint, s.glass[2] * tint],
        kind: glint ? LIT_KIND.Droplet : LIT_KIND.Slab,
        stretch: glint ? 1 : rng.range(1, 2.2),
        angle: rng.range(0, TAU),
        spin: rng.range(-14, 14),
        gravity: 9.8,
        walls: true,
        restitution: 0.3,
        friction: 0.5,
        slide: 9,
        fadeIn: 0.001,
        fadeOut: 0.6,
      });
    }
    // The fuel splashed out, burning, landing round the pool.
    const drops = budgeted(ctx.lit, s.drops, TIER.Cosmetic);
    for (let i = 0; i < drops; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(1.2, 4.2);
      const life = rng.range(0.5, 1.2);
      const I = rng.range(1.4, 2.4);
      ctx.lit.spawn({ x, y, z: z + 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(1, 3.2), life, size: rng.range(0.04, 0.08), sizeEnd: rng.range(0.07, 0.12), color: [I, I * 0.46, I * 0.14], kind: LIT_KIND.Fire, gravity: 9.8, walls: true, restitution: 0.05, friction: 0.2, fadeIn: 0.01, fadeOut: life * 0.6 });
    }
    // The whoomph: a ball of flame boiling up and out, and a glow over it for the bloom.
    const balls = budgeted(ctx.lit, 9, TIER.Normal);
    for (let i = 0; i < balls; i++) {
      const a = rng.range(0, TAU);
      const r = rng.range(0, s.whoomph * 0.35);
      const life = rng.range(0.4, 0.75);
      const I = rng.range(2.2, 3.2);
      ctx.lit.spawn({
        x: x + Math.cos(a) * r,
        y: y + Math.sin(a) * r,
        z: z + rng.range(0.1, 0.4),
        vx: Math.cos(a) * rng.range(1, 2.6),
        vy: Math.sin(a) * rng.range(1, 2.6),
        vz: rng.range(0.8, 2),
        life,
        size: s.whoomph * rng.range(0.22, 0.34),
        sizeEnd: s.whoomph * rng.range(0.55, 0.75),
        color: [I, I * 0.5, I * 0.18],
        kind: LIT_KIND.Fire,
        drag: 3.5,
        walls: true,
        restitution: 0.1,
        fadeIn: 0.015,
        fadeOut: life,
      });
    }
    ctx.glow.spawn({ x, y, z: z + 0.5, life: 0.45, size: s.whoomph * 0.7, sizeEnd: s.whoomph * 1.1, color: [1.2, 0.5, 0.14], kind: GLOW_KIND.Flame, fadeIn: 0.02, fadeOut: 0.4 });
  };

  /** One frame of a canister's jet: puffs poured out of its top along its heading, fewer as it empties. */
  const vent = (ctx: ClientContext, v: Vent, dt: number): void => {
    const age = time - v.born;
    const L = v.look;
    if (age > L.time) return;
    const k = 1 - age / L.time;
    v.due += L.rate * (0.35 + 0.65 * k) * dt;
    const n = budgeted(ctx.lit, Math.floor(v.due), TIER.Normal);
    v.due -= Math.floor(v.due);
    if (!seenByEye(ctx, v.owner, v.team, v.x, v.y, v.z + 0.3)) return;
    const c = L.color;
    for (let i = 0; i < n; i++) {
      const a = v.dir + rng.range(-0.35, 0.35);
      const speed = L.reach * rng.range(2.4, 3.6) * (0.5 + 0.5 * k);
      const life = rng.range(1, 1.9);
      const shade = rng.range(0.8, 1.1);
      ctx.lit.spawn({
        x: v.x + Math.cos(v.dir) * 0.1,
        y: v.y + Math.sin(v.dir) * 0.1,
        z: v.z + 0.06,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        vz: rng.range(0.3, 1.1),
        life,
        size: rng.range(0.1, 0.18),
        sizeEnd: rng.range(0.7, 1.15),
        color: [c[0] * shade, c[1] * shade, c[2] * shade],
        alpha: rng.range(0.6, 0.85),
        kind: LIT_KIND.Smoke,
        drag: 2.2,
        gravity: -0.35,
        walls: true,
        restitution: 0.1,
        angle: rng.range(0, TAU),
        spin: rng.range(-1.2, 1.2),
        fadeIn: 0.05,
        fadeOut: life * 0.7,
      });
    }
  };

  /** The soldiers whose Molotov's rag is lit: a wicked thing in hand with its pin out. */
  const wickOf = (s: KnownSoldier): WickLook | undefined => {
    if (!s.alive || s.grenadeHold === 0) return undefined;
    const it = held(s);
    return it ? lookOf(it.def)?.grenade?.wick : undefined;
  };

  /** What a restart, or a new round, takes (client/round-clean.ts): the vents, the embers. */
  const clear = (): void => {
    vents.clear();
    embers.clear();
  };
  return {
    name: "throwables",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("area", (e) => {
          const g = lookOf(e.item)?.grenade;
          if (!g) return;
          const a = ctx.sim.world.get(e.areaId);
          const z = ctx.sim.map.groundAt(e.x, e.y);
          if (g.shatter) shatter(ctx, g.shatter, e.x, e.y, z, e.owner, a?.team ?? -1);
          if (g.vent) vents.set(e.areaId, { x: e.x, y: e.y, z, born: time, look: g.vent, dir: rng.range(0, TAU), owner: e.owner, team: a?.team ?? -1, due: 0 });
        }),
        ev.on("areaEnd", (e) => vents.delete(e.areaId)),
        // The rag catching as the pin is pulled: a spurt of flame at the hand.
        ev.on("pin", (e) => {
          const s = ctx.sim.soldier(e.soldierId);
          const w = lookOf(e.kind)?.grenade?.wick;
          if (!s || !w || !seenByEye(ctx, s.id, s.team, s.x, s.y, 1.2)) return;
          muzzleAnchor(s, e.kind, s.aim, undefined, anchor);
          lights.add({ x: anchor.x, y: anchor.y, z: anchor.z + 0.1, color: [w.light[0] * 1.6, w.light[1] * 1.6, w.light[2] * 1.6], radius: w.reach * 1.3, shadows: false, priority: 2, life: 0.25, hold: 0.2 });
          for (let i = 0; i < 4; i++) {
            ctx.lit.spawn({ x: anchor.x, y: anchor.y, z: anchor.z, vx: rng.range(-0.3, 0.3), vy: rng.range(-0.3, 0.3), vz: rng.range(0.5, 1.2), life: rng.range(0.2, 0.35), size: w.size * 0.8, sizeEnd: w.size * 1.6, color: [2.6, 1.2, 0.35], kind: LIT_KIND.Fire, fadeIn: 0.01, fadeOut: 0.25 });
          }
        }),
        ev.on("entityEnd", (e) => embers.delete(e.entityId + 1e6)),
        ev.on("leave", (e) => embers.delete(e.soldierId)),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      time = frame.time;
      dark = darkness(ctx.settings.timeOfDay);
      const dt = frame.dt;
      lights.update(dt);
      if (dt <= 0) return;
      for (const v of vents.values()) vent(ctx, v, dt);
      for (const s of ctx.sim.state.soldiers) {
        if (!wickOf(s) || !seenByEye(ctx, s.id, s.team, s.x, s.y, 1.2)) continue;
        const it = held(s)!;
        muzzleAnchor(s, it.def, s.aim, undefined, anchor);
        wickEmbers(ctx, s.id, anchor.x, anchor.y, anchor.z + 0.04, s.vx, s.vy, dt);
      }
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        if (!lookOf(p.item)?.grenade?.wick) continue;
        frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, pose);
        if (!seenByEye(ctx, p.owner, p.team, pose.x, pose.y, pose.z)) continue;
        wickEmbers(ctx, p.id + 1e6, pose.x, pose.y, pose.z + 0.08, p.vx, p.vy, dt);
      }
    },
    draw(ctx: ClientContext, frame: FrameInfo, out: DrawLists) {
      time = frame.time;
      lights.draw(out.lights);
      for (const s of ctx.sim.state.soldiers) {
        const w = wickOf(s);
        if (!w || !seenByEye(ctx, s.id, s.team, s.x, s.y, 1.2)) continue;
        muzzleAnchor(s, held(s)!.def, s.aim, undefined, anchor);
        // The flame licks back from the rag's tip as the arm moves (the soldier's run).
        drawWick(ctx, out, w, s.id, anchor.x, anchor.y, anchor.z, -s.vx * 0.02, -s.vy * 0.02, 1);
      }
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        const w = lookOf(p.item)?.grenade?.wick;
        if (!w) continue;
        frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, pose);
        if (!seenByEye(ctx, p.owner, p.team, pose.x, pose.y, pose.z)) continue;
        drawFlying(ctx, out, w, p, pose, drawWick);
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      vents.clear();
      embers.clear();
    },
  };
}

/** A bottle in flight: its wick's flame streaming behind it, at its middle (it tumbles: the rag goes round it). */
function drawFlying(
  ctx: ClientContext,
  out: DrawLists,
  w: WickLook,
  p: Known<ProjectileEntity>,
  pose: Pose,
  draw: (ctx: ClientContext, out: DrawLists, w: WickLook, id: number, x: number, y: number, z: number, tx: number, ty: number, k: number) => void,
): void {
  const speed = Math.hypot(p.vx, p.vy);
  const trail = Math.min(WICK_TRAIL_MAX, speed * WICK_TRAIL);
  const ux = speed > 1e-6 ? -p.vx / speed : 0;
  const uy = speed > 1e-6 ? -p.vy / speed : 0;
  draw(ctx, out, w, p.id + 7919, pose.x, pose.y, pose.z + 0.06, ux * trail, uy * trail, 1);
}
