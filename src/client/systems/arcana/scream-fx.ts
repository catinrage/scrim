/**
 * A scream seen (sound: an item whose look has `sonic.scream`, on the sim's `scream` — a horn blown,
 * sim/items/scream.ts):
 *
 * - **The air torn in a fan**: fronts of pale light leaving the mouth one after another and racing down the cone,
 *   each an arc from edge to edge drawn in short pieces at the height of the scream — a white-hot line that holds its
 *   colour by day, in a halo —, broken off where a wall stands between the mouth and it, as the scream itself is,
 *   and thinning as they spread. Among them the tears: threads of the same light racing down the cone, each along a
 *   ray of its own.
 * - **The air driven**: streaks leaving down the cone, and the floor's own dust lifted as the first front passes
 *   over it and thrown along.
 * - **Its light**: a flare at the mouth and a pale light thrown down the cone while it holds (a cone light: walls
 *   shadow it), faint by day.
 * - **The ripple**: the picture bent along rings that race down the cone with the fronts — rings cut down to the fan
 *   (render/frame.ts ShockView `angle` and `arc`), and to the part of it no wall has stopped —, and a shimmer left
 *   hanging over the cone a little after the scream.
 * - **The camera**: kicked back and shaken for the local player who blew it; shaken hard for one who stands in it.
 *
 * What it throws is not drawn here: the sim's push moves the soldiers and the loose things, and what only the client
 * has loose — brass, chips, dust, the fallen — obeys the same force by the same rule (client/systems/arcana/
 * void-fx.ts and client/rig/corpse-pull.ts ask every force that holds). An enemy's scream the local eye cannot see
 * throws no streaks, no dust and no light; its fronts show where the eye sees them, and its ripple to whoever stands
 * in it. Cosmetic: its own RNG; no item is named.
 */
import { Rng } from "../../../core/rng";
import type { ShockView } from "../../../render/frame";
import { coneShare } from "../../../sim/cone";
import type { SimEventMap } from "../../../sim/events";
import { TILES_ONLY, traceLine } from "../../../sim/hitscan";
import { clearLine } from "../../../sim/los";
import { blastReaches } from "../../../sim/projectiles/blast-reach";
import type { DrawLists, LightInput } from "../../frame-builder";
import { lookOf, type ScreamLook } from "../../looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER } from "../effects-core";
import { DUST } from "../effects-palette";
import { ownSoldier } from "../../../sim/view";

/** A fan's light (a cone, `len` m down its way along (ux, uy) from `z` up, `arc` either side): pitched to light the floor half way along. */
function fanCone(ux: number, uy: number, z: number, len: number, arc: number): { x: number; y: number; inner: number; outer: number } {
  const level = Math.cos(Math.atan2(z, len / 2));
  return { x: ux * level, y: uy * level, inner: Math.cos(arc * 0.8), outer: Math.cos(arc * 1.25) };
}

/** The fan as it is drawn. */
export const FAN = {
  /** The fronts' pieces: about this long (m), no more than this many across the cone. */
  piece: 0.34,
  pieces: 36,
  /** The height the fan is drawn at (m): the scream's own. */
  z: 1.05,
  /** A front: the white-hot line at its heart (a share of its halo's width), how far from the mouth it comes up to its brightness (m), and how much wider the first of them is. */
  heart: 0.24,
  rise: 0.7,
  lead: 1.5,
  /** The tears: how far above and below the fan they race (m), the half width of a thread and of its halo (m). */
  spread: 0.45,
  thread: 0.014,
  halo: 0.05,
  /** The tears, the flare and the light: s to come up as the scream begins, and to go once it is over. */
  up: 0.04,
  fade: 0.18,
  /** The floor's dust: how near the mouth it is lifted from (m). */
  dust: 0.5,
  /** The ripple's rings: the rays the cone is sounded with for the walls that cut it. */
  rays: 9,
  /** The shimmer after: its stretches down the cone (shares of what of it is open), and how much wider than the cone each is (m). */
  haze: [0.3, 0.72] as const,
  wide: 0.6,
  /** Its light: how far over the mouth it hangs (m), and how slowly it falls off down the cone (the distance² coefficient: a point light's is 0.35). */
  lamp: 1,
  falloff: 0.05,
  /** How bright its glow is by full day, of what it is at night (an additive glow washes out on sunlit sand); and its light. */
  day: 0.6,
  sun: 0.25,
} as const;

interface Scream {
  x: number;
  y: number;
  z: number;
  angle: number;
  arc: number;
  length: number;
  /** How far down its axis the cone runs before a wall ends it (m). */
  open: number;
  time: number;
  age: number;
  look: ScreamLook;
  owner: number;
  team: number;
  /** The local eye saw it leave: its dust is lifted. The local player stands in it: the ripple is his to see. */
  seen: boolean;
  struck: boolean;
  /** How far down the cone its first front has lifted the dust (m), and the puffs still owed (a part of one). */
  swept: number;
  owed: number;
  /** Which rays its tears run (its own, the same every frame). */
  seed: number;
  rings: ShockView[];
  hazes: ShockView[];
  light: LightInput & { color: [number, number, number] };
}

/** A number in [0, 1) of tear `i` (the same every frame): which ray it runs, how fast, where it began. */
function part(i: number, salt: number): number {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

export function screamFxSystem(): ClientSystem {
  const rng = new Rng(0xba_45_ee);
  const screams: Scream[] = [];
  const offs: (() => void)[] = [];
  let dark = 0;

  const lift = (): number => FAN.day + (1 - FAN.day) * dark;

  /** The streaks of air leaving down the cone. */
  function air(ctx: ClientContext, e: SimEventMap["scream"], L: ScreamLook): void {
    const map = ctx.sim.map;
    const streaks = budgeted(ctx.lit, L.streaks, TIER.Cosmetic);
    for (let i = 0; i < streaks; i++) {
      const a = e.angle + rng.range(-e.arc, e.arc) * 0.92;
      const r = rng.range(0.2, 2.4);
      const v = L.speed * rng.range(0.5, 1.05);
      const life = (e.length / L.speed) * rng.range(0.8, 1.5);
      const x = e.x + Math.cos(a) * r;
      const y = e.y + Math.sin(a) * r;
      if (!blastReaches(map, e.x, e.y, e.z, x, y, 1)) continue;
      ctx.lit.spawn({ x, y, z: map.groundAt(x, y) + rng.range(0.3, 1.7), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.4, 0.5), life, size: rng.range(0.07, 0.12), sizeEnd: rng.range(0.24, 0.4), color: L.color, alpha: L.alpha * rng.range(0.6, 1.2), drag: 1.3, kind: LIT_KIND.Puff, stretch: 0.2, walls: true, restitution: 0.1, fadeIn: 0.02, fadeOut: life * 0.6 });
    }
  }

  /** The floor's dust between `from` and `to` m down scream `s`'s cone, lifted as its first front passes and thrown along. */
  function liftDust(ctx: ClientContext, s: Scream, from: number, to: number): void {
    const L = s.look;
    const map = ctx.sim.map;
    s.owed += (L.dust * (to - from)) / (s.length - FAN.dust);
    const due = Math.floor(s.owed);
    s.owed -= due;
    const n = budgeted(ctx.lit, due, TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const a = s.angle + rng.range(-s.arc, s.arc) * 0.92;
      const r = rng.range(from, to);
      const x = s.x + Math.cos(a) * r;
      const y = s.y + Math.sin(a) * r;
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      // Off open floor the scream reaches (not a block's top: nothing loose lies there).
      if (map.heightAt(tx, ty) > 0 || !blastReaches(map, s.x, s.y, s.z, x, y, 0.3)) continue;
      const far = r / s.length;
      const v = L.speed * 0.3 * (1 - far) * rng.range(0.6, 1.3);
      const life = rng.range(0.9, 1.7);
      const shade = rng.range(0.9, 1.1);
      const c = DUST[map.floorSurface(tx, ty)];
      ctx.lit.spawn({ x, y, z: rng.range(0.05, 0.3), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.6, 2.1) * (1 - 0.5 * far), life, size: rng.range(0.18, 0.3), sizeEnd: rng.range(0.7, 1.2), color: [c[0] * shade, c[1] * shade, c[2] * shade], alpha: rng.range(0.45, 0.7), drag: 1.8, kind: LIT_KIND.Dust, stretch: 0.08, fadeIn: 0.04, fadeOut: life * 0.7 });
    }
  }

  function onScream(ctx: ClientContext, e: SimEventMap["scream"]): void {
    const look = lookOf(e.item)?.sonic?.scream;
    if (!look) return;
    const ux = Math.cos(e.angle);
    const uy = Math.sin(e.angle);
    const wall = traceLine(ctx.sim.map, e.x, e.y, e.z, ux, uy, 0, e.length, TILES_ONLY);
    const team = ctx.sim.soldier(e.soldierId)?.team ?? -1;
    const seen = seenByEye(ctx, e.soldierId, team, e.x, e.y, e.z);
    // The camera: whoever blew it is kicked back; whoever stands in it is shaken, by how much of it reaches him.
    const me = ownSoldier(ctx.sim, ctx.localId);
    let struck = false;
    if (me && me.id === e.soldierId) {
      ctx.camera.kick(-ux * look.kick, -uy * look.kick);
      ctx.camera.shake(look.shake);
    } else if (me && me.alive) {
      const share = coneShare(e.x, e.y, ux, uy, e.arc, e.length, me.x, me.y, me.radius);
      struck = share > 0 && blastReaches(ctx.sim.map, e.x, e.y, e.z, me.x, me.y, 1.2);
      if (struck) ctx.camera.shake(look.struck * share);
    }
    const ring = (): ShockView => ({ x: e.x, y: e.y, radius: 0, width: 0, strength: 0, kind: 0, angle: e.angle, arc: e.arc });
    screams.push({
      x: e.x,
      y: e.y,
      z: e.z,
      angle: e.angle,
      arc: e.arc,
      length: e.length,
      open: wall ? wall.t : e.length,
      time: e.time,
      age: 0,
      look,
      owner: e.soldierId,
      team,
      seen,
      struck,
      swept: FAN.dust,
      owed: 0,
      seed: rng.next() * 61,
      rings: Array.from({ length: look.ripples }, ring),
      hazes: FAN.haze.map(() => ({ x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 })),
      // Thrown down the cone from its mouth, a little wider than it, pitched down onto the floor half way along it (a
      // soft cone: core/light-cone.ts); walls shadow it.
      light: { x: e.x, y: e.y, z: e.z + FAN.lamp, color: [0, 0, 0], radius: e.length, cone: fanCone(ux, uy, e.z + FAN.lamp, e.length, e.arc), shadows: true, priority: 2, falloff: FAN.falloff },
    });
    if (seen) air(ctx, e, look);
  }

  /**
   * One front of scream `s`, `r` m down its cone, `k` bright and `wide` times its width: an arc of pieces, each
   * where the mouth's line reaches (and, an enemy's the eye did not see leave, where the eye does).
   */
  function front(ctx: ClientContext, s: Scream, seen: boolean, r: number, k: number, wide: number, seed: number): void {
    const L = s.look;
    const map = ctx.sim.map;
    const n = Math.max(3, Math.min(FAN.pieces, Math.round((2 * s.arc * r) / FAN.piece)));
    const piece = (2 * s.arc * r) / n;
    const width = L.width * wide * (1 + r / s.length);
    const day = lift();
    for (let i = 0; i < n; i++) {
      const a = s.angle - s.arc + ((i + 0.5) / n) * 2 * s.arc;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const px = s.x + c * r;
      const py = s.y + sn * r;
      if (!clearLine(map, s.x, s.y, s.z, px, py, FAN.z, TILES_ONLY) || (!seen && !ctx.visibility.canSee(px, py, FAN.z))) continue;
      // Brightest on its axis, thinner toward the cone's edges.
      const edge = 1 - 0.55 * Math.abs((i + 0.5) / n - 0.5) * 2;
      const at = { x: px - sn * piece * 0.5, y: py + c * piece * 0.5, z: FAN.z, dirX: -sn, dirY: c, stretch: piece * 1.05, seed: (seed + i * 0.618) % 1 };
      ctx.glow.emit({ ...at, size: width, color: L.glow, alpha: k * edge * day, kind: GLOW_KIND.Beam });
      ctx.lit.emit({ ...at, size: width * FAN.heart, color: L.core, alpha: Math.min(1, k * edge * 1.2), kind: LIT_KIND.Beam });
    }
  }

  /** The tears of scream `s`, `k` present: threads racing down the cone, each along its own ray, round again while it holds. */
  function tears(ctx: ClientContext, s: Scream, seen: boolean, k: number): void {
    const L = s.look;
    const map = ctx.sim.map;
    const day = lift();
    for (let i = 0; i < L.tears; i++) {
      const a = s.angle + (part(i, s.seed) * 2 - 1) * s.arc * 0.94;
      const v = L.speed * (0.7 + 0.6 * part(i, s.seed + 1.7));
      const r = (part(i, s.seed + 3.1) * s.length + s.age * v) % s.length;
      const len = Math.min(r - 0.2, L.tear * (0.55 + 0.9 * part(i, s.seed + 5.3)));
      if (len <= 0.1) continue;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const x = s.x + c * r;
      const y = s.y + sn * r;
      const z = FAN.z + (part(i, s.seed + 7.9) * 2 - 1) * FAN.spread;
      if (!clearLine(map, s.x, s.y, s.z, x, y, z, TILES_ONLY) || (!seen && !ctx.visibility.canSee(x, y, z))) continue;
      // Up as it leaves the mouth, thinning away toward the cone's end.
      const b = k * Math.min(1, r / FAN.rise) * Math.pow(1 - r / s.length, 0.6);
      const at = { x, y, z, dirX: c, dirY: sn, stretch: len, seed: part(i, s.seed + 9.7) };
      ctx.glow.emit({ ...at, size: FAN.halo, color: L.glow, alpha: b * 0.7 * day, kind: GLOW_KIND.Beam });
      ctx.lit.emit({ ...at, size: FAN.thread, color: L.core, alpha: Math.min(1, b * 1.2), kind: LIT_KIND.Beam });
    }
  }

  /** The widest part of scream `s`'s cone no wall has stopped `r` m from its mouth (rays sounded across it), onto ring `v`; false: none of it. */
  function openArc(ctx: ClientContext, s: Scream, r: number, v: ShockView): boolean {
    const map = ctx.sim.map;
    let best = 0;
    let from = 0;
    let run = 0;
    for (let i = 0; i <= FAN.rays; i++) {
      const a = s.angle - s.arc + ((i + 0.5) / FAN.rays) * 2 * s.arc;
      if (i < FAN.rays && clearLine(map, s.x, s.y, s.z, s.x + Math.cos(a) * r, s.y + Math.sin(a) * r, FAN.z, TILES_ONLY)) {
        run++;
        continue;
      }
      if (run > best) {
        best = run;
        from = i - run;
      }
      run = 0;
    }
    if (best === 0) return false;
    v.angle = s.angle - s.arc + ((from + best / 2) / FAN.rays) * 2 * s.arc;
    v.arc = (best / FAN.rays) * s.arc;
    return true;
  }

  /** The ripple of scream `s`: its rings racing down the cone, and the shimmer left over it. */
  function ripple(ctx: ClientContext, s: Scream, out: DrawLists): void {
    const L = s.look;
    for (let i = 0; i < L.ripples; i++) {
      const r = (s.age - (i * s.time) / L.ripples) * L.speed;
      const v = s.rings[i]!;
      if (r <= 0.3 || r >= s.length || !openArc(ctx, s, r, v)) continue;
      v.radius = r;
      v.width = L.bend * (0.7 + (0.6 * r) / s.length);
      v.strength = L.warp * Math.min(1, r / FAN.rise) * Math.pow(1 - r / s.length, 0.8);
      // Rings first, as a blast's: they win the frame's slots.
      out.shocks.unshift(v);
    }
    // Up at once, dying away after the scream; to the wall that ends the cone on its axis.
    const env = Math.min(1, s.age / 0.05) * Math.max(0, 1 - Math.max(0, s.age - s.time) / L.linger);
    if (env <= 0) return;
    const ux = Math.cos(s.angle);
    const uy = Math.sin(s.angle);
    FAN.haze.forEach((share, i) => {
      const d = share * s.open;
      const v = s.hazes[i]!;
      v.x = s.x + ux * d;
      v.y = s.y + uy * d;
      v.radius = d * Math.tan(s.arc) + FAN.wide;
      v.strength = L.haze * env * (1 - 0.4 * share);
      out.shocks.push(v);
    });
  }

  /** What a restart, or a new round, takes (client/round-clean.ts): the screams. */
  const clear = (): void => {
    screams.length = 0;
  };
  return {
    name: "scream-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("scream", (e) => onScream(ctx, e)),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      for (let i = screams.length - 1; i >= 0; i--) {
        const s = screams[i]!;
        s.age += frame.dt;
        const to = Math.min(s.length, s.age * s.look.speed);
        if (s.seen && to > s.swept) {
          liftDust(ctx, s, s.swept, to);
          s.swept = to;
        }
        if (s.age >= s.time + Math.max(s.look.linger, s.length / s.look.speed)) screams.splice(i, 1);
      }
    },
    draw(ctx: ClientContext, _frame: FrameInfo, out: DrawLists) {
      for (const s of screams) {
        const L = s.look;
        const seen = seenByEye(ctx, s.owner, s.team, s.x, s.y, s.z);
        // The fronts: one leaves every so often while the scream holds; each races down the cone and thins away.
        for (let i = 0; i < L.fronts; i++) {
          const r = (s.age - (i * s.time) / L.fronts) * L.speed;
          if (r <= 0.25 || r >= s.length) continue;
          front(ctx, s, seen, r, Math.min(1, r / FAN.rise) * Math.pow(1 - r / s.length, 0.7), i === 0 ? FAN.lead : 1, i * 0.31);
        }
        // While it holds, and a moment after: the tears; the flare at its mouth and its light down the cone.
        const held = Math.min(1, s.age / FAN.up) * Math.max(0, 1 - Math.max(0, s.age - s.time) / FAN.fade);
        if (held > 0) {
          tears(ctx, s, seen, held);
          if (seen) {
            const flicker = 0.85 + 0.15 * Math.sin(s.age * 140);
            ctx.glow.emit({ x: s.x, y: s.y, z: s.z, size: L.flare * flicker, color: L.glow, alpha: held * lift(), kind: GLOW_KIND.Glow });
            const power = held * (FAN.sun + (1 - FAN.sun) * dark);
            s.light.color[0] = L.light[0] * power;
            s.light.color[1] = L.light[1] * power;
            s.light.color[2] = L.light[2] * power;
            out.lights.add(s.light);
          }
        }
        if (seen || s.struck) ripple(ctx, s, out);
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      screams.length = 0;
    },
  };
}
