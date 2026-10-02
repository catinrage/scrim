/**
 * Status effects on the bodies (P7d; their looks: client/looks/status-looks.ts
 * `body`): for every living soldier the local player sees (a friend always),
 * each status it carries shows as its look says —
 *
 * - fire: the body's clothes burning — one volume of flame round it (client/fire-volume.ts: a sheath of turbulent
 *   tongues, thicker over the shoulders and the back, gathering over the head; yellow-white low, orange, deep red
 *   tips under a crown of soot), trailing behind a body that runs and leaning on the wind; black smoke boiling off
 *   the top and left behind it, embers spiralling up, a glow for the bloom by night, and a flickering, shadowed light
 *   round it that flickers with the flames (the light spills even when the body is hidden, as a flashlight's does);
 * - drips: drops falling from the wound that land as blood on the floor
 *   (the effects' droplets: they stamp), and a trail of them behind a body
 *   on the move;
 * - haze: sickly wisps curling round the head and chest, a cough's puff out of
 *   the mouth now and then;
 * - a pulse: a soft green ring spreading from the feet and motes rising up the
 *   body (a heal over time);
 * - a shock (a taser's stun): blue-white arcs crackling over the torso, sparks
 *   spitting off it, a flickering light round it (client/systems/status-shock.ts);
 * - ice (a freeze grenade's: frozen, chilled): a shell of ice over the body, a
 *   crust of it round its feet, a frost sheen, its breath in white puffs
 *   (client/systems/status-ice.ts).
 *
 * And night vision switched on glows green at the lenses, a spark that reads
 * at play zoom by night. The rates scale with the status's amount; a body's
 * clocks are its own (a seeded RNG for the shapes: the sim never sees them).
 */
import { clamp01, type RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import { eyeHeight } from "../../sim/stance";
import { friendly } from "../../sim/teams/teams";
import { windAt, type WindNow } from "../../sim/weather";
import { FIRE_MODE, fireVolume, FireVolumes, solidsNear } from "../fire-volume";
import type { DrawLists, LightInput } from "../frame-builder";
import type { CameraView, ShockView } from "../../render/frame";
import type { Pose } from "../interpolate";
import { wornKit } from "../kit-worn";
import { statusLookOf, type BodyLook, type IceBody } from "../looks/status-looks";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { fireFlicker, fireSeen } from "./area-fire";
import { BLOOD } from "./effects-palette";
import { spawnEmber } from "./fire-embers";
import { shockArcs, shockLight, shockSparks } from "./status-shock";
import { breathe, drawIce, iceOn, type IceOn } from "./status-ice";
import { muzzleAnchor, type Anchor } from "../rig/anchors";
import type { KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** A body's own clocks: what is owed of each effect (fractions carry), its fire's light, where it was last frame. */
interface BodyFx {
  flames: number;
  smoke: number;
  drops: number;
  wisps: number;
  pulse: number;
  cough: number;
  /** Metres moved since its last trail drop. */
  trail: number;
  lastX: number;
  lastY: number;
  light: LightInput & { color: [number, number, number] };
  /** The fire's light this frame (0: none). */
  lit: number;
  // appended (Phase 4: the taser's stun, client/systems/status-shock.ts)
  /** Sparks owed off a shocked body; its current's light and how bright it is this frame (0: none). */
  sparks: number;
  zap: LightInput & { color: [number, number, number] };
  zapLit: number;
  // appended (the freeze grenade, client/systems/status-ice.ts)
  /** Puffs of breath owed (fractions carry). */
  breath: number;
}

/** A standing body's top (m) and how much lower crouched. */
const TOP = 1.75;
const CROUCH_DROP = 0.5;
/** A body's radius for the effects on it (m). */
const R = 0.24;
/** Smoke's albedo off a burning body, and gas's sickly haze. */
const SOOT: RGB = [0.07, 0.066, 0.062];
/** The fire light's priority (under a blast's, over a lamp's). */
const FIRE_PRIORITY = 3.5;
/**
 * A body's flames (the fire volume): how tall over its head at a full dose (m), how they trail a body that runs (m
 * per m of height per m/s) and lean on the wind, at most `maxLean`; their brightness, heat, soot and grain.
 */
/** Burning bodies whose flames are drawn at most a frame. */
const MAX_BODY_FIRES = 12;
const BODY_FIRE = { over: 0.62, trail: 0.2, wind: 0.08, maxLean: 0.9, bright: 2.3, heat: 0.8, soot: 0.3, grain: 4.6 } as const;

const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
const kit = [0, 0, 0, 0, 0];
const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
const body = fireVolume(FIRE_MODE.Body);
const ice: IceOn = { look: undefined as unknown as IceBody, amount: 0, crack: 0 };
const muzzle: Anchor = { x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 0 };

export function statusFxSystem(): ClientSystem {
  const bodies = new Map<number, BodyFx>();
  const rng = new Rng(0x57a7);
  const range = (a: number, b: number): number => rng.range(a, b);
  const fires = new FireVolumes(MAX_BODY_FIRES);
  /** Heat haze over each burning body (by id), reused frame after frame. */
  const hazes = new Map<number, ShockView>();
  const offs: (() => void)[] = [];
  let dark = 0;

  const fxOf = (s: KnownSoldier): BodyFx => {
    let b = bodies.get(s.id);
    if (!b) {
      b = {
        flames: 0,
        smoke: 0,
        drops: 0,
        wisps: 0,
        pulse: 0,
        cough: 1,
        trail: 0,
        lastX: s.x,
        lastY: s.y,
        light: { x: 0, y: 0, z: 1, color: [0, 0, 0], radius: 4, shadows: true, priority: FIRE_PRIORITY },
        lit: 0,
        sparks: 0,
        zap: { x: 0, y: 0, z: 1, color: [0, 0, 0], radius: 3, shadows: true, priority: 3 },
        zapLit: 0,
        breath: rng.range(0, 1),
      };
      bodies.set(s.id, b);
    }
    return b;
  };

  /** A point on the body at height z (within its radius, `spread` of it out). */
  const onBody = (x: number, y: number, spread: number): { x: number; y: number } => {
    const d = rng.disc(R * spread);
    return { x: x + d.x, y: y + d.y };
  };

  function fire(ctx: ClientContext, b: BodyFx, look: Extract<BodyLook, { kind: "fire" }>, a: number, x: number, y: number, top: number, dt: number, seen: boolean, id: number): void {
    // The light flickers with the flames (fireFlicker), and it spills whether the body shows or not.
    const t = ctx.sim.state.time;
    const flick = 0.62 + 0.38 * fireFlicker(t * 1.3, id + 101);
    b.lit = a * flick;
    b.light.x = x;
    b.light.y = y;
    // Well over the head: the pool it throws on the floor round the body, not a lamp that bleaches the body itself.
    b.light.z = top + 1.1;
    b.light.radius = look.reach;
    for (let i = 0; i < 3; i++) b.light.color[i] = look.light[i]! * b.lit;
    if (!seen) return;
    const lit = ctx.lit;
    windAt(ctx.sim.rules, t, wind);
    // Embers spiralling up off the burning clothes, and now and then a glowing lick for the bloom by night.
    b.flames += look.flames * a * dt;
    while (b.flames >= 1) {
      b.flames--;
      const ang = rng.range(0, Math.PI * 2);
      const r = R * rng.range(0.55, 1.05);
      const px = x + Math.cos(ang) * r;
      const py = y + Math.sin(ang) * r;
      const z = rng.range(0.6, top);
      if (dark > 0.2 && rng.chance(0.12)) ctx.glow.spawn({ x: px, y: py, z: z + 0.1, vz: rng.range(0.9, 1.8), life: rng.range(0.25, 0.4), size: rng.range(0.14, 0.24), sizeEnd: 0.34, color: [0.4 * dark, 0.15 * dark, 0.03 * dark], kind: GLOW_KIND.Flame, drag: 2.5, fadeIn: 0.02 });
      if (rng.chance(0.07)) spawnEmber(ctx.glow, range, px, py, z + 0.2, wind.x, wind.y, 1.8);
    }
    // Black smoke boiling off the top (left behind a body that runs).
    b.smoke += look.smoke * a * dt;
    while (b.smoke >= 1) {
      b.smoke--;
      const p = onBody(x, y, 0.6);
      lit.spawn({ x: p.x, y: p.y, z: top + rng.range(0.1, 0.45), vx: rng.range(-0.15, 0.15) + wind.x * 0.3, vy: rng.range(-0.15, 0.15) + wind.y * 0.3, vz: rng.range(0.6, 1.2), life: rng.range(1.4, 2.4), size: rng.range(0.18, 0.26), sizeEnd: rng.range(0.75, 1.1), color: SOOT, alpha: rng.range(0.45, 0.65), drag: 1.2, kind: LIT_KIND.Smoke, fadeIn: 0.15, fadeOut: 1.2 });
    }
  }

  /** The flames round a burning body (its fire volume) this frame: trailing it as it runs, leaning on the wind. */
  function flamesOn(ctx: ClientContext, out: DrawLists, cam: CameraView, s: KnownSoldier, look: Extract<BodyLook, { kind: "fire" }>, a: number, x: number, y: number, top: number): void {
    const t = ctx.sim.state.time;
    const fl = fireFlicker(t * 1.3, s.id + 101);
    windAt(ctx.sim.rules, t, wind);
    let lx = -s.vx * BODY_FIRE.trail + wind.x * BODY_FIRE.wind;
    let ly = -s.vy * BODY_FIRE.trail + wind.y * BODY_FIRE.wind;
    const lean = Math.hypot(lx, ly);
    if (lean > BODY_FIRE.maxLean) {
      lx *= BODY_FIRE.maxLean / lean;
      ly *= BODY_FIRE.maxLean / lean;
    }
    const H = BODY_FIRE.over * (0.55 + 0.45 * a) * (0.8 + 0.4 * fl);
    body.x = x;
    body.y = y;
    body.ground = ctx.sim.map.groundAt(x, y);
    body.seed = ((s.id * 0.6180339887) % 1 + 1) % 1;
    body.height = H;
    body.bright = BODY_FIRE.bright * (0.75 + 0.25 * a) * (0.85 + 0.3 * fl) * fireSeen(dark);
    body.heat = BODY_FIRE.heat;
    body.soot = BODY_FIRE.soot;
    body.leanX = lx;
    body.leanY = ly;
    body.grain = BODY_FIRE.grain;
    body.m0 = top;
    body.m1 = -Math.cos(s.aim);
    body.m2 = -Math.sin(s.aim);
    body.top = top + H + 0.35;
    body.bottom = 0.25;
    body.reach = 0.5 + 0.1 * body.top;
    body.steps = 14;
    body.walls = solidsNear(ctx.sim.map, x, y, 0.6 + Math.hypot(lx, ly) * body.top, body.ground);
    if (!fires.draw(out.entities, cam, body)) return;
    // A shimmer of heat over it.
    let haze = hazes.get(s.id);
    if (!haze) hazes.set(s.id, (haze = { x: 0, y: 0, radius: 0.7, width: 0, strength: 0, kind: 1 }));
    haze.x = x + lx * top;
    haze.y = y + ly * top;
    haze.strength = 0.35 * a;
    out.shocks.push(haze);
    void look;
  }

  function drips(ctx: ClientContext, b: BodyFx, look: Extract<BodyLook, { kind: "drips" }>, amount: number, x: number, y: number, moved: number, dt: number): void {
    const lit = ctx.lit;
    b.drops += look.drops * amount * dt;
    while (b.drops >= 1) {
      b.drops--;
      const p = onBody(x, y, 0.8);
      lit.spawn({ x: p.x, y: p.y, z: rng.range(0.75, 1.1), vx: rng.range(-0.1, 0.1), vy: rng.range(-0.1, 0.1), vz: rng.range(-0.3, 0.1), life: 2, size: rng.range(0.011, 0.018), color: BLOOD, gravity: 9.8, drag: 0.2, kind: LIT_KIND.Droplet, walls: true, stamp: true, fadeIn: 1e-4 });
    }
    // A trail behind a body on the move: a drop at its heels every `trail` m (more of them, the deeper the wound).
    b.trail += moved * (0.6 + 0.4 * amount);
    while (b.trail >= look.trail) {
      b.trail -= look.trail;
      const p = onBody(x, y, 0.5);
      lit.spawn({ x: p.x, y: p.y, z: 0.35, vz: -0.5, life: 1, size: rng.range(0.014, 0.022), color: BLOOD, gravity: 9.8, kind: LIT_KIND.Droplet, walls: true, stamp: true, fadeIn: 1e-4 });
    }
  }

  function haze(ctx: ClientContext, b: BodyFx, look: Extract<BodyLook, { kind: "haze" }>, a: number, s: KnownSoldier, x: number, y: number, top: number, dt: number): void {
    const lit = ctx.lit;
    b.wisps += look.wisps * a * dt;
    while (b.wisps >= 1) {
      b.wisps--;
      const ang = rng.range(0, Math.PI * 2);
      const r = rng.range(0.15, 0.4);
      // Curling round the body: a little along the circle, slowly up.
      const v = rng.range(0.2, 0.45);
      lit.spawn({ x: x + Math.cos(ang) * r, y: y + Math.sin(ang) * r, z: rng.range(top * 0.45, top), vx: -Math.sin(ang) * v, vy: Math.cos(ang) * v, vz: rng.range(0.05, 0.3), life: rng.range(1.0, 1.8), size: rng.range(0.1, 0.16), sizeEnd: rng.range(0.4, 0.6), color: look.color, alpha: rng.range(0.22, 0.36), drag: 1.4, kind: LIT_KIND.Smoke, fadeIn: 0.2, fadeOut: 0.9 });
    }
    // A cough now and then: a puff out of the mouth, forward.
    b.cough -= dt * a;
    if (b.cough <= 0) {
      b.cough = rng.range(1.2, 2.6);
      const fx = Math.cos(s.aim);
      const fy = Math.sin(s.aim);
      for (let i = 0; i < 4; i++) {
        const v = rng.range(0.6, 1.3);
        lit.spawn({ x: x + fx * 0.2, y: y + fy * 0.2, z: top - 0.12, vx: fx * v + rng.range(-0.2, 0.2), vy: fy * v + rng.range(-0.2, 0.2), vz: rng.range(-0.05, 0.15), life: rng.range(0.6, 1.0), size: 0.06, sizeEnd: rng.range(0.28, 0.4), color: look.color, alpha: 0.3, drag: 3, kind: LIT_KIND.Smoke, fadeIn: 0.03, fadeOut: 0.6 });
      }
    }
  }

  function pulse(ctx: ClientContext, b: BodyFx, look: Extract<BodyLook, { kind: "pulse" }>, x: number, y: number, top: number, dt: number): void {
    b.pulse += look.rate * dt;
    if (b.pulse < 1) return;
    b.pulse -= 1;
    const k = 0.45 + 0.55 * dark;
    const c: RGB = [look.color[0] * k, look.color[1] * k, look.color[2] * k];
    ctx.glow.spawn({ x, y, z: 0.05, life: 0.8, size: 0.28, sizeEnd: 0.95, color: [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35], kind: GLOW_KIND.Ring, fadeIn: 0.05, fadeOut: 0.6 });
    for (let i = 0; i < 5; i++) {
      const p = onBody(x, y, 1);
      ctx.glow.spawn({ x: p.x, y: p.y, z: rng.range(0.2, top * 0.7), vz: rng.range(0.5, 1.0), life: rng.range(0.7, 1.1), size: rng.range(0.03, 0.05), color: c, kind: GLOW_KIND.Glow, drag: 1.5, fadeIn: 0.15 });
    }
  }

  /** The arcs over a shocked soldier `s` the local eye can see (`me`: the local soldier). */
  function arcsOver(ctx: ClientContext, frame: FrameInfo, s: KnownSoldier, me: KnownSoldier | undefined): void {
    if (s.id !== ctx.localId && !(me && friendly(ctx.sim.state, me, s)) && !ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id)) return;
    frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
    const top = TOP - CROUCH_DROP * s.crouch;
    for (const inst of s.status) {
      const look = statusLookOf(inst.id)?.body;
      if (look?.kind === "shock" && inst.amount > 0) shockArcs(ctx.glow, ctx.lit, look, clamp01(inst.amount), pose.x, pose.y, top, frame.time, s.id);
    }
  }

  /** The ice on soldier `s` (its shell, its crust), where the local eye sees it (`me`: the local soldier). */
  function iceOver(ctx: ClientContext, frame: FrameInfo, s: KnownSoldier, me: KnownSoldier | undefined, out: DrawLists): void {
    if (s.id !== ctx.localId && !(me && friendly(ctx.sim.state, me, s)) && !ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id)) return;
    frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
    const top = TOP - CROUCH_DROP * s.crouch;
    const m = muzzleAnchor(s, undefined, pose.angle, undefined, muzzle);
    const gun = Math.hypot(m.x - pose.x, m.y - pose.y);
    drawIce(out, ice, pose.x, pose.y, pose.angle, top, ctx.sim.map.groundAt(pose.x, pose.y), gun, (s.id * 0.6180339) % 1);
  }

  return {
    name: "status-fx",
    attach(ctx) {
      offs.push(
        ctx.sim.events.on("leave", (e) => {
          bodies.delete(e.soldierId);
          hazes.delete(e.soldierId);
        }),
        ctx.sim.events.on("reset", () => {
          bodies.clear();
          hazes.clear();
        }),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      const dt = frame.dt;
      const st = ctx.sim.state;
      const me = ownSoldier(ctx.sim, ctx.localId);
      for (const s of st.soldiers) {
        const b = fxOf(s);
        b.lit = 0;
        b.zapLit = 0;
        frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
        const moved = Math.hypot(pose.x - b.lastX, pose.y - b.lastY);
        b.lastX = pose.x;
        b.lastY = pose.y;
        if (!s.alive || dt <= 0 || s.status.length === 0) continue;
        const seen = s.id === ctx.localId || (me !== undefined && friendly(st, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
        const top = TOP - CROUCH_DROP * s.crouch;
        for (const inst of s.status) {
          const look = statusLookOf(inst.id)?.body;
          if (!look || inst.amount <= 0) continue;
          const a = clamp01(inst.amount);
          if (look.kind === "fire") fire(ctx, b, look, a, pose.x, pose.y, top, dt, seen, s.id);
          // A current through it (a taser's stun): its light spills whether the body shows or not; sparks where it shows.
          else if (look.kind === "shock") {
            b.zapLit = shockLight(look, a, pose.x, pose.y, top, frame.time, s.id, b.zap);
            if (seen) b.sparks = shockSparks(ctx.glow, rng, look, b.sparks, a, pose.x, pose.y, top, dt);
          } else if (!seen) continue;
          else if (look.kind === "drips") drips(ctx, b, look, inst.amount, pose.x, pose.y, moved > 1 ? 0 : moved, dt);
          else if (look.kind === "haze") haze(ctx, b, look, a, s, pose.x, pose.y, top, dt);
          else if (look.kind === "pulse") pulse(ctx, b, look, pose.x, pose.y, top, dt);
        }
        // Ice on it (frozen, chilled): its breath in white puffs.
        if (seen && !s.hidden && iceOn(s, ice)) b.breath = breathe(ctx.lit, rng, ice.look, b.breath, pose.x, pose.y, pose.angle, top - 0.14, dt);
      }
    },
    draw(ctx, frame, out) {
      const st = ctx.sim.state;
      const me = ownSoldier(ctx.sim, ctx.localId);
      const cam = ctx.camera.view();
      fires.begin();
      for (const s of st.soldiers) {
        const b = bodies.get(s.id);
        if (b && b.lit > 0.01) out.lights.add(b.light);
        // Its flames, where the local eye sees it (a friend always).
        if (b && b.lit > 0 && s.alive && (s.id === ctx.localId || (me && friendly(st, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id))) {
          for (const inst of s.status) {
            const look = statusLookOf(inst.id)?.body;
            if (look?.kind !== "fire" || inst.amount <= 0) continue;
            frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
            flamesOn(ctx, out, cam, s, look, clamp01(inst.amount), pose.x, pose.y, TOP - CROUCH_DROP * s.crouch);
          }
        }
        if (b && b.zapLit > 0.01) out.lights.add(b.zap);
        // A current through it: the arcs crackling over it, where the local eye sees it (client/systems/status-shock.ts).
        if (b && b.zapLit > 0 && s.alive) arcsOver(ctx, frame, s, me);
        // Ice on it: its shell and the crust round its feet, where the local eye sees it (client/systems/status-ice.ts).
        if (s.alive && !s.hidden && iceOn(s, ice)) iceOver(ctx, frame, s, me, out);
        // Night vision's lenses by night: a green spark at the brow that reads at play zoom (thermal's: a dull amber).
        if (!s.alive || dark < 0.2 || wornKit(s, kit)[2]! < 0.05) continue;
        if (s.id !== ctx.localId && !(me && friendly(st, me, s)) && !ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id)) continue;
        frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
        const g = kit[2]! * dark * (kit[1]! - 1);
        const fx = Math.cos(pose.angle);
        const fy = Math.sin(pose.angle);
        const color: [number, number, number] = kit[4]! > 0.5 ? [0.3 * g, 0.13 * g, 0.04 * g] : [0.06 * g, 0.5 * g, 0.16 * g];
        ctx.glow.emit({ x: pose.x + fx * 0.2, y: pose.y + fy * 0.2, z: eyeHeight(s) + 0.05, size: 0.09, color, alpha: 1, kind: GLOW_KIND.Glow });
      }
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      bodies.clear();
    },
  };
}

/** How hard a body convulses from what it carries (the `shock` looks: a taser's stun), 0..1 at the rig (rig/shock.ts). */
export function convulsionOf(s: Pick<KnownSoldier, "status" | "alive">): number {
  if (!s.alive) return 0;
  let k = 0;
  for (const inst of s.status) {
    const look = statusLookOf(inst.id)?.body;
    if (look?.kind === "shock") k = Math.max(k, look.convulse * clamp01(inst.amount));
  }
  return k;
}

/** How far a body sways from what it carries (the `wobble` looks: dazed), in radians at the rig. */
export function swayOf(s: Pick<KnownSoldier, "status" | "alive">): number {
  if (!s.alive) return 0;
  let sway = 0;
  for (const inst of s.status) {
    const look = statusLookOf(inst.id)?.body;
    if (look?.kind === "wobble") sway = Math.max(sway, look.amount * clamp01(inst.amount));
  }
  return sway;
}
