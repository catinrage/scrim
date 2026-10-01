/**
 * Jumps as they are seen (the sim's `warp` and `warpFail`, sim/warp.ts; how one looks is its item's: `ItemLook.warp`,
 * a `WarpLook` — an item without one jumps unseen):
 *
 * - **Where it left**: the air closes on a seam of light — a white-hot line in its colour's glow, standing across the
 *   way it went, collapsing to a point — and motes are drawn into it; the picture is pulled in a little.
 * - **Where it comes out**: the seam tears open, a flash and its light (shadowed, bleaching the walls a moment), a ring
 *   racing out over the ground and a ripple in the air, sparks thrown out and falling, dust lifted off the floor.
 *   Whoever jumped sees its own a little stronger: a wash of its colour, a shudder.
 * - **A rift waiting** (`style` "rift": what was thrown lies with its rift open — a projectile waiting for its
 *   thrower's press): a pulsing glow over it and a ring on the floor round it that closes as its time runs out; when
 *   the time is up it gutters out.
 * - **A swap** (`style` "swap": two jumps crossing): each of the two comes out in a colour of its own (the look's
 *   `color` and `other`), and for a moment a thread of both runs between the two places.
 * - **A jump that could not be** (`warpFail`): the seam spits and dies in its `fail` colour, a wisp of smoke.
 *
 * An enemy's effects the local eye cannot see at their height are not drawn (the rule the other effects keep); the
 * light and the ripple spill. Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import type { ShockView } from "../../../render/frame";
import { PROJECTILES } from "../../../sim/content";
import type { SimEventMap } from "../../../sim/events";
import { PROJECTILE } from "../../../sim/projectiles/projectile";
import type { DrawLists } from "../../frame-builder";
import { lookOf, type WarpLook } from "../../looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { raiseFlash } from "../../post";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER, TimedLights, TimedShocks } from "../effects-core";

const TAU = Math.PI * 2;
/** The height a seam stands at (m): a body's middle. */
const SEAM_Z = 1.0;
/** How long a rift's last breath takes when its time is up (s). */
const GUTTER = 0.35;
/** How much of its colour washes over the view of whoever jumped, at its peak (0..1). */
const WASH = 0.07;
/** How long the thread between two places changing hands shows (s). */
const THREAD = 0.22;

/** A seam of light, drawn afresh every frame while it lives. */
interface Seam {
  x: number;
  y: number;
  /** The way it lies (unit), and half its length when whole (m). */
  ux: number;
  uy: number;
  half: number;
  age: number;
  life: number;
  /** It tears open (where a jump comes out) — or it only closes (where it left). */
  opens: boolean;
  look: WarpLook;
}

/** The picture drawn in toward a point (where a jump left): a ring closing on it. */
interface Pull {
  x: number;
  y: number;
  radius: number;
  strength: number;
  age: number;
  life: number;
  view: ShockView;
}

/** The thread between two places changing hands: half in each one's colour, gone in a moment. */
interface Thread {
  x: number;
  y: number;
  x2: number;
  y2: number;
  near: RGB;
  far: RGB;
  age: number;
  life: number;
}

/** A wash of colour over the local player's view (its own jump). */
interface Wash {
  color: RGB;
  amount: number;
  age: number;
  life: number;
}

const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const top = (c: RGB): number => Math.max(c[0], c[1], c[2], 1e-6);

/** How bright a colour is to the eye. */
const luminance = (c: RGB): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/**
 * Look `L` in another colour: its glow that colour, its light as bright to the eye as it was, and its seam's heart
 * leaning that way too (a white-hot line would look the same in either).
 */
function tinted(L: WarpLook, color: RGB): WarpLook {
  const hue = scaled(color, 1 / top(color));
  const hot = top(L.core);
  const core: RGB = [hot * (0.35 + 0.65 * hue[0]), hot * (0.35 + 0.65 * hue[1]), hot * (0.35 + 0.65 * hue[2])];
  return { ...L, color, core, light: scaled(color, luminance(L.light) / Math.max(luminance(color), 1e-6)) };
}

export function warpSystem(): ClientSystem {
  const rng = new Rng(0x71f7_da66);
  const lights = new TimedLights();
  const shocks = new TimedShocks();
  const seams: Seam[] = [];
  const pulls: Pull[] = [];
  const washes: Wash[] = [];
  const threads: Thread[] = [];
  /** Where each waiting rift was last seen (by its projectile's id): where it gutters out when its time is up. */
  const rifts = new Map<number, { x: number; y: number; z: number; look: WarpLook; owner: number; team: number }>();
  const offs: (() => void)[] = [];
  let dark = 0;
  let time = 0;

  /** How bright a glow shows now: fuller by night, held back against the sun. */
  const glowScale = (): number => 0.45 + 0.55 * dark;

  /** Motes drawn in to (x, y) from round it. */
  function drawnIn(ctx: ClientContext, L: WarpLook, x: number, y: number): void {
    const n = budgeted(ctx.glow, L.motes, TIER.Cosmetic);
    const k = glowScale();
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const r = rng.range(0.6, 1.5);
      const life = rng.range(0.16, 0.3);
      const v = r / life;
      const z = SEAM_Z + rng.range(-0.7, 0.6);
      ctx.glow.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z, vx: -Math.cos(a) * v, vy: -Math.sin(a) * v, vz: (SEAM_Z - z) / life, life, size: rng.range(0.03, 0.06), sizeEnd: 0.008, color: scaled(L.color, k * rng.range(0.5, 1)), kind: GLOW_KIND.Spark, stretch: 0.04, fadeIn: life * 0.3, fadeOut: 0.02 });
    }
  }

  /** Sparks thrown out of (x, y), and the dust they lift. */
  function thrownOut(ctx: ClientContext, L: WarpLook, x: number, y: number, ground: number): void {
    const n = budgeted(ctx.glow, L.sparks, TIER.Normal);
    const k = glowScale();
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(1.4, 5.2);
      const life = rng.range(0.3, 0.75);
      ctx.glow.spawn({ x, y, z: SEAM_Z + rng.range(-0.5, 0.4), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.4, 2.6), gravity: 6.5, drag: 1.6, life, size: rng.range(0.014, 0.03), color: scaled(i % 3 === 0 ? L.core : L.color, k * rng.range(0.7, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.03, walls: true, fadeIn: 1e-3, fadeOut: life * 0.6 });
    }
    const puffs = budgeted(ctx.lit, 10, TIER.Cosmetic);
    for (let i = 0; i < puffs; i++) {
      const a = (i / Math.max(1, puffs)) * TAU + rng.range(-0.25, 0.25);
      const v = rng.range(1.2, 2.4);
      const life = rng.range(0.6, 1.1);
      ctx.lit.spawn({ x: x + Math.cos(a) * 0.2, y: y + Math.sin(a) * 0.2, z: ground + 0.08, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.1, 0.5), life, size: 0.1, sizeEnd: rng.range(0.4, 0.65), color: [0.55, 0.5, 0.42], alpha: 0.26, drag: 3, kind: LIT_KIND.Dust, walls: true, fadeIn: 0.03, fadeOut: life * 0.8 });
    }
  }

  /** A seam across the way (dx, dy) at (x, y). */
  function seam(L: WarpLook, x: number, y: number, dx: number, dy: number, opens: boolean): void {
    const d = Math.hypot(dx, dy);
    // Across the way it went; a jump on the spot lies the way the seed says.
    const a = d > 1e-3 ? Math.atan2(dy, dx) + Math.PI / 2 : rng.range(0, Math.PI);
    seams.push({ x, y, ux: Math.cos(a), uy: Math.sin(a), half: L.seam / 2, age: 0, life: opens ? L.close * 1.25 : L.close, opens, look: L });
  }

  /** Where a jump left: the seam closing, motes drawn in, the picture pulled in. */
  function leave(ctx: ClientContext, L: WarpLook, e: SimEventMap["warp"], shown: boolean): void {
    pulls.push({ x: e.x, y: e.y, radius: L.ring * 0.7, strength: L.warp * 0.6, age: 0, life: L.close, view: { x: e.x, y: e.y, radius: 0, width: 0, strength: 0, kind: 0 } });
    if (!shown) return;
    seam(L, e.x, e.y, e.x2 - e.x, e.y2 - e.y, false);
    drawnIn(ctx, L, e.x, e.y);
    ctx.glow.spawn({ x: e.x, y: e.y, z: SEAM_Z, life: L.close, size: 0.9, sizeEnd: 0.05, color: scaled(L.color, 0.5 * glowScale()), kind: GLOW_KIND.Glow, fadeIn: 0.02, fadeOut: 0.05 });
  }

  /** Where a jump comes out: the seam torn open, the flash, the ring, the sparks. */
  function arrive(ctx: ClientContext, L: WarpLook, e: SimEventMap["warp"], shown: boolean, local: boolean): void {
    const ground = ctx.sim.map.groundAt(e.x2, e.y2);
    lights.add({ x: e.x2, y: e.y2, z: ground + SEAM_Z, color: L.light, radius: L.reach, shadows: true, priority: 4, life: L.time, hold: 0.2 });
    shocks.ring(e.x2, e.y2, L.ring, L.warp, 0.4);
    if (local) {
      // A breath of its colour over the view, no more: its hue at full, faint.
      washes.push({ color: scaled(L.color, 1 / top(L.color)), amount: WASH, age: 0, life: 0.2 });
      ctx.camera.shake(0.1);
    }
    if (!shown) return;
    seam(L, e.x2, e.y2, e.x2 - e.x, e.y2 - e.y, true);
    const k = glowScale();
    ctx.glow.spawn({ x: e.x2, y: e.y2, z: ground + SEAM_Z, life: 0.16, size: 0.3, sizeEnd: 0.9, color: scaled(L.color, 0.7 * k), kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.15 });
    ctx.glow.spawn({ x: e.x2, y: e.y2, z: ground + 0.05, life: 0.42, size: 0.3, sizeEnd: L.ring * 1.15, color: scaled(L.color, 0.42 * k), kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.34 });
    thrownOut(ctx, L, e.x2, e.y2, ground);
  }

  /** A jump that could not be: the seam spits and dies. */
  function fizzle(ctx: ClientContext, L: WarpLook, x: number, y: number, z: number): void {
    const k = glowScale();
    lights.add({ x, y, z: z + 0.3, color: scaled(L.fail, 0.5), radius: 3, shadows: false, priority: 2, life: 0.18, hold: 0.1 });
    ctx.glow.spawn({ x, y, z: z + 0.15, life: 0.18, size: 0.32, sizeEnd: 0.08, color: scaled(L.fail, 0.6 * k), kind: GLOW_KIND.Glow, fadeIn: 1e-4 });
    const n = budgeted(ctx.glow, 14, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.8, 2.6);
      ctx.glow.spawn({ x, y, z: z + 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.6, 2.4), gravity: 8, drag: 1.2, life: rng.range(0.2, 0.5), size: rng.range(0.012, 0.024), color: scaled(L.fail, k * rng.range(0.6, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.04, walls: true, fadeIn: 1e-3 });
    }
    for (let i = 0; i < 3; i++) {
      const life = rng.range(0.7, 1.1);
      ctx.lit.spawn({ x: x + rng.range(-0.05, 0.05), y: y + rng.range(-0.05, 0.05), z: z + 0.1, vz: rng.range(0.3, 0.6), life, size: 0.07, sizeEnd: rng.range(0.3, 0.45), color: [0.4, 0.4, 0.44], alpha: 0.3, drag: 2, kind: LIT_KIND.Puff, fadeIn: 0.05, fadeOut: life * 0.8 });
    }
  }

  /** One seam this frame: its white-hot line over the scene (it holds its colour by day) and its glow for the bloom. */
  function drawSeam(ctx: ClientContext, s: Seam): void {
    const t = s.age / s.life;
    // Torn open in a moment, then closing ever faster; the one where it left only closes.
    const open = s.opens ? (t < 0.12 ? t / 0.12 : 1 - Math.pow((t - 0.12) / 0.88, 1.8)) : 1 - Math.pow(t, 1.4);
    const half = s.half * Math.max(0, open);
    if (half <= 0.01) return;
    const L = s.look;
    const flick = 0.85 + 0.15 * Math.sin(time * 61 + s.x * 7.3);
    const hx = s.x + s.ux * half;
    const hy = s.y + s.uy * half;
    const k = glowScale();
    ctx.lit.emit({ x: hx, y: hy, z: SEAM_Z, size: 0.022 + 0.03 * open, color: L.core, alpha: Math.min(1, open * 1.4), kind: LIT_KIND.Beam, dirX: s.ux, dirY: s.uy, stretch: half * 2, seed: 0.37 });
    ctx.glow.emit({ x: hx, y: hy, z: SEAM_Z, size: 0.2, color: L.color, alpha: open * flick * k, kind: GLOW_KIND.Beam, dirX: s.ux, dirY: s.uy, stretch: half * 2, seed: 0.37 });
    ctx.glow.emit({ x: s.x, y: s.y, z: SEAM_Z, size: 0.34 * open + 0.08, color: L.color, alpha: 0.4 * open * k, kind: GLOW_KIND.Glow, seed: 0.5 });
  }

  /** The rifts waiting this frame: a glow over each and a ring round it on the floor, closing as its time runs out. */
  function drawRifts(ctx: ClientContext, frame: FrameInfo): void {
    const seen = new Set<number>();
    for (const p of ctx.sim.world.all(PROJECTILE)) {
      const L = lookOf(p.item)?.warp;
      const life = PROJECTILES.find(p.def)?.life;
      if (!L || L.style !== "rift" || life === undefined) continue;
      const pose = frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, at);
      seen.add(p.id);
      const kept = rifts.get(p.id);
      if (kept) {
        kept.x = pose.x;
        kept.y = pose.y;
        kept.z = pose.z;
      } else rifts.set(p.id, { x: pose.x, y: pose.y, z: pose.z, look: L, owner: p.owner, team: p.team });
      if (!seenByEye(ctx, p.owner, p.team, pose.x, pose.y, pose.z + 0.1)) continue;
      const left = Math.max(0, 1 - p.age / life);
      const k = glowScale();
      const pulse = 0.75 + 0.25 * Math.sin(time * 9 + p.id);
      // Faster and fainter as it runs out: the last second flickers.
      const fade = left < 0.25 ? (0.35 + 0.65 * (left / 0.25)) * (0.75 + 0.25 * Math.sin(time * 40 + p.id)) : 1;
      ctx.glow.emit({ x: pose.x, y: pose.y, z: pose.z + 0.08, size: 0.34 * pulse, color: L.color, alpha: 0.55 * k * fade, kind: GLOW_KIND.Glow, seed: 0.2 });
      ctx.lit.emit({ x: pose.x, y: pose.y, z: pose.z + 0.08, size: 0.035, color: L.core, alpha: 0.9 * fade, kind: LIT_KIND.Core, seed: 0.6 });
      const ground = ctx.sim.map.groundAt(pose.x, pose.y);
      ctx.glow.emit({ x: pose.x, y: pose.y, z: ground + 0.04, size: 0.25 + 0.75 * left, color: L.color, alpha: 0.5 * k * fade, kind: GLOW_KIND.Ring, seed: 0.1 });
    }
    // One that is gone without a jump (its time up) gutters out where it lay.
    for (const [id, r] of rifts) {
      if (seen.has(id)) continue;
      rifts.delete(id);
      if (ended.delete(id) && seenByEye(ctx, r.owner, r.team, r.x, r.y, r.z + 0.1)) gutter(ctx, r.look, r.x, r.y, r.z);
    }
    ended.clear();
  }
  const at = { x: 0, y: 0, z: 0, angle: 0 };
  /** Rifts whose projectile lapsed since the last frame. */
  const ended = new Set<number>();

  /** A rift's last breath: its glow drawn out and gone, a few motes falling. */
  function gutter(ctx: ClientContext, L: WarpLook, x: number, y: number, z: number): void {
    const k = glowScale();
    ctx.glow.spawn({ x, y, z: z + 0.1, life: GUTTER, size: 0.3, sizeEnd: 0.02, color: scaled(L.color, 0.6 * k), kind: GLOW_KIND.Glow, fadeIn: 1e-4 });
    const n = budgeted(ctx.glow, 6, TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      ctx.glow.spawn({ x, y, z: z + 0.15, vx: Math.cos(a) * 0.5, vy: Math.sin(a) * 0.5, vz: rng.range(0.4, 1.1), gravity: 4, life: rng.range(0.3, 0.6), size: 0.014, color: scaled(L.color, k), kind: GLOW_KIND.Spark, stretch: 0.02 });
    }
  }

  return {
    name: "warp",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("warp", (e) => {
          const L = lookOf(e.item)?.warp;
          const s = ctx.sim.soldier(e.soldierId);
          if (!L) return;
          const team = s?.team ?? -1;
          const local = e.soldierId === ctx.localId;
          const here = local || seenByEye(ctx, e.soldierId, team, e.x, e.y, SEAM_Z);
          const there = local || seenByEye(ctx, e.soldierId, team, e.x2, e.y2, SEAM_Z);
          if (L.style === "swap") {
            // Two jumps crossing: each comes out in its own colour (the lower id the look's, the other its `other`),
            // and the first of the pair draws the thread between the two places — seen whole, or not at all.
            const first = e.soldierId < e.otherId;
            const mine = first ? L.color : (L.other ?? L.color);
            arrive(ctx, tinted(L, mine), e, there, local);
            if (first && (local || e.otherId === ctx.localId || (here && there))) threads.push({ x: e.x, y: e.y, x2: e.x2, y2: e.y2, near: L.other ?? L.color, far: L.color, age: 0, life: THREAD });
            return;
          }
          leave(ctx, L, e, here);
          arrive(ctx, L, e, there, local);
        }),
        ev.on("warpFail", (e) => {
          const L = lookOf(e.item)?.warp;
          const s = ctx.sim.soldier(e.soldierId);
          if (L && (e.soldierId === ctx.localId || seenByEye(ctx, e.soldierId, s?.team ?? -1, e.x, e.y, e.z + 0.1))) fizzle(ctx, L, e.x, e.y, e.z);
        }),
        ev.on("entityEnd", (e) => {
          if (e.reason === "lapsed" && rifts.has(e.entityId)) ended.add(e.entityId);
        }),
        ev.on("reset", () => {
          lights.clear();
          shocks.clear();
          seams.length = 0;
          pulls.length = 0;
          washes.length = 0;
          threads.length = 0;
          rifts.clear();
          ended.clear();
        }),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      time = frame.time;
      lights.update(frame.dt);
      shocks.update(frame.dt);
      for (const list of [seams, pulls, washes, threads] as { age: number; life: number }[][]) {
        for (let i = list.length - 1; i >= 0; i--) {
          const o = list[i]!;
          o.age += frame.dt;
          if (o.age >= o.life) list.splice(i, 1);
        }
      }
    },
    draw(ctx: ClientContext, frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      shocks.draw(out.shocks);
      for (const s of seams) drawSeam(ctx, s);
      // The picture drawn in where a jump left: a ring closing on the spot.
      for (const p of pulls) {
        const t = p.age / p.life;
        p.view.radius = p.radius * (1 - t);
        p.view.width = 0.5 + 0.4 * (1 - t);
        p.view.strength = -p.strength * Math.sin(Math.PI * Math.min(1, t * 1.15));
        out.shocks.unshift(p.view);
      }
      for (const w of washes) {
        const t = w.age / w.life;
        raiseFlash(out.post, w.color[0], w.color[1], w.color[2], w.amount * (1 - t) * (1 - t));
      }
      // The threads: each half in the colour that comes out at its end, drawn thin and gone in a moment.
      for (const th of threads) {
        const dx = th.x2 - th.x;
        const dy = th.y2 - th.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-3) continue;
        const k = Math.pow(1 - th.age / th.life, 1.5) * glowScale();
        const ux = dx / len;
        const uy = dy / len;
        const mx = th.x + dx / 2;
        const my = th.y + dy / 2;
        ctx.glow.emit({ x: mx, y: my, z: SEAM_Z, size: 0.09, color: th.near, alpha: k, kind: GLOW_KIND.Beam, dirX: ux, dirY: uy, stretch: len / 2, seed: 0.21 });
        ctx.glow.emit({ x: th.x2, y: th.y2, z: SEAM_Z, size: 0.09, color: th.far, alpha: k, kind: GLOW_KIND.Beam, dirX: ux, dirY: uy, stretch: len / 2, seed: 0.63 });
      }
      drawRifts(ctx, frame);
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      lights.clear();
      shocks.clear();
      seams.length = 0;
      pulls.length = 0;
      washes.length = 0;
      threads.length = 0;
      rifts.clear();
      ended.clear();
    },
  };
}
