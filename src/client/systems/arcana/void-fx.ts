/**
 * A field as it is seen (the sim's forces, sim/forces/forces.ts: a projectile's `field` while it holds; how one looks
 * is its item's: `ItemLook.field`, a `FieldLook` — a field without one holds unseen):
 *
 * - **While it holds**: the picture bends in toward its point — a lens of the shock pass standing over it, breathing,
 *   and rings of the bend closing on it one after another —; a black heart boils over what holds it, inside a thin
 *   bright rim; motes spiral in to it from all round and dust lifts off the floor toward it; it gives a little light
 *   of its own colour.
 * - **What only the client has loose** — brass, chips, magazines, dust and the smoke's puffs — is drawn in by the
 *   sim's own rule (`forceAt`), each kind at the share a blast shoves it by (effects-push.ts): the solid bits where
 *   one open line from the point reaches them, the wisps of dust and smoke wherever they are (they keep out of walls
 *   by themselves; a cloud is hundreds of them). The fallen are the soldier system's (rig/corpse-pull.ts).
 * - **As it ends** (`fieldEnd`): the heart is gone in a hard flash of its light, a ring racing out, sparks thrown.
 *   (What it does as it goes — a blast — is drawn as blasts are, by its look's `grenade.blast`.)
 *
 * An enemy's field the local eye cannot see is not drawn (the rule the other effects keep); its flash's light spills.
 * Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import type { ShockView } from "../../../render/frame";
import { forceAt, openFields, REACH, type Draw, type Field } from "../../../sim/forces/forces";
import type { ProjectileEntity } from "../../../sim/projectiles/projectile";
import type { DrawLists, LightInput } from "../../frame-builder";
import type { Pose } from "../../interpolate";
import { lookOf, type FieldLook } from "../../looks";
import { GLOW_KIND, LIT_KIND, type PushVelocity } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER, TimedLights } from "../effects-core";
import { DUST } from "../effects-palette";
import { PUSHED_KINDS } from "../effects-push";
import { ClosingRings } from "./closing-rings";
import { scaled } from "./warp-fx";
import type { Known } from "../../../sim/known";

const TAU = Math.PI * 2;
/** s a field takes to open to its full look, and its heart to swell. */
const OPENS = 0.3;
/** The heart: black, with the faintest of its colour (its rim is the glow's). */
const HEART: RGB = [0.004, 0.002, 0.012];
/** A particle drawn slower than this (m/s²) is left alone: nothing is woken for a pull it would not feel. */
const FAINT = 1.5;
/** The wisps: soft particles by the hundred, drawn without asking whether the point reaches each. */
const WISPS: ReadonlySet<number> = new Set([LIT_KIND.Puff, LIT_KIND.Dust, LIT_KIND.Smoke, LIT_KIND.CarvedSmoke]);
/** How hard a ring closing on the point bends the picture, of the lens's own bend. */
const RIPPLE = 0.3;

/** A field being drawn: where it is this frame, how long it has held, what it is waiting to do next. */
interface Held {
  look: FieldLook;
  x: number;
  y: number;
  z: number;
  owner: number;
  team: number;
  age: number;
  shown: boolean;
  /** s until its next ring closes; motes and dust owed (fractions of one). */
  pulse: number;
  motes: number;
  dust: number;
  lens: ShockView;
  light: LightInput & { color: [number, number, number] };
}

export function fieldSystem(): ClientSystem {
  const rng = new Rng(0x0d1f_e11d);
  const lights = new TimedLights();
  const closing = new ClosingRings();
  const held = new Map<number, Held>();
  const fields: Field[] = [];
  const live = new Set<number>();
  const at: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const draw: Draw = { dx: 0, dy: 0, dz: 0, share: 0, dist: 0 };
  const vel: PushVelocity = { vx: 0, vy: 0, vz: 0 };
  const offs: (() => void)[] = [];
  let dark = 0;
  let time = 0;

  /** How bright a glow shows now: fuller by night, held back against the sun (not much: its colour reads on sand). */
  const glowScale = (): number => 0.7 + 0.3 * dark;

  /** A mote drawn in: from somewhere round the point, spiralling to it. */
  function mote(ctx: ClientContext, h: Held, radius: number): void {
    const a = rng.range(0, TAU);
    const r = rng.range(0.25, 0.8) * radius;
    const x = h.x + Math.cos(a) * r;
    const y = h.y + Math.sin(a) * r;
    if (ctx.sim.map.isSolid(Math.floor(x), Math.floor(y))) return;
    const life = rng.range(0.45, 0.85);
    const v = (r / life) * 0.95;
    const z = h.z + rng.range(0.1, 1.5);
    ctx.glow.spawn({ x, y, z, vx: -Math.cos(a) * v, vy: -Math.sin(a) * v, vz: (h.z + h.look.lift - z) / life, life, size: rng.range(0.035, 0.07), sizeEnd: 0.012, color: scaled(rng.chance(0.25) ? h.look.core : h.look.color, glowScale() * rng.range(0.6, 1.1)), kind: GLOW_KIND.Spark, stretch: 0.1, swirl: 2.6, fadeIn: life * 0.3, fadeOut: 0.03 });
  }

  /** A wisp of the floor's dust lifted round the point (the pull takes it from there). */
  function dust(ctx: ClientContext, h: Held, radius: number): void {
    const a = rng.range(0, TAU);
    const r = rng.range(0.2, 0.65) * radius;
    const x = h.x + Math.cos(a) * r;
    const y = h.y + Math.sin(a) * r;
    const map = ctx.sim.map;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (map.isSolid(tx, ty)) return;
    const life = rng.range(0.8, 1.3);
    ctx.lit.spawn({ x, y, z: map.groundAt(x, y) + 0.08, vx: -Math.cos(a) * 0.8, vy: -Math.sin(a) * 0.8, vz: rng.range(0.1, 0.4), life, size: 0.14, sizeEnd: rng.range(0.4, 0.6), color: DUST[map.floorSurface(tx, ty)], alpha: 0.3, drag: 0.8, kind: LIT_KIND.Puff, walls: true, fadeIn: 0.12, fadeOut: life * 0.6 });
  }

  /** The loose things only the client has, within force `f`: each drawn by the sim's rule for `dt` s, at its kind's share. */
  function pullParticles(ctx: ClientContext, f: Field, dt: number): void {
    const map = ctx.sim.map;
    ctx.lit.push(f.x, f.y, f.def.radius, (px, py, pz, kind) => {
      const k = Math.floor(kind + 0.001);
      const share = PUSHED_KINDS[k];
      if (share === undefined || !forceAt(map, f, px, py, pz, pz + 0.05, draw, WISPS.has(k) ? REACH.None : REACH.Line)) return null;
      const a = f.def.accel * draw.share * share;
      if (a < FAINT) return null;
      vel.vx = draw.dx * a * dt;
      vel.vy = draw.dy * a * dt;
      vel.vz = draw.dz * a * dt;
      return vel;
    });
  }

  /** It is over: the heart gone in a flash, a ring racing out, sparks thrown. */
  function burst(ctx: ClientContext, L: FieldLook, x: number, y: number, z: number, shown: boolean): void {
    lights.add({ x, y, z: z + L.lift + 0.3, color: L.flash, radius: L.flashReach, shadows: true, priority: 4, life: L.flashTime, hold: 0.15 });
    if (!shown) return;
    const k = glowScale();
    ctx.glow.spawn({ x, y, z: z + L.lift, life: 0.14, size: L.heart * 1.2, sizeEnd: L.heart * 5, color: scaled(L.core, 0.8 * k), kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.12 });
    ctx.glow.spawn({ x, y, z: ctx.sim.map.groundAt(x, y) + 0.05, life: 0.36, size: 0.3, sizeEnd: L.ring * 1.25, color: scaled(L.color, 0.55 * k), kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.3 });
    const n = budgeted(ctx.glow, L.sparks, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(2.5, 9);
      const life = rng.range(0.3, 0.8);
      ctx.glow.spawn({ x, y, z: z + L.lift, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 3.5), gravity: 5, drag: 1.8, life, size: rng.range(0.016, 0.034), color: scaled(i % 3 === 0 ? L.core : L.color, k * rng.range(0.7, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.035, walls: true, fadeIn: 1e-3, fadeOut: life * 0.6 });
    }
  }

  function clear(): void {
    lights.clear();
    closing.clear();
    held.clear();
  }

  return {
    name: "fields",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("fieldEnd", (e) => {
          const L = lookOf(e.item)?.field;
          if (!L) return;
          const team = ctx.sim.soldier(e.ownerId)?.team ?? -1;
          burst(ctx, L, e.x, e.y, e.z, seenByEye(ctx, e.ownerId, team, e.x, e.y, e.z + L.lift));
          held.delete(e.sourceId);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      time = frame.time;
      lights.update(frame.dt);
      closing.update(frame.dt);
      live.clear();
      for (const f of openFields(ctx.sim, fields)) {
        // What only the client has loose is drawn, seen or not.
        if (frame.dt > 0) pullParticles(ctx, f, frame.dt);
        const p = ctx.sim.world.get(f.id) as Known<ProjectileEntity> | undefined;
        const L = p ? lookOf(p.item)?.field : undefined;
        if (!p || !L) continue;
        live.add(f.id);
        const pose = frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, at);
        let h = held.get(f.id);
        if (!h) {
          h = { look: L, x: pose.x, y: pose.y, z: pose.z, owner: p.owner, team: p.team, age: 0, shown: false, pulse: 0, motes: 0, dust: 0, lens: { x: 0, y: 0, radius: 0, width: L.lens, strength: 0, kind: 0 }, light: { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: L.reach, shadows: false, priority: 2 } };
          held.set(f.id, h);
        }
        h.x = pose.x;
        h.y = pose.y;
        h.z = pose.z;
        h.age += frame.dt;
        h.shown = seenByEye(ctx, h.owner, h.team, h.x, h.y, h.z + L.lift);
        if (!h.shown) continue;
        h.pulse -= frame.dt;
        if (h.pulse <= 0) {
          closing.add(h.x, h.y, L.ring, L.bend * RIPPLE, L.pulse * 1.2);
          h.pulse += L.pulse;
        }
        h.motes += L.motes * frame.dt;
        for (let n = budgeted(ctx.glow, Math.floor(h.motes), TIER.Cosmetic); h.motes >= 1; h.motes--) if (n-- > 0) mote(ctx, h, f.def.radius);
        h.dust += L.dust * frame.dt;
        for (let n = budgeted(ctx.lit, Math.floor(h.dust), TIER.Cosmetic); h.dust >= 1; h.dust--) if (n-- > 0) dust(ctx, h, f.def.radius);
      }
      // One that is gone without its end being told (a reset, a removal by hand) is forgotten.
      for (const id of held.keys()) if (!live.has(id)) held.delete(id);
    },
    draw(ctx: ClientContext, _frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      closing.draw(out.shocks);
      const k = glowScale();
      for (const [id, h] of held) {
        if (!h.shown) continue;
        const L = h.look;
        const open = Math.min(1, h.age / OPENS);
        const breath = 1 + 0.07 * Math.sin(time * 5.3 + id);
        // The lens: the picture drawn in toward the point (first among the shocks: it holds its slot).
        h.lens.x = h.x;
        h.lens.y = h.y;
        h.lens.strength = L.bend * open * breath;
        out.shocks.unshift(h.lens);
        const z = h.z + L.lift;
        // The heart, boiling at its rim, and the bright rim round it; a little light of its colour.
        ctx.lit.emit({ x: h.x, y: h.y, z, size: L.heart * open * breath, color: HEART, alpha: 0.02, kind: LIT_KIND.Core, seed: (id % 97) / 97 });
        ctx.glow.emit({ x: h.x, y: h.y, z, size: L.heart * 0.8 * open * breath, color: L.color, alpha: k, kind: GLOW_KIND.Ring, seed: 0.3 });
        ctx.glow.emit({ x: h.x, y: h.y, z, size: L.heart * 1.5 * open, color: L.color, alpha: 0.3 * k, kind: GLOW_KIND.Ring, seed: 0.7 });
        const flicker = 0.8 + 0.2 * Math.sin(time * 23 + id * 1.7);
        h.light.x = h.x;
        h.light.y = h.y;
        h.light.z = z + 0.25;
        h.light.color[0] = L.light[0] * open * flicker;
        h.light.color[1] = L.light[1] * open * flicker;
        h.light.color[2] = L.light[2] * open * flicker;
        out.lights.add(h.light);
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
