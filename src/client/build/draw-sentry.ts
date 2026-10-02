/**
 * How a `sentry` work is drawn (sim/build/work-sentry.ts: a gun that thinks for itself): everything that makes it
 * look alive is here — the building's renderer draws what stands (client/renderers/building.ts).
 *
 *  - **Its head** (the look's `head`: client/looks/buildings/types.ts): its gun's model — in the mode the gun is in:
 *    a second barrel — on the building's pivot, turned where the sim's mount points, blended between ticks
 *    (client/mounts.ts), with what each fitted module adds. It goes up last (the site's last share), throws its own
 *    shadow as it turns, kicks back with every round (the barrel on its cradle, the head a little with it), hangs
 *    when it is dead (no power) and sags and shudders when it is hurt.
 *  - **Its aim laser**: a thin red line from its emitter along the gun to the first wall or to its target — a
 *    tripwire's light (client/renderers/mine-beam.ts): faint by day, bright at night, caught by smoke and mist.
 *  - **Its spotlight** (the module): a shadowed cone along the gun, its lens burning (the model's `light`) and its
 *    glare.
 *  - **Its pilot light** (a gun whose item look pours a stream: a flame sentry's nozzle): a small flame at the
 *    nozzle's mouth while it has fuel and is not pouring, a faint warm light by night — the stream itself is the
 *    stream system's (client/systems/stream-fx.ts), from the same nozzle.
 *  - **Its lamps**: on the head, what it is doing — green at rest, amber as it reacts or holds on a lost target,
 *    red on a target, a slow red blink when its belt is empty —; on the control box, alive or not.
 *  - **Hurt**, sparks now and then out of the head.
 *
 * Its muzzle flash, tracers and brass are the gun's own item look's, as any gun's (client/systems/effects-guns.ts:
 * a mount's muzzle and port are found on the building). An enemy's is drawn while the building is.
 */
import { Rng } from "../../core/rng";
import { BUILDING } from "../../sim/build/building";
import type { SentryState } from "../../sim/build/sentry-brain";
import { SENTRY, type SentryWork } from "../../sim/build/sentry-types";
import type { BuildingEntity } from "../../sim/build/types";
import { spotOf } from "../../sim/build/work-sentry";
import { mountIndexOf } from "../../sim/build/works";
import { traceLine } from "../../sim/hitscan";
import type { LightInput } from "../frame-builder";
import { itemAnchors, lookOf } from "../looks";
import type { HeadLook } from "../looks/buildings/types";
import { itemModelRow } from "../looks/model-items";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelAt, modelRow } from "../looks/models";
import { teamLook } from "../looks/team-looks";
import { mountAt, mountFrame, type Crewed } from "../mounts";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { laserBeam } from "../renderers/mine-beam";
import { drawShadow, NO_PAINT, RING } from "../rig/draw";
import { DRAW_SCALE } from "../rig/space";
import { darkness } from "../sky";
import { fireFlicker } from "../systems/area-fire";
import { budgeted, TIER } from "../systems/effects-core";
import { SPARK, scale } from "../systems/effects-palette";
import { planLine } from "./ghost";
import type { ClientContext } from "../system";
import type { WorkDrawer } from "./view";

/** The head's draw order: just over what it stands on (client/renderers/building.ts BUILDING_ORDER.body, 4.85). */
const HEAD_ORDER = 4.87;
/** A round's kick: how fast it comes home (1/s). An alert's flash of the lamp: how fast it dies (1/s). */
const SETTLE = { kick: 15, alert: 3.5 } as const;
/** Hurt: how far the head sags at its end (rad), how far it leans, how hard it shudders (rad) and how fast (rad/s); sparks a second at its end, and from what hurt. */
const HURT = { sag: 0.16, lean: 0.11, shudder: 0.012, rate: 23, sparks: 2.6, from: 0.3 } as const;
/** How charred a sentry at the end of its hit points is drawn (as the building under it: client/renderers/building.ts WORN). */
const SCORCH = 0.62;
/** The paint of a head of no team. */
const NO_TEAM = [0.42, 0.42, 0.4] as const;
/** The status lamp: its colours (HDR) by what the sentry is doing, its size (m), a blink's rate (1/s). */
const LAMP = {
  rest: [0.25, 2.2, 0.5],
  wary: [2.6, 1.4, 0.15],
  on: [3.4, 0.25, 0.12],
  size: 0.03,
  halo: 0.13,
  blink: 1.6,
} as const;
/** The spotlight: its share of its power while the sun is up, its light's priority and falloff; its glare's core and halo. */
const SPOT = { day: 0.16, priority: 3, falloff: 0.006, core: 0.34, coreAlpha: 0.75, haloAlpha: 0.09 } as const;
/** A plan's arc: its edges bright this far (m), its far end as this many lines. */
const PLAN = { near: 4, sides: 14, width: 0.02 } as const;

type Rgb = [number, number, number];
type ConeLight = LightInput & { color: Rgb; cone: { x: number; y: number; inner: number; outer: number } };

interface Show {
  /** The head's uExtra (parts, livery, scorch) and its animation (action, light, spin, heat); the modules' own. */
  readonly extra: Float32Array;
  readonly anim: [number, number, number, number];
  readonly lit: [number, number, number, number];
  readonly shadow: Float32Array;
  /** A round's kick, 1 just fired .. 0 home; an alert's flash, the same. */
  kick: number;
  alert: number;
  /** Sparks owed (hurt). */
  owed: number;
  spot: ConeLight | null;
  pilot: (LightInput & { color: Rgb }) | null;
}

const head = placeOf();
const mf = mountFrame();
const glow: FrameParticle = { x: 0, y: 0, z: 0, size: 1, color: [1, 1, 1], alpha: 1, kind: GLOW_KIND.Glow };
const tint: Rgb = [1, 1, 1];
const flameTint: Rgb = [1, 1, 1];
const flame: FrameParticle = { x: 0, y: 0, z: 0, size: 1, color: flameTint, alpha: 0.95, kind: LIT_KIND.Fire, seed: 0 };
/** A nozzle's pilot light shows once its last pulse is this old (s): while it pours, the stream is at its mouth. */
const PILOT_AFTER = 0.12;

export function sentryDrawer(): WorkDrawer<SentryWork> {
  const shows = new Map<number, Show>();
  const rng = new Rng(0x5e17a9);
  const offs: (() => void)[] = [];
  const showOf = (id: number): Show => {
    let s = shows.get(id);
    if (!s) {
      s = { extra: new Float32Array(12), anim: [0, 0, 0, 0], lit: [0, 0, 0, 0], shadow: new Float32Array(64), kick: 0, alert: 0, owed: 0, spot: null, pilot: null };
      shows.set(id, s);
    }
    return s;
  };

  /** A glow of `color` × `k` at (x, y, z). */
  const light = (ctx: ClientContext, x: number, y: number, z: number, size: number, color: readonly number[], k: number, alpha = 1): void => {
    tint[0] = color[0]! * k;
    tint[1] = color[1]! * k;
    tint[2] = color[2]! * k;
    glow.color = tint;
    glow.x = x;
    glow.y = y;
    glow.z = z;
    glow.size = size;
    glow.alpha = alpha;
    ctx.glow.emit(glow);
  };

  return {
    kind: "sentry",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        // Each round kicks its gun back on its cradle.
        ev.on("shot", (e) => {
          if (e.mountId === undefined) return;
          if (ctx.sim.world.get(e.mountId)?.kind === BUILDING.id) showOf(e.mountId).kick = 1;
        }),
        ev.on("building", (e) => {
          if (e.what === "alert") showOf(e.entityId).alert = 1;
        }),
      );
    },
    update(_ctx, frame) {
      const dt = Math.min(frame.dt, 0.1);
      const kick = Math.exp(-SETTLE.kick * dt);
      const alert = Math.exp(-SETTLE.alert * dt);
      for (const s of shows.values()) {
        s.kick = s.kick < 0.005 ? 0 : s.kick * kick;
        s.alert = s.alert < 0.005 ? 0 : s.alert * alert;
      }
    },
    pose(_ctx, frame, v, _work, state, anim) {
      // The control box's lamp: steady while it works, a slow blink while its belt is empty, dark when it is dead.
      const st = state as SentryState;
      anim[1] = !v.whole || !st.live ? 0 : st.dry ? (Math.sin(frame.time * Math.PI * 2 * LAMP.blink) > 0 ? 1 : 0.05) : 0.7;
    },
    draw(ctx, frame, v, work, state, out, cam) {
      const look = v.look.head;
      const index = mountIndexOf(v.def, v.def.works.indexOf(work));
      const m = v.e.mounts[index];
      if (!look || !m) return;
      const from = look.from;
      if (!v.whole && v.e.progress < from) return;
      const st = state as SentryState;
      const s = showOf(v.e.id);
      const live = v.whole && st.live;
      mountAt(v.e as BuildingEntity as Crewed, index, frame.interp, frame.alpha, mf);
      const yaw = mf.yaw;
      const c = Math.cos(yaw);
      const n = Math.sin(yaw);
      // The head: its gun's model in the gun's mode, its parts as they go up, its side's paint, its char.
      const row = itemModelRow(m.item.def, m.item.mode);
      const ex = s.extra;
      ex[6] = v.whole ? 0 : Math.max(1, Math.ceil((modelAt(row)?.parts.length ?? 1) * ((v.e.progress - from) / Math.max(1e-6, 1 - from))));
      const paint = teamLook(ctx.sim.state, v.e.team)?.color ?? NO_TEAM;
      ex[8] = paint[0];
      ex[9] = paint[1];
      ex[10] = paint[2];
      ex[11] = v.hurt * SCORCH;
      const shudder = v.hurt > 0 && live ? Math.sin(frame.time * HURT.rate + v.e.id) * Math.sin(frame.time * 7.3) * HURT.shudder * v.hurt : 0;
      const back = s.kick * look.kick;
      head.x = mf.x - c * back;
      head.y = mf.y - n * back;
      head.z = look.z;
      head.yaw = yaw;
      head.pitch = -(v.whole && !st.live ? look.droop : 0) - v.hurt * HURT.sag + shudder;
      head.roll = v.hurt * HURT.lean + shudder * 0.6;
      head.scale = 1;
      head.anim2 = ex;
      head.baseX = v.x;
      head.baseY = v.y;
      head.floor = 0;
      head.shadow = 0;
      s.anim[0] = s.kick;
      head.anim = s.anim;
      drawModel(out, cam, row, head, HEAD_ORDER);
      // What each fitted module adds; the spotlight's lens burns while it is on.
      const spot = live ? spotOf(work, st.mods) : null;
      const dark = darkness(ctx.settings.timeOfDay);
      s.lit[1] = spot ? 0.35 + 0.65 * dark : 0;
      head.anim = s.lit;
      for (let i = 0; i < st.mods && i < look.modules.length; i++) {
        const model = look.modules[i];
        if (model) drawModel(out, cam, modelRow(model), head, HEAD_ORDER + 0.01);
      }
      shadowOf(out, cam, look, s, mf.x, mf.y, c, n);
      if (!v.whole) return;
      /** A point of the head's frame in the world. */
      const wx = (p: { x: number; y: number }): number => mf.x + c * p.x - n * p.y;
      const wy = (p: { x: number; y: number }): number => mf.y + n * p.x + c * p.y;
      // Its status lamp.
      if (live) {
        const on = st.mode === SENTRY.track;
        const colour = st.dry ? LAMP.on : on ? LAMP.on : st.mode === SENTRY.rest ? LAMP.rest : LAMP.wary;
        const blink = st.dry ? (Math.sin(frame.time * Math.PI * 2 * LAMP.blink) > 0 ? 1 : 0.08) : 1;
        const k = blink * (0.6 + 0.4 * dark) * (1 + 1.6 * s.alert);
        light(ctx, wx(look.lamp), wy(look.lamp), look.z + look.lamp.z, LAMP.size * (1 + s.alert), colour, k);
        light(ctx, wx(look.lamp), wy(look.lamp), look.z + look.lamp.z, LAMP.halo, colour, k * (0.08 + 0.22 * dark));
      }
      // Its aim laser, to the first wall — or as far as its target.
      if (live && look.laser) {
        const z = look.z + look.laser.at.z;
        const x0 = wx(look.laser.at);
        const y0 = wy(look.laser.at);
        const reach = work.sense.kind === "eye" ? work.sense.range : m.aimDist;
        const wall = traceLine(ctx.sim.map, x0, y0, z, c, n, 0, reach);
        let len = wall ? wall.t : reach;
        if (st.mode !== SENTRY.rest && st.mode !== SENTRY.lost) len = Math.min(len, Math.max(0.3, Math.hypot(st.tx - x0, st.ty - y0) - Math.max(0, st.tr)));
        if (len > 0.1) laserBeam(ctx, x0, y0, c, n, len, z, look.laser.beam, frame.time, v.e.id);
      }
      // Its spotlight: the cone the dark rule reads, its glare, its shaft in the night air.
      if (spot && look.spot) {
        const x = wx(look.spot.at);
        const y = wy(look.spot.at);
        const z = look.z + look.spot.at.z;
        const l = (s.spot ??= { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: spot.radius, cone: { x: 1, y: 0, inner: Math.cos(spot.inner), outer: Math.cos(spot.outer) }, shadows: true, priority: SPOT.priority, falloff: SPOT.falloff });
        const k = spot.power * (SPOT.day + (1 - SPOT.day) * dark);
        l.x = x;
        l.y = y;
        l.z = z;
        l.color[0] = spot.color[0] * k;
        l.color[1] = spot.color[1] * k;
        l.color[2] = spot.color[2] * k;
        l.cone.x = c;
        l.cone.y = n;
        out.lights.add(l);
        const night = 0.3 + 0.7 * dark;
        light(ctx, x, y, z, look.spot.glare * SPOT.core, spot.color, night * SPOT.coreAlpha);
        light(ctx, x, y, z, look.spot.glare, spot.color, night * SPOT.haloAlpha);
      }
      // Its pilot light, at its nozzle's mouth.
      const pilot = live ? lookOf(m.item.def)?.stream?.pilot : undefined;
      if (pilot && m.item.mag > 0 && m.sinceShot > PILOT_AFTER) {
        const reach = (itemAnchors(m.item.def)?.muzzle ?? 0) * DRAW_SCALE.xy;
        const x = mf.x + c * (reach - 0.02);
        const y = mf.y + n * (reach - 0.02);
        const fl = fireFlicker(frame.time * 2.2, v.e.id + 5);
        flame.x = x;
        flame.y = y;
        flame.z = mf.z + 0.012;
        flame.size = pilot.size * (0.85 + 0.3 * fl);
        flameTint[0] = pilot.color[0] * (0.85 + 0.3 * fl);
        flameTint[1] = pilot.color[1];
        flameTint[2] = pilot.color[2];
        flame.seed = (frame.time * 3.1) % 1;
        ctx.lit.emit(flame);
        light(ctx, x, y, mf.z + 0.02, pilot.size * 2.4, [0.9, 0.5, 0.35], 0.3 + 0.7 * dark);
        if (dark > 0.2) {
          const l = (s.pilot ??= { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: pilot.reach, shadows: false, priority: 1 });
          const k = dark * (0.75 + 0.25 * fl);
          l.x = x;
          l.y = y;
          l.z = mf.z + 0.06;
          l.color[0] = pilot.light[0] * k;
          l.color[1] = pilot.light[1] * k;
          l.color[2] = pilot.light[2] * k;
          out.lights.add(l);
        }
      }
      // Hurt: sparks out of the head, now and then.
      if (live && v.hurt > HURT.from) {
        s.owed += Math.min(frame.dt, 0.1) * HURT.sparks * v.hurt;
        if (s.owed >= 1) {
          s.owed = 0;
          const k = budgeted(ctx.glow, 5 + Math.floor(rng.range(0, 6)), TIER.Cosmetic);
          const sx = mf.x + c * rng.range(-0.25, 0.15);
          const sy = mf.y + n * rng.range(-0.25, 0.15);
          for (let i = 0; i < k; i++) {
            const a = rng.range(0, Math.PI * 2);
            const sp = rng.range(1, 4.5);
            ctx.glow.spawn({ x: sx, y: sy, z: look.z + 0.2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: rng.range(0.5, 3), life: rng.range(0.15, 0.45), size: rng.range(0.012, 0.024), color: scale(SPARK, rng.range(0.7, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 9.8, drag: 1.2 });
          }
          light(ctx, sx, sy, look.z + 0.22, 0.3, SPARK, 0.5);
        }
      }
    },
    plan(ctx, spot, work, color) {
      // The arc it would cover: its two edges, bright near it and faint to its range, and its far end.
      const arc = Math.min(work.mount.arc, Math.PI);
      const range = work.sense.kind === "eye" ? work.sense.range : 0;
      if (range <= 0) return;
      const at = (a: number, r: number): [number, number] => [spot.x + Math.cos(a) * r, spot.y + Math.sin(a) * r];
      if (arc < Math.PI) {
        for (const side of [-1, 1]) {
          const a = spot.angle + side * arc;
          const [nx, ny] = at(a, PLAN.near);
          const [fx, fy] = at(a, range);
          planLine(ctx.glow, spot.x, spot.y, nx, ny, color, 0.5, PLAN.width);
          planLine(ctx.glow, nx, ny, fx, fy, color, 0.16, PLAN.width);
        }
      }
      let [ax, ay] = at(spot.angle - arc, range);
      for (let i = 1; i <= PLAN.sides; i++) {
        const [bx, by] = at(spot.angle - arc + (2 * arc * i) / PLAN.sides, range);
        planLine(ctx.glow, ax, ay, bx, by, color, 0.14, PLAN.width);
        ax = bx;
        ay = by;
      }
    },
    forget(id) {
      shows.delete(id);
    },
    reset() {
      shows.clear();
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}

/** The head's sun shadow: its look's capsules, turned with it (`c`, `n`: its heading) on its pivot at (x, y). */
function shadowOf(out: Parameters<typeof drawShadow>[0], cam: Parameters<typeof drawShadow>[1], look: HeadLook, s: Show, x: number, y: number, c: number, n: number): void {
  const buf = s.shadow;
  let count = 0;
  for (const cap of look.shadow) {
    if (count >= 8) break;
    const k = count * 8;
    buf[k] = x + c * cap.a.x - n * cap.a.y;
    buf[k + 1] = y + n * cap.a.x + c * cap.a.y;
    buf[k + 2] = look.z + cap.a.z;
    buf[k + 3] = cap.r;
    buf[k + 4] = x + c * cap.b.x - n * cap.b.y;
    buf[k + 5] = y + n * cap.b.x + c * cap.b.y;
    buf[k + 6] = look.z + cap.b.z;
    buf[k + 7] = 0;
    count++;
  }
  if (count > 0) drawShadow(out, cam, buf, count, x, y, 0, 1, RING.None, NO_PAINT);
}
