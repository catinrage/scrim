/**
 * The `vehicle` kind's renderer (docs/tracks/vehicles.md "Looks"; P7c's recipe): a pickup, a Humvee, drawn from its
 * look (client/looks/vehicles/looks.ts) with the model shader at life size, where it is between ticks:
 *
 *  - its sun shadow (capsules along the hull, cast along the sun: the soldiers' shadow shader) and a soft contact
 *    shadow under it;
 *  - its wheels, level on the floor, turning with its speed, the front pair steering as the sim's front wheels do;
 *  - its body over them on its springs — pitching back as it pulls away and forward as it brakes, rolling out of a
 *    turn, bobbing over the ground as it goes — in its livery (its team's paint, or a civilian's faded colour picked
 *    by its id), its headlamps lit as its switch says (sim/vehicles/switches.ts: left to themselves, at night while
 *    someone is aboard), its tail lamps bright under the brakes;
 *  - its mounts (the Humvee's M2 and its shield turning in the ring: the emplacements' gun, drawn ahead of the ring's
 *    centre), kicked back by each round, glowing as they heat;
 *  - its lamps' light, one from each bulb (its look's `lamps`): while lit, each headlamp's shadowed cone ahead of it,
 *    toed in a little (by day a weaker one: `BEAM.day`); after dusk each tail lamp's red glow on the ground behind it, dim
 *    with the lights on, bright under the brakes.
 *
 * An enemy's vehicle is drawn while the eye sees any corner of it (the fog of war); an empty one (nobody's) always.
 */
import { VEHICLES } from "../../sim/content";
import type { CameraView, ShockView } from "../../render/frame";
import { VEHICLE } from "../../sim/vehicles/vehicle";
import type { VehicleDef, VehicleEntity } from "../../sim/vehicles/types";
import { forwardSpeed } from "../../sim/vehicles/drive";
import { LIGHTS_FROM, lightsLit, VEHICLE_SWITCH } from "../../sim/vehicles/switches";
import type { DrawLists, LightInput } from "../frame-builder";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { VEHICLE_LOOKS, type VehicleLook } from "../looks/vehicle-looks";
import type { LampLook } from "../looks/vehicles/looks";
import { mountAt, mountFrame, mountLookOf, onGun } from "../mounts";
import { drawShadow, RING, NO_PAINT } from "../rig/draw";
import { spring1, stepSpring1, type Spring1 } from "../rig/torso";
import type { ClientContext } from "../system";
import { hullSeenByEye } from "./fog";
import type { EntityRenderer } from "./types";
import { forgetRide, publishRide } from "../rides";
import type { Known } from "../../sim/known";

/** Draw orders: its shadow under the soldiers' (4), the wheels and the body among the bodies, the gun over them. */
export const VEHICLE_ORDER = { shadow: 3.9, wheels: 4.8, body: 4.9, trim: 4.91, gun: 5.8 } as const;
/** How a mount's gun kicks back per round (m) and comes home (1/s); a hot barrel's shimmer (from heat, strength). */
const KICK = { back: 0.035, rate: 16 } as const;
const HAZE = { from: 0.28, strength: 0.9 } as const;
/**
 * The springs: how stiff (1/s²) and how damped (1/s) the body's pitch and roll follow what pulls it, and the furthest
 * that pull leans it (rad).
 */
const SPRING = { stiff: 90, damp: 11, most: 0.08 } as const;
/** Headlamps left to themselves are lit from this dark (rules.dark: 0 day .. 1 night), while someone is aboard. */
export { LIGHTS_FROM };
/**
 * A headlamp's beam: its colour (HDR, a warm halogen white), its cone (cos inner, outer: a soft edge, core/light-cone.ts),
 * dipped `pitch` rad below level — from its bulb's own height a bright warm pool on the road from a couple of metres
 * ahead of the bumper, brightest some 6–10 m out, running on as a long ellipse: plain at night, as a flashlight's
 * cone is —, its place in the light budget and how slowly it fades (LightInput.falloff: a lamp's is 0.35 — a
 * headlamp throws its light far down the road); `ahead`: how far in front of the bulb the light
 * sits (m), clear of the lens.
 */
export const BEAM = { color: [8.4, 7.5, 6.0] as const, inner: Math.cos(VEHICLE_SWITCH.inner), outer: Math.cos(VEHICLE_SWITCH.outer), pitch: VEHICLE_SWITCH.pitch, priority: 3, falloff: 0.03, ahead: 0.04, day: 0.35 } as const;
/** The cosine of a headlamp's dip: its axis's share across the floor. */
const DIP = Math.cos(BEAM.pitch);

/**
 * A tail lamp's glow on the ground behind it, after dusk (from `from` dark): red (HDR, at full dark and full brakes),
 * its reach, `back` m behind the bulb; `running`: how bright with the lights on and no brakes (the lamp's own
 * running light: glsl/model-materials.ts ANIM_BRAKE).
 */
const TAIL = { color: [0.95, 0.035, 0.018] as const, radius: 3.6, priority: 1, back: 0.3, from: 0.2, running: 0.28 } as const;

/** A lamp's light: a colour the renderer may set. */
export type LampLight = LightInput & { color: [number, number, number] };

/** What the renderer keeps per vehicle between frames. */
interface Show {
  /** The wheels' turn (rad), the front wheels' steering as shown (rad). */
  wheel: number;
  steer: number;
  /** The body on its springs: pitch and roll (rad: each spring's value and its rate); its bob's phase. */
  readonly pitch: Spring1;
  readonly roll: Spring1;
  bob: number;
  /** The speed along its heading last frame (m/s): how hard it pulls or brakes. */
  fwd: number;
  /** The brakes as the tail lamps show them (0..1). */
  brake: number;
  /** Its uExtra (anim2: turret yaw, wheel turn; steering, embers; livery, scorch), its shadow's capsules. */
  readonly extra: Float32Array;
  readonly shadow: Float32Array;
  /** Each lamp's light (its look's `lamps`, in order): a headlamp's cone, a tail lamp's glow. */
  readonly lamps: LampLight[];
  /** Each mount's kick and haze. */
  readonly kick: number[];
  readonly haze: ShockView[];
  /** Its pop over bumps (its look's `bumps`): the body's jolt on its springs (m), the road since the last, to the next (m). */
  readonly hop: Spring1;
  road: number;
  next: number;
  /** How high the body rides off its rest this frame (m): its bob and its pop. */
  z: number;
}

const wheels = placeOf();
const body = placeOf();
const gun = placeOf();
const bodyAnim: [number, number, number, number] = [0, 0, 0, 0];
const gunAnim: [number, number, number, number] = [0, 0, 0, 0];
body.anim = bodyAnim;
gun.anim = gunAnim;
const frame = mountFrame();
const at = { x: 0, y: 0, z: 0 };

/** The livery of `e`: its home team's paint, else a civilian's colour picked by its id. */
export function liveryOf(ctx: ClientContext, look: VehicleLook, e: Readonly<Known<VehicleEntity>>): readonly [number, number, number] {
  const team = e.home >= 0 ? ctx.sim.state.teams[e.home]?.def : undefined;
  const paint = team ? look.liveries[team] : undefined;
  if (paint) return paint;
  const k = Math.abs(Math.imul(e.id, 2654435761) >>> 0) % look.civilian.length;
  return look.civilian[k]!;
}

/** Is it lit (its headlamps on)? As its switch says (sim/vehicles/switches.ts). */
export const lightsOn = (ctx: ClientContext, e: Readonly<Known<VehicleEntity>>): boolean => lightsLit(ctx.sim.rules, e);

/** How strong a lit headlamp's beam is drawn at `dark` (0 day .. 1 night): all of it from LIGHTS_FROM, `BEAM.day` of it at noon. */
export const beamPower = (dark: number): number => BEAM.day + (1 - BEAM.day) * Math.min(1, Math.max(0, dark) / LIGHTS_FROM);

export function vehicleRenderer(): EntityRenderer<Known<VehicleEntity>> {
  const shows = new Map<number, Show>();
  const offs: (() => void)[] = [];
  const showOf = (e: Known<VehicleEntity>): Show => {
    let s = shows.get(e.id);
    if (!s) {
      const def = VEHICLES.get(e.def);
      s = {
        wheel: 0,
        steer: e.steer,
        pitch: spring1(),
        roll: spring1(),
        bob: (e.id % 97) * 0.37,
        fwd: forwardSpeed(e),
        brake: 0,
        extra: new Float32Array(12),
        shadow: new Float32Array(64),
        lamps: (VEHICLE_LOOKS.find(e.def)?.lamps ?? []).map(lampLight),
        kick: def.mounts.map(() => 0),
        haze: def.mounts.map(() => ({ x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 })),
        hop: spring1(),
        road: 0,
        next: 1,
        z: 0,
      };
      shows.set(e.id, s);
    }
    return s;
  };

  return {
    kind: VEHICLE.id,
    attach(ctx) {
      // Each round kicks its gun back in the ring.
      offs.push(
        ctx.sim.events.on("shot", (ev) => {
          if (ev.mountId === undefined) return;
          const e = ctx.sim.world.get(ev.mountId) as Known<VehicleEntity> | undefined;
          if (e?.kind !== VEHICLE.id) return;
          const i = e.mounts.findIndex((m) => m.item.def === ev.weapon);
          if (i >= 0) showOf(e).kick[i] = 1;
        }),
      );
    },
    update(ctx, f) {
      const dt = f.dt;
      if (dt <= 0) return;
      for (const e of ctx.sim.world.all(VEHICLE)) {
        const look = VEHICLE_LOOKS.find(e.def);
        if (!look) continue;
        const s = showOf(e);
        const fwd = forwardSpeed(e);
        s.wheel = (s.wheel + (fwd / look.wheelRadius) * dt) % (Math.PI * 2);
        s.steer += (e.steer - s.steer) * Math.min(1, dt * 20);
        // How hard it pulls or brakes, and turns: the body leans against it on its springs.
        const accel = (fwd - s.fwd) / dt;
        s.fwd = fwd;
        const side = fwd * e.spin;
        lean(s.pitch, -accel * look.springs.pitch, dt);
        lean(s.roll, -side * look.springs.roll, dt);
        s.bob += dt * (3 + Math.abs(fwd) * 0.9);
        // The brakes: pressed against the way it rolls, or the handbrake while it moves.
        const braking = (e.throttle !== 0 && Math.sign(e.throttle) !== Math.sign(fwd) && Math.abs(fwd) > 0.3) || (e.handbrake && Math.abs(fwd) > 0.3 && e.seats.some((id) => id >= 0));
        s.brake += ((braking ? 1 : 0) - s.brake) * Math.min(1, dt * 18);
        for (let i = 0; i < s.kick.length; i++) s.kick[i]! *= Math.exp(-KICK.rate * dt);
        // Over loose ground at speed a light one pops on its springs (its look's `bumps`); its riders ride along.
        if (look.bumps) popOver(ctx, e, look.bumps, s, fwd, dt);
        s.z = Math.sin(s.bob) * look.springs.bob * Math.min(1, Math.abs(fwd) / 6) + s.hop.v;
        if (look.riders) publishRide(e.id, s.z, s.steer);
      }
    },
    visible(ctx, e, pose) {
      return hullSeenByEye(ctx, e.owner, e.team, pose.x, pose.y, pose.angle, VEHICLES.get(e.def).hull);
    },
    draw(ctx, f, e, pose, out, cam) {
      const look = VEHICLE_LOOKS.find(e.def);
      if (!look) return;
      const def = VEHICLES.get(e.def);
      const s = showOf(e);
      const x = pose.x;
      const y = pose.y;
      const yaw = pose.angle;
      shadowOf(out, cam, look, s, x, y, yaw);
      // Its uExtra: anim2 (its first mount's yaw off the hull — the ring's shield turns with the gun —, the wheels'
      // turn), steering and embers, livery and scorch.
      const ex = s.extra;
      ex[0] = 0;
      // (With no mount, a look with handlebars turns them with the steering: its model's turret parts about `bars`.)
      ex[1] = def.mounts.length > 0 ? mountAt(e, 0, f.interp, f.alpha, frame).yaw - yaw : look.bars ? s.steer : 0;
      ex[2] = 0;
      ex[3] = s.wheel;
      ex[4] = s.steer;
      ex[5] = 0;
      const paint = liveryOf(ctx, look, e);
      ex[8] = paint[0];
      ex[9] = paint[1];
      ex[10] = paint[2];
      ex[11] = 0;
      // The wheels, level, a soft contact shadow under the hull.
      place(wheels, x, y, 0, yaw, 0, 0, ex, 0.55);
      drawModel(out, cam, modelRow(look.wheels), wheels, VEHICLE_ORDER.wheels);
      // The body on its springs (bobbing, popping over bumps), its lamps.
      place(body, x, y, s.z, yaw, s.pitch.v, s.roll.v, ex, 0);
      const lit = lightsOn(ctx, e);
      bodyAnim[0] = s.brake;
      bodyAnim[1] = lit ? 1 : 0;
      drawModel(out, cam, modelRow(look.body), body, VEHICLE_ORDER.body);
      drawModel(out, cam, modelRow(look.trim), body, VEHICLE_ORDER.trim);
      drawMounts(f.interp, f.alpha, f.time, e, def, s, out, cam);
      // Its lamps' light: the headlamps' beams while lit, the tail lamps' glow after dusk (dim lit, bright braking).
      const dusk = Math.min(1, (ctx.sim.rules.dark - TAIL.from) / (1 - TAIL.from));
      lampLights(look, s, x, y, yaw, lit, dusk > 0 ? dusk * Math.max(s.brake, lit ? TAIL.running : 0) : 0, out, beamPower(ctx.sim.rules.dark));
    },
    forget(id) {
      shows.delete(id);
      forgetRide(id);
    },
    reset() {
      for (const id of shows.keys()) forgetRide(id);
      shows.clear();
    },
    held: () => shows.size,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}

/** A pop over a bump: the body's spring, how stiff (1/s²) and damped (1/s); its kick pitches the nose up a little (rad per m). */
const HOP = { stiff: 170, damp: 9, pitch: 0.5 } as const;

/**
 * A light vehicle (its look's `bumps`) over sand or earth at speed: every `every` m or so (a little more or less) the
 * body pops up on its springs, as hard as it goes (full at 10 m/s), its nose kicked up; on a hard road it settles.
 */
function popOver(ctx: ClientContext, e: Readonly<Known<VehicleEntity>>, bumps: NonNullable<VehicleLook["bumps"]>, s: Show, fwd: number, dt: number): void {
  const ground = ctx.sim.map.floorSurface(Math.floor(e.x), Math.floor(e.y));
  if (ground === "sand" || ground === "earth") {
    s.road += Math.abs(fwd) * dt;
    if (s.road >= s.next) {
      s.road = 0;
      s.next = bumps.every * (0.55 + 0.9 * Math.random());
      const k = bumps.height * Math.sqrt(HOP.stiff) * Math.min(1, Math.abs(fwd) / 10) * (0.45 + 0.55 * Math.random());
      s.hop.dv += k;
      s.pitch.dv -= k * HOP.pitch * Math.sign(fwd);
    }
  }
  stepSpring1(s.hop, 0, HOP.stiff, HOP.damp, dt);
}

/**
 * The body's lean (its pitch or its roll) on its spring toward `target` (rad), over a frame of `dt` s: a damped
 * spring stepped in small sub-steps (rig/torso.ts stepSpring1), so a long frame — the game feeds up to 0.25 s —
 * settles it as a short one does, where one explicit step that long overshoots further every frame.
 */
function lean(s: Spring1, target: number, dt: number): void {
  stepSpring1(s, Math.max(-SPRING.most, Math.min(SPRING.most, target)), SPRING.stiff, SPRING.damp, dt);
}

/** A model's place: on the hull's pose, life size, its uExtra `ex`, a contact shadow of `shadow`. */
function place(p: typeof body, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, ex: Float32Array, shadow: number): void {
  p.x = x;
  p.y = y;
  p.z = z;
  p.yaw = yaw;
  p.pitch = pitch;
  p.roll = roll;
  p.scale = 1;
  p.anim2 = ex;
  p.baseX = x;
  p.baseY = y;
  p.floor = 0;
  p.shadow = shadow;
}

/** Its sun shadow: the look's capsules along the hull, cast along the sun. */
function shadowOf(out: DrawLists, cam: CameraView, look: VehicleLook, s: Show, x: number, y: number, yaw: number): void {
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  const buf = s.shadow;
  let k = 0;
  for (const cap of look.shadow) {
    buf[k] = x + c * cap.a.x - n * cap.a.y;
    buf[k + 1] = y + n * cap.a.x + c * cap.a.y;
    buf[k + 2] = cap.a.z;
    buf[k + 3] = cap.r;
    buf[k + 4] = x + c * cap.b.x - n * cap.b.y;
    buf[k + 5] = y + n * cap.b.x + c * cap.b.y;
    buf[k + 6] = cap.b.z;
    buf[k + 7] = 0;
    k += 8;
  }
  drawShadow(out, cam, buf, look.shadow.length, x, y, 0, 1, RING.None, NO_PAINT);
}

/** Its mounts' guns (the emplacements' models, the soldiers' scale): where they point, kicked, their barrels hot. */
function drawMounts(interp: Parameters<typeof mountAt>[2], alpha: number, time: number, e: Known<VehicleEntity>, def: VehicleDef, s: Show, out: DrawLists, cam: CameraView): void {
  for (let i = 0; i < def.mounts.length; i++) {
    const look = mountLookOf(e.def, i);
    if (!look) continue;
    const m = e.mounts[i]!;
    mountAt(e, i, interp, alpha, frame);
    const back = s.kick[i]! * KICK.back;
    gun.x = frame.x - Math.cos(frame.yaw) * back;
    gun.y = frame.y - Math.sin(frame.yaw) * back;
    gun.z = frame.z;
    gun.yaw = frame.yaw;
    gun.pitch = frame.pitch;
    gun.roll = 0;
    gun.scale = -1;
    gunAnim[0] = 0;
    gunAnim[3] = m.item.heat;
    gun.anim2 = MAG_IN;
    gun.baseX = frame.x;
    gun.baseY = frame.y;
    gun.floor = frame.z;
    gun.shadow = 0;
    drawModel(out, cam, modelRow(look.model), gun, VEHICLE_ORDER.gun);
    const heat = m.item.heat;
    if (look.haze && heat > HAZE.from) {
      onGun(frame, look.haze.at, 0, at);
      const h = s.haze[i]!;
      h.x = at.x;
      h.y = at.y;
      h.radius = look.haze.radius * (0.8 + 0.4 * heat);
      h.strength = HAZE.strength * ((heat - HAZE.from) / (1 - HAZE.from)) * (0.85 + 0.15 * Math.sin(time * 9 + e.id));
      out.shocks.push(h);
    }
  }
}

/** A gun with its belt in (MAG_STATE.In: 0). */
const MAG_IN = new Float32Array(4);

/** A lamp's light, kept by its vehicle's show: a headlamp's shadowed cone, a tail lamp's red glow (its colour set per frame). */
export function lampLight(lamp: LampLook): LampLight {
  if (lamp.kind === "head") return { x: 0, y: 0, z: 0, color: [...BEAM.color], radius: 20, cone: { x: 1, y: 0, inner: BEAM.inner, outer: BEAM.outer }, shadows: true, priority: BEAM.priority, falloff: BEAM.falloff };
  return { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: TAIL.radius, priority: TAIL.priority };
}

/**
 * Its lamps' light, one from each bulb: while `lit`, each headlamp's beam — from just ahead of its lens, along the way
 * it faces turned in by its toe, at `power` (0..1); each tail lamp's red glow just behind it, at `tail` (0..1: 0 none).
 */
export function lampLights(look: VehicleLook, s: Pick<Show, "lamps">, x: number, y: number, yaw: number, lit: boolean, tail: number, out: DrawLists, power = 1): void {
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  for (let i = 0; i < look.lamps.length; i++) {
    const lamp = look.lamps[i]!;
    const l = s.lamps[i];
    const head = lamp.kind === "head";
    if (!l || (head ? !lit : tail < 0.02)) continue;
    // Its light's place in the vehicle's frame: out in front of the lens, or back behind the tail lamp.
    const ax = lamp.at.x + (head ? BEAM.ahead : -TAIL.back);
    l.x = x + c * ax - n * lamp.at.y;
    l.y = y + n * ax + c * lamp.at.y;
    l.z = lamp.at.z;
    if (l.cone) {
      // Toed in: a lamp either side of the middle line aims a little toward it; dipped toward the road ahead.
      const aim = yaw - Math.sign(lamp.at.y) * (lamp.toe ?? 0);
      l.radius = look.headlight.reach;
      l.cone.x = Math.cos(aim) * DIP;
      l.cone.y = Math.sin(aim) * DIP;
      l.color[0] = BEAM.color[0] * power;
      l.color[1] = BEAM.color[1] * power;
      l.color[2] = BEAM.color[2] * power;
    } else {
      l.color[0] = TAIL.color[0] * tail;
      l.color[1] = TAIL.color[1] * tail;
      l.color[2] = TAIL.color[2] * tail;
    }
    out.lights.add(l);
  }
}

