/**
 * The `beacon` kind's renderer (sim/beacon/beacon.ts): Beacon's lanterns as their look says (BEACON_LOOKS, by their
 * definition) — on every spot of the map, dark ones standing as landmarks.
 *
 *  - **The beacon** (lit): its globe burns and its light is a real one in the world — an omni light at the globe,
 *    shadowed, so what stands in its pool throws a long shadow out of it. Warm while nobody holds the ring; toward the
 *    holder's team colour while one does; near white while it is contested (eased). A hot core and a soft halo at the
 *    globe; by night dust drifting through the light. Nothing is drawn round it: the pool is the ring.
 *  - **Striking**: it stutters on as a lamp that is switched on does, and shakes a little dust off.
 *  - **Going out**: it flickers and dies, a wisp of smoke out of its cap.
 *  - **The next** (announced): its globe warms, a dim glow growing over the warning, and a faint pool at its feet —
 *    the mark of where the light rises next.
 *
 * Its sim time is the sim's (`since`: when it lit, went out, was announced); its flicker a hash of time and id (no
 * dice of the sim's), so every client draws the same.
 */
import { Rng } from "../../core/rng";
import { beaconOf } from "../../sim/beacon/state";
import { BEACON } from "../../sim/beacon/beacon";
import { LANTERN, RING, type BeaconEntity } from "../../sim/beacon/types";
import type { Known } from "../../sim/known";
import { BEACON_LOOKS, type BeaconLook } from "../looks/beacon/looks";
import { GLOBE } from "../looks/beacon/models";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { teamRing } from "../looks/team-looks";
import type { DrawLists, LightInput } from "../frame-builder";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { darkness } from "../sky";
import { budgeted, TIER } from "../systems/effects-core";
import type { ClientContext, FrameInfo } from "../system";
import type { EntityRenderer, RendererFactory } from "./types";

type Rgb = [number, number, number];

/** Drawn as a thing on the floor (before the bodies). */
const ORDER_LANTERN = 3;

/** What it keeps of one lantern between frames. */
interface Kept {
  light: LightInput & { color: Rgb };
  pool: LightInput & { color: Rgb };
  /** Its light's colour now (eased toward the ring's), and whether it was lit last frame. */
  tint: Rgb;
  wasLit: boolean;
  /** The sim time it went out (−1: it has not, since it was last lit). */
  outAt: number;
  /** Seconds of dust owed to it. */
  owed: number;
  /** It has shaken its dust off for the lighting at this sim time. */
  struck: number;
}

const hash = (n: number): number => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** How brightly a lit lantern burns `age` s after it lit: stuttering on, then full. */
function strikeGlow(look: BeaconLook, age: number, id: number): number {
  if (age >= look.strike) return 1;
  const k = Math.max(0, age / look.strike);
  return hash(Math.floor(age * look.stutter) + id * 7.3) < 0.45 ? 0.08 + 0.2 * k : 0.35 + 0.65 * k;
}

/** How brightly a lantern that went out `age` s ago still burns: a dying flicker, then nothing. */
function dieGlow(look: BeaconLook, age: number, id: number): number {
  if (age >= look.die || age < 0) return 0;
  const k = 1 - age / look.die;
  return k * k * (hash(Math.floor(age * look.stutter) + id * 3.1) < 0.4 ? 0.25 : 1);
}

/** The light's colour for the ring as it stands: warm, toward the holder's team, or near white contested. */
function targetTint(ctx: ClientContext, look: BeaconLook, out: Rgb): Rgb {
  const st = beaconOf(ctx.sim.state);
  out[0] = look.warm[0];
  out[1] = look.warm[1];
  out[2] = look.warm[2];
  if (!st) return out;
  if (st.ring === RING.Contested) {
    out[0] = look.contested[0];
    out[1] = look.contested[1];
    out[2] = look.contested[2];
  } else if (st.ring === RING.Held) {
    const ring = teamRing(ctx.sim.state, st.holder);
    if (ring) {
      const top = Math.max(ring[0], ring[1], ring[2]) + look.pale;
      for (let i = 0; i < 3; i++) out[i] = look.warm[i]! * (1 - look.tint) + ((ring[i]! + look.pale) / top) * look.tint;
    }
  }
  return out;
}

export function beaconRenderer(): EntityRenderer<Known<BeaconEntity>> {
  const kept = new Map<number, Kept>();
  const place = placeOf();
  const anim: [number, number, number, number] = [0, 0, 0, 0];
  place.anim = anim;
  const glare: FrameParticle = { x: 0, y: 0, z: 0, size: 1, color: [1, 1, 1], alpha: 1, kind: GLOW_KIND.Glow };
  const want: Rgb = [1, 1, 1];
  const rng = new Rng(0xbea6);

  const keep = (e: Known<BeaconEntity>, look: BeaconLook): Kept => {
    let k = kept.get(e.id);
    if (!k) {
      k = {
        light: { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: look.light.radius, shadows: true, priority: look.light.priority, falloff: look.light.falloff },
        pool: { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: look.next.radius, shadows: false, priority: 1 },
        tint: [look.warm[0], look.warm[1], look.warm[2]],
        wasLit: e.state === LANTERN.Lit,
        outAt: -1,
        owed: 0,
        struck: e.state === LANTERN.Lit ? e.since : -1,
      };
      kept.set(e.id, k);
    }
    return k;
  };

  /** A puff of dust shaken off the lantern as it strikes (lit particles: they show only where light falls). */
  const shake = (ctx: ClientContext, x: number, y: number, z: number): void => {
    const n = budgeted(ctx.lit, 10, TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const life = rng.range(0.9, 1.8);
      ctx.lit.spawn({ x: x + Math.cos(a) * 0.12, y: y + Math.sin(a) * 0.12, z, vx: Math.cos(a) * rng.range(0.1, 0.45), vy: Math.sin(a) * rng.range(0.1, 0.45), vz: rng.range(-0.3, 0.15), life, size: rng.range(0.014, 0.03), color: [0.9, 0.84, 0.72], alpha: 0.7, drag: 1.2, gravity: 0.6, kind: LIT_KIND.Dust, fadeIn: 0.05, fadeOut: life * 0.5 });
    }
  };

  /** A wisp of smoke out of the cap as it dies. */
  const wisp = (ctx: ClientContext, x: number, y: number, z: number): void => {
    const n = budgeted(ctx.lit, 3, TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const life = rng.range(1.4, 2.4);
      ctx.lit.spawn({ x, y, z: z + 0.3, vx: rng.range(-0.05, 0.05), vy: rng.range(-0.05, 0.05), vz: rng.range(0.25, 0.45), life, size: rng.range(0.06, 0.1), sizeEnd: rng.range(0.3, 0.45), color: [0.42, 0.4, 0.38], alpha: 0.32, drag: 0.6, kind: LIT_KIND.Puff, fadeIn: 0.15, fadeOut: life * 0.6 });
    }
  };

  /** Dust drifting through the light at night: lit particles in its pool, bright only where it shines. */
  const motes = (ctx: ClientContext, frame: FrameInfo, k: Kept, look: BeaconLook, x: number, y: number, dark: number, glow: number): void => {
    k.owed += Math.min(frame.dt, 0.1) * look.motes.rate * dark * glow;
    const make = budgeted(ctx.lit, Math.floor(k.owed), TIER.Cosmetic);
    k.owed -= Math.floor(k.owed);
    for (let i = 0; i < make; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.range(0, 1)) * look.motes.reach;
      const life = rng.range(look.motes.life[0], look.motes.life[1]);
      ctx.lit.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: rng.range(0.3, GLOBE.z + 0.4), vx: rng.range(-0.08, 0.08), vy: rng.range(-0.08, 0.08), vz: rng.range(-0.03, 0.06), life, size: rng.range(0.012, 0.026), color: [0.95, 0.88, 0.74], alpha: 0.55, drag: 0.3, kind: LIT_KIND.Dust, fadeIn: life * 0.25, fadeOut: life * 0.35 });
    }
  };

  return {
    kind: BEACON.id,
    // Known to everyone wherever it stands (sim/interest/kinds.ts): always drawn.
    visible: () => true,
    draw(ctx, frame, e, pose, out, cam) {
      const look = BEACON_LOOKS[e.def];
      if (!look) return;
      const k = keep(e, look);
      const now = ctx.sim.state.time;
      const dark = darkness(ctx.settings.timeOfDay);
      const ground = ctx.sim.map.groundAt(pose.x, pose.y);
      const gz = ground + GLOBE.z;
      const lit = e.state === LANTERN.Lit;
      // Its turns: lit (dust shaken off once), gone out (a wisp, a dying flicker).
      if (lit && k.struck !== e.since) {
        k.struck = e.since;
        if (now - e.since < look.strike) shake(ctx, pose.x, pose.y, gz);
      }
      if (k.wasLit && !lit) {
        k.outAt = e.since;
        if (now - e.since < look.die) wisp(ctx, pose.x, pose.y, gz);
      }
      if (lit) k.outAt = -1;
      k.wasLit = lit;
      let glow = lit ? strikeGlow(look, now - e.since, e.id) : k.outAt >= 0 ? dieGlow(look, now - k.outAt, e.id) : 0;
      // Announced next: a dim glow warming over the warning.
      const st = beaconOf(ctx.sim.state);
      let warming = 0;
      if (e.state === LANTERN.Next) {
        const span = st && st.movesAt > e.since ? st.movesAt - e.since : st?.warn ?? 1;
        const t = Math.min(1, Math.max(0, (now - e.since) / Math.max(0.5, span)));
        warming = look.next.from + (look.next.to - look.next.from) * t;
      }
      // Its colour follows the ring's hands.
      targetTint(ctx, look, want);
      const ease = 1 - Math.exp(-look.ease * Math.min(frame.dt, 0.1));
      for (let i = 0; i < 3; i++) k.tint[i]! += (want[i]! - k.tint[i]!) * ease;
      // The model: the globe burns with the light (or glows dim as the next).
      anim[1] = Math.max(glow, warming) * (0.45 + 0.55 * dark + (1 - dark) * 0.2);
      place.x = pose.x;
      place.y = pose.y;
      place.z = ground;
      place.yaw = 0;
      place.pitch = 0;
      place.roll = 0;
      place.scale = 1;
      place.baseX = pose.x;
      place.baseY = pose.y;
      place.floor = ground;
      place.shadow = look.shadow;
      drawModel(out, cam, modelRow(look.model), place, ORDER_LANTERN);
      if (warming > 0) {
        // The faint pool at the next one's feet: unshadowed, small.
        const p = k.pool;
        const power = look.next.power * warming * (0.35 + 0.65 * dark);
        p.x = pose.x;
        p.y = pose.y;
        p.z = gz;
        p.color[0] = look.warm[0] * power;
        p.color[1] = look.warm[1] * power;
        p.color[2] = look.warm[2] * power;
        out.lights.add(p);
        glow = 0;
      }
      if (glow <= 0.004) return;
      // The light: from the globe, all round, shadowed.
      const l = k.light;
      const power = look.light.power * glow * (look.light.day + (1 - look.light.day) * dark);
      l.x = pose.x;
      l.y = pose.y;
      l.z = gz;
      l.color[0] = k.tint[0] * power;
      l.color[1] = k.tint[1] * power;
      l.color[2] = k.tint[2] * power;
      out.lights.add(l);
      // The glare: a hot core and a soft halo at the globe.
      const night = look.glare.day + (1 - look.glare.day) * dark;
      glare.color = k.tint;
      glare.x = pose.x;
      glare.y = pose.y;
      glare.z = gz;
      glare.size = look.glare.core;
      glare.alpha = glow * night * look.glare.coreAlpha;
      ctx.glow.emit(glare);
      glare.size = look.glare.halo;
      glare.alpha = glow * night * look.glare.haloAlpha;
      ctx.glow.emit(glare);
      if (dark > 0.05 && lit) motes(ctx, frame, k, look, pose.x, pose.y, dark, glow);
    },
    forget(id) {
      kept.delete(id);
    },
    reset() {
      kept.clear();
    },
    held: () => kept.size,
  };
}

/** Beacon's entity renderers (own list: edit freely). */
export const BEACON_RENDERERS: readonly RendererFactory[] = [beaconRenderer];
