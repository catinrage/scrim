/**
 * The beams (Phase 4: the laser rifle; the `beam` fire style): every soldier's beam as the sim fires it
 * (client/beam-view.ts), drawn each frame from the emitter on the drawn gun to where it ends — eased between ticks as
 * the soldiers are —, and on out of any portal it went through:
 *
 * - its CORE, white-hot and emissive over the scene (it holds its colour by day), and its GLOW round it, additive,
 *   energy running along it (render/glsl/particles.ts: the Beam kinds), in stretches of PIECE m so smoke veils each
 *   where it is;
 * - its LIGHT on the walls and the floor along its length (a line light: render/glsl/common.ts `lightFrom`) and a
 *   brighter one where it strikes, both shadowed;
 * - its glow thickening where it crosses smoke (client/beam-medium.ts) and in mist and blowing dust;
 * - the emitter's glow and hot lens at the muzzle, flaring as it charges on; the splash of light and a white-hot point
 *   where it strikes;
 * - what it burns (beam-burns.ts): the burn stroke along the path its end swept and the hot line over it cooling to
 *   black, molten spots where it is held, sparks, smoke;
 * - once off, it collapses over OFF_FADE.
 *
 * The fog of war hides an enemy's beam where the local eye cannot see it, stretch by stretch.
 * `__scrim.ext.beams.stats()`: beams on, particles and lights drawn, spots.
 */
import type { RGB } from "../../core/math";
import type { SmokeView } from "../../render/frame";
import { friendly } from "../../sim/teams/teams";
import { airGlow, MAX_SAMPLES, smokeAlong } from "../beam-medium";
import { BeamViews, drawnEnd, shownShare, type ShownBeam } from "../beam-view";
import { registerDebug } from "../debug-ext";
import type { DrawLists, LightList } from "../frame-builder";
import type { BeamLook } from "../looks";
import { GLOW_KIND, LIT_KIND, type Particles } from "../particles";
import { muzzleAnchor, type Anchor, type Holder } from "../rig/anchors";
import { keepLightOut } from "../rig/draw";
import type { HeightQuery } from "../../sim/hitscan";
import { smokeDisc } from "../sight-carve";
import type { ClientContext, ClientSystem } from "../system";
import { BeamBurns } from "./beam-burns";
import { BeamVents } from "./beam-vent";
import { lookOf } from "../looks";
import type { KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** Longest stretch of a beam drawn as one particle (m): smoke veils each where it is. */
const PIECE = 2;
/** Seconds of the charge's flare as a beam comes on. */
const FLARE = 0.12;
/** Light priority: a beam's light is among the effects' (a muzzle flash's). */
const PRIORITY = 2;

interface Point3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Where a soldier's beam starts as drawn, into `out`: the emitter on the drawn gun (`at`: the anchor's scratch) —
 * flush against a wall the barrel pokes into it, so it is pulled back along the line from the soldier's centre to
 * just in front of the face (keepLightOut, as the flashlight and the muzzle flash): the beam's glow and its line
 * light start on the soldier's side, never inside the wall or past it.
 */
export function beamStart(map: HeightQuery, soldier: Holder, item: string, at: Anchor, out: Point3): Point3 {
  muzzleAnchor(soldier, item, soldier.aim, undefined, at);
  out.x = at.x;
  out.y = at.y;
  out.z = at.z;
  keepLightOut(map, soldier.x, soldier.y, out);
  return out;
}

/** What one frame drew (debug). */
interface BeamStats {
  beams: number;
  pieces: number;
  smokeGlows: number;
  lights: number;
  spots: number;
}

export function beamsSystem(): ClientSystem {
  const views = new BeamViews();
  const burns = new BeamBurns();
  const vents = new BeamVents();
  const offs: (() => void)[] = [];
  const at: Anchor = { x: 0, y: 0, z: 0, dirX: 1, dirY: 0, dirZ: 0 };
  const end: Point3 = { x: 0, y: 0, z: 0 };
  const samples = new Float32Array(MAX_SAMPLES);
  const smokes: SmokeView[] = [];
  const stats: BeamStats = { beams: 0, pieces: 0, smokeGlows: 0, lights: 0, spots: 0 };

  /** Can the local eye see (x, y, z) of `s`'s beam? A friend's always shows. */
  const seen = (ctx: ClientContext, s: KnownSoldier | undefined, x: number, y: number, z: number): boolean => {
    const vis = ctx.visibility;
    if (!vis.enabled || !s) return true;
    const me = ownSoldier(ctx.sim, ctx.localId);
    if (!me || friendly(ctx.sim.state, me, s)) return true;
    return vis.canSee(x, y, z);
  };

  /** Where stretch `i` of beam `b` starts and ends as drawn (the first from the drawn muzzle, the last eased). */
  const ends = (ctx: ClientContext, b: ShownBeam, i: number, alpha: number, a: Point3, e: Point3): void => {
    const s = b.stretches[i]!;
    const soldier = ctx.sim.soldier(b.soldierId);
    if (i === 0 && soldier?.alive) beamStart(ctx.sim.map, soldier, b.item, at, a);
    else {
      a.x = s.x0;
      a.y = s.y0;
      a.z = s.z0;
    }
    if (i === b.count - 1) drawnEnd(b, alpha, e);
    else {
      e.x = s.x1;
      e.y = s.y1;
      e.z = s.z1;
    }
  };

  /** What a restart, or a new round, takes (client/round-clean.ts): the beams shown, the burns cooling on what they struck, the vents' heat. */
  const clear = (): void => {
    views.clear();
    burns.clear();
    vents.clear();
  };
  return {
    name: "beams",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        // (A beam from a mount whose item has no beam's look — a coil's bolt: lightning draws it — is not its
        // owner's beam: the views are kept by soldier.)
        ev.on("beam", (e) => {
          if (e.mountId === undefined || lookOf(e.item, e.mode)?.beam) views.onBeam(e, ctx.sim.state.tick);
        }),
        // A beam weapon locking: its vent's steam (a look with a beam; the effects steam every overheat off the barrel).
        ev.on("overheat", (e) => {
          if (e.locked && lookOf(e.item)?.beam) vents.start(e.soldierId, e.item);
        }),
        ev.on("leave", (e) => {
          views.forget(e.soldierId);
          burns.forget(e.soldierId);
          vents.forget(e.soldierId);
        }),
        ev.on("reset", clear),
      );
      registerDebug("beams", {
        stats: () => ({ ...stats, shown: views.size }),
        /** Soldier `id`'s beam as shown (null: none). */
        beam: (id: number) => {
          const b = views.of(id);
          return b ? { item: b.item, tick: b.tick, on: b.on, off: b.off, stretches: b.stretches.slice(0, b.count).map((s) => ({ ...s })) } : null;
        },
      });
    },
    update(ctx, frame) {
      views.update(ctx.sim.state.tick, frame.dt);
      burns.update(frame.dt, ctx.lit);
      if (frame.dt <= 0) return;
      vents.update(ctx.lit, ctx.glow, frame.dt, (id) => ctx.sim.soldier(id), (s, x, y, z) => !seen(ctx, s, x, y, z));
      const src = { x: 0, y: 0, z: 0 };
      for (const b of views.all()) {
        if (b.off > 0 || !b.look || b.count === 0) continue;
        const last = b.stretches[b.count - 1]!;
        if (last.end === "portal" || last.end === "range") continue;
        ends(ctx, b, b.count - 1, frame.alpha, src, end);
        const soldier = ctx.sim.soldier(b.soldierId);
        const hidden = !seen(ctx, soldier, end.x, end.y, end.z);
        burns.burn(ctx.sim.map, ctx.lit, ctx.glow, b.soldierId, b.look, end.x, end.y, end.z, last.nx, last.ny, last.nz, last.surface, frame.dt, hidden);
      }
    },
    draw(ctx, frame, out) {
      stats.beams = stats.pieces = stats.smokeGlows = stats.lights = 0;
      smokes.length = 0;
      let smokesMade = false;
      const a: Point3 = { x: 0, y: 0, z: 0 };
      const e: Point3 = { x: 0, y: 0, z: 0 };
      const air = airGlow(ctx.weather.mix.mist, ctx.weather.dust);
      for (const b of views.all()) {
        const k = shownShare(b);
        if (k <= 0 || !b.look || b.count === 0) continue;
        const soldier = ctx.sim.soldier(b.soldierId);
        stats.beams++;
        const look = b.look;
        const flare = b.off > 0 ? 0 : Math.max(0, 1 - b.on / FLARE);
        const t = frame.time;
        for (let i = 0; i < b.count; i++) {
          ends(ctx, b, i, frame.alpha, a, e);
          const s = b.stretches[i]!;
          if (!smokesMade) {
            for (const c of ctx.sim.world.sightBlockers()) {
              const d = smokeDisc(c);
              if (d) smokes.push(d);
            }
            smokesMade = true;
          }
          stats.pieces += drawStretch(ctx, soldier, look, a, e, k, air, t + b.soldierId * 0.37, seen);
          stats.smokeGlows += smokeGlow(ctx.glow, smokes, samples, look, a, e, k);
          if (i === 0 && seen(ctx, soldier, a.x, a.y, a.z)) muzzleGlow(ctx, look, a, k, flare, t);
          const struck = s.end !== "portal" && s.end !== "range";
          if (struck && seen(ctx, soldier, e.x, e.y, e.z)) splashGlow(ctx.glow, ctx.lit, look, e, s.nx, s.ny, k, t, s.end === "body");
          stats.lights += beamLights(out.lights, look, a, e, s.nx, s.ny, k, struck, t);
        }
      }
      stats.spots = burns.draw(ctx.lit, ctx.glow, (x, y, z) => (ctx.visibility.enabled ? ctx.visibility.canSee(x, y, z) : true));
      const cooling = burns.hottestCooling();
      if (cooling) {
        const c = cooling.heat;
        out.lights.add({ x: cooling.x + cooling.nx * 0.12, y: cooling.y + cooling.ny * 0.12, z: cooling.z, color: [2.2 * c * c, 0.7 * c * c * c, 0.08 * c], radius: 1.6, shadows: false, priority: 1 });
        stats.lights++;
      }
      for (const s of burns.stamps) out.decals.push(s);
      burns.stamps.length = 0;
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      views.clear();
      burns.clear();
      vents.clear();
    },
  };
}

type Seen = (ctx: ClientContext, s: KnownSoldier | undefined, x: number, y: number, z: number) => boolean;

/**
 * A stretch of beam from a to e: its core and its glow in pieces of at most PIECE m (the fog of war judges each at its
 * middle), thicker in mist and dust (`air`). `k`: how much of it shows (collapsing). Returns the pieces drawn.
 */
function drawStretch(ctx: ClientContext, s: KnownSoldier | undefined, look: BeamLook, a: Point3, e: Point3, k: number, air: number, t: number, seen: Seen): number {
  const dx = e.x - a.x;
  const dy = e.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return 0;
  const ux = dx / len;
  const uy = dy / len;
  const n = Math.max(1, Math.ceil(len / PIECE));
  const piece = len / n;
  // A beam that flickers a little, and collapses to a thread as it goes off.
  const flicker = 0.92 + 0.08 * Math.sin(t * 91) * Math.sin(t * 37);
  const width = look.width * (0.35 + 0.65 * k);
  const glow = look.glow * (0.6 + 0.4 * k) * (1 + air * 0.4);
  let drawn = 0;
  for (let j = 0; j < n; j++) {
    const t1 = (j + 1) / n;
    const mid = (j + 0.5) / n;
    const hx = a.x + dx * t1;
    const hy = a.y + dy * t1;
    const z = a.z + (e.z - a.z) * mid;
    if (!seen(ctx, s, a.x + dx * mid, a.y + dy * mid, z)) continue;
    const seed = (j * 0.618) % 1;
    ctx.glow.emit({ x: hx, y: hy, z, size: glow, color: look.color, alpha: k * flicker * (1 + air * 0.3), kind: GLOW_KIND.Beam, dirX: ux, dirY: uy, stretch: piece, seed });
    ctx.lit.emit({ x: hx, y: hy, z, size: width, color: look.core, alpha: Math.min(1, k * 1.1), kind: LIT_KIND.Beam, dirX: ux, dirY: uy, stretch: piece, seed });
    if (air > 0.02) ctx.glow.emit({ x: hx, y: hy, z, size: glow * 3, color: look.color, alpha: k * air * look.scatter * 0.14, kind: GLOW_KIND.Beam, dirX: ux, dirY: uy, stretch: piece, seed });
    drawn++;
  }
  return drawn;
}

/** Where the beam crosses smoke, a soft glow thickening it (every other sample). Returns how many. */
function smokeGlow(glow: Particles, smokes: readonly SmokeView[], samples: Float32Array, look: BeamLook, a: Point3, e: Point3, k: number): number {
  if (smokes.length === 0) return 0;
  const n = smokeAlong(smokes, a.x, a.y, e.x, e.y, (a.z + e.z) / 2, samples);
  let drawn = 0;
  for (let i = 1; i < n - 1; i += 2) {
    const d = samples[i]!;
    if (d < 0.03) continue;
    const t = i / (n - 1);
    const c = look.color;
    const g = Math.min(1.4, d) * look.scatter * k;
    glow.emit({ x: a.x + (e.x - a.x) * t, y: a.y + (e.y - a.y) * t, z: a.z + (e.z - a.z) * t, size: 0.26 + 0.22 * Math.min(1, d), color: [c[0] * 0.55 * g, c[1] * 0.55 * g, c[2] * 0.55 * g], alpha: 1, kind: GLOW_KIND.Glow, seed: (i * 0.37) % 1 });
    drawn++;
  }
  return drawn;
}

/** The emitter at the muzzle: a glow of the beam's colour and a white-hot lens, flaring as the beam charges on. */
function muzzleGlow(ctx: ClientContext, look: BeamLook, m: Point3, k: number, flare: number, t: number): void {
  const pulse = 0.85 + 0.15 * Math.sin(t * 57);
  const size = look.muzzle * (1 + flare * 1.8) * pulse;
  ctx.glow.emit({ x: m.x, y: m.y, z: m.z, size, color: scale(look.color, 1.6 + flare * 2), alpha: k, kind: GLOW_KIND.Glow, seed: 0.3 });
  ctx.lit.emit({ x: m.x, y: m.y, z: m.z, size: look.muzzle * 0.34 * (1 + flare), color: look.core, alpha: k, kind: LIT_KIND.Core, seed: 0.7 });
}

/** Where it strikes: a splash of its colour (wider on a face), a white-hot point. */
function splashGlow(glow: Particles, lit: Particles, look: BeamLook, e: Point3, nx: number, ny: number, k: number, t: number, body: boolean): void {
  const flick = 0.8 + 0.2 * Math.sin(t * 73 + 1.3) * Math.sin(t * 29);
  const x = e.x + nx * 0.03;
  const y = e.y + ny * 0.03;
  glow.emit({ x, y, z: e.z, size: (body ? 0.16 : 0.24) * flick, color: scale(look.splash, 0.7), alpha: k, kind: GLOW_KIND.Glow, seed: 0.5 });
  lit.emit({ x, y, z: e.z, size: 0.03 * flick, color: look.core, alpha: k, kind: LIT_KIND.Core, seed: 0.1 });
}

/** A beam longer than this (m) is lit by two line lights, each shadowed from its own middle. */
const SPLIT_LIGHT = 14;

/**
 * The beam's light: a line light along it (render/glsl/common.ts `lightFrom`: every point lit from the nearest point
 * of the beam, shadowed from its middle — two halves for a long beam), and a brighter, flickering one where it
 * strikes. Returns how many.
 */
function beamLights(out: LightList, look: BeamLook, a: Point3, e: Point3, nx: number, ny: number, k: number, struck: boolean, t: number): number {
  const len = Math.hypot(e.x - a.x, e.y - a.y);
  const n = len > SPLIT_LIGHT ? 2 : 1;
  const flick = 0.9 + 0.1 * Math.sin(t * 43);
  const color = scale(look.light, k * flick);
  for (let i = 0; i < n; i++) {
    const f0 = i / n;
    const f1 = (i + 1) / n;
    const x0 = a.x + (e.x - a.x) * f0;
    const y0 = a.y + (e.y - a.y) * f0;
    const z0 = a.z + (e.z - a.z) * f0;
    const hx = ((e.x - a.x) * (f1 - f0)) / 2;
    const hy = ((e.y - a.y) * (f1 - f0)) / 2;
    const hz = ((e.z - a.z) * (f1 - f0)) / 2;
    out.add({ x: x0 + hx, y: y0 + hy, z: z0 + hz, line: { x: hx, y: hy, z: hz }, color, radius: look.reach, falloff: look.falloff, shadows: true, priority: PRIORITY });
  }
  if (!struck) return n;
  const s = 0.8 + 0.2 * Math.sin(t * 67) * Math.sin(t * 23);
  out.add({ x: e.x + nx * 0.18, y: e.y + ny * 0.18, z: e.z, color: scale(look.splash, k * s), radius: look.splashReach, falloff: look.falloff, shadows: true, priority: PRIORITY });
  return n + 1;
}

const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
