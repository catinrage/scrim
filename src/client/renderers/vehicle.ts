/**
 * The `vehicle` kind's renderer (docs/tracks/vehicles.md "Looks"; P7c's recipe): a pickup, a Humvee, drawn from its
 * look (client/looks/vehicles/looks.ts) with the model shader at life size, where it is between ticks:
 *
 *  - its sun shadow (capsules along the hull, cast along the sun: the soldiers' shadow shader) and a soft contact
 *    shadow under it;
 *  - its wheels, level on the floor, turning with its speed, the front pair steering as the sim's front wheels do;
 *  - its body over them on its springs — pitching back as it pulls away and forward as it brakes, rolling out of a
 *    turn, bobbing over the ground as it goes — in its livery (its team's paint, or a civilian's faded colour picked
 *    by its id), its headlamps lit at night while someone is aboard, its tail lamps bright under the brakes;
 *  - its mounts (the Humvee's M2 and its shield turning in the ring: the emplacements' gun, drawn ahead of the ring's
 *    centre), kicked back by each round, glowing as they heat;
 *  - at night, its headlamps' beam: one shadowed cone of light ahead of it; after dusk, under the brakes, its tail
 *    lamps' red glow on the ground behind it.
 *
 * An enemy's vehicle is drawn while the eye sees any corner of it (the fog of war); an empty one (nobody's) always.
 */
import { VEHICLES } from "../../sim/content";
import type { CameraView, ShockView } from "../../render/frame";
import { friendly } from "../../sim/teams/teams";
import { VEHICLE } from "../../sim/vehicles/vehicle";
import type { VehicleDef, VehicleEntity } from "../../sim/vehicles/types";
import { forwardSpeed } from "../../sim/vehicles/drive";
import type { DrawLists, LightInput } from "../frame-builder";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { VEHICLE_LOOKS, type VehicleLook } from "../looks/vehicle-looks";
import { mountAt, mountFrame, mountLookOf, onGun } from "../mounts";
import { drawShadow, RING, NO_PAINT } from "../rig/draw";
import type { ClientContext } from "../system";
import type { EntityRenderer } from "./types";

/** Draw orders: its shadow under the soldiers' (4), the wheels and the body among the bodies, the gun over them. */
export const VEHICLE_ORDER = { shadow: 3.9, wheels: 4.8, body: 4.9, gun: 5.8 } as const;
/** How a mount's gun kicks back per round (m) and comes home (1/s); a hot barrel's shimmer (from heat, strength). */
const KICK = { back: 0.035, rate: 16 } as const;
const HAZE = { from: 0.28, strength: 0.9 } as const;
/** The springs: how stiff (1/s²) and how damped (1/s) the body's pitch and roll follow what pulls it. */
const SPRING = { stiff: 90, damp: 11 } as const;
/** Headlamps are lit from this dark (rules.dark: 0 day .. 1 night), while someone is aboard. */
export const LIGHTS_FROM = 0.45;
/**
 * The headlamps' beam: its colour (HDR), its cone (cos inner, outer), its place in the light budget and how slowly it
 * fades (LightInput.falloff: a lamp's is 0.35 — a headlamp throws its light far down the road).
 */
const BEAM = { color: [3.1, 2.92, 2.5] as const, inner: Math.cos(0.24), outer: Math.cos(0.52), priority: 3, falloff: 0.05 } as const;

/** The tail lamps' glow on the ground behind it under the brakes, after dusk: red (HDR, at full dark), its reach. */
const TAIL = { color: [1.5, 0.05, 0.025] as const, radius: 5, priority: 1, back: 0.35, from: 0.2 } as const;

/** What the renderer keeps per vehicle between frames. */
interface Show {
  /** The wheels' turn (rad), the front wheels' steering as shown (rad). */
  wheel: number;
  steer: number;
  /** The body on its springs: pitch and roll (rad) and their rates; its bob's phase. */
  pitch: number;
  pitchV: number;
  roll: number;
  rollV: number;
  bob: number;
  /** The speed along its heading last frame (m/s): how hard it pulls or brakes. */
  fwd: number;
  /** The brakes as the tail lamps show them (0..1). */
  brake: number;
  /** Its uExtra (anim2: turret yaw, wheel turn; steering, embers; livery, scorch), its shadow's capsules, its beam. */
  readonly extra: Float32Array;
  readonly shadow: Float32Array;
  readonly beam: LightInput & { cone: NonNullable<LightInput["cone"]> };
  readonly tail: LightInput & { color: [number, number, number] };
  /** Each mount's kick and haze. */
  readonly kick: number[];
  readonly haze: ShockView[];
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
export function liveryOf(ctx: ClientContext, look: VehicleLook, e: Readonly<VehicleEntity>): readonly [number, number, number] {
  const team = e.home >= 0 ? ctx.sim.state.teams[e.home]?.def : undefined;
  const paint = team ? look.liveries[team] : undefined;
  if (paint) return paint;
  const k = Math.abs(Math.imul(e.id, 2654435761) >>> 0) % look.civilian.length;
  return look.civilian[k]!;
}

/** Is it lit (its headlamps on)? After dark, with someone aboard. */
export const lightsOn = (ctx: ClientContext, e: Readonly<VehicleEntity>): boolean => ctx.sim.rules.dark >= LIGHTS_FROM && e.seats.some((id) => id >= 0);

export function vehicleRenderer(): EntityRenderer<VehicleEntity> {
  const shows = new Map<number, Show>();
  const offs: (() => void)[] = [];
  const showOf = (e: VehicleEntity): Show => {
    let s = shows.get(e.id);
    if (!s) {
      const def = VEHICLES.get(e.def);
      s = {
        wheel: 0,
        steer: e.steer,
        pitch: 0,
        pitchV: 0,
        roll: 0,
        rollV: 0,
        bob: (e.id % 97) * 0.37,
        fwd: forwardSpeed(e),
        brake: 0,
        extra: new Float32Array(12),
        shadow: new Float32Array(64),
        beam: { x: 0, y: 0, z: 0, color: BEAM.color, radius: 20, cone: { x: 1, y: 0, inner: BEAM.inner, outer: BEAM.outer }, shadows: true, priority: BEAM.priority, falloff: BEAM.falloff },
        tail: { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: TAIL.radius, priority: TAIL.priority },
        kick: def.mounts.map(() => 0),
        haze: def.mounts.map(() => ({ x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 })),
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
          const e = ctx.sim.world.get(ev.mountId) as VehicleEntity | undefined;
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
        spring(s, "pitch", -accel * look.springs.pitch, dt);
        spring(s, "roll", -side * look.springs.roll, dt);
        s.bob += dt * (3 + Math.abs(fwd) * 0.9);
        // The brakes: pressed against the way it rolls, or the handbrake while it moves.
        const braking = (e.throttle !== 0 && Math.sign(e.throttle) !== Math.sign(fwd) && Math.abs(fwd) > 0.3) || (e.handbrake && Math.abs(fwd) > 0.3 && e.seats.some((id) => id >= 0));
        s.brake += ((braking ? 1 : 0) - s.brake) * Math.min(1, dt * 18);
        for (let i = 0; i < s.kick.length; i++) s.kick[i]! *= Math.exp(-KICK.rate * dt);
      }
    },
    visible(ctx, e, pose) {
      const vis = ctx.visibility;
      if (!vis.enabled || e.team < 0) return true;
      const me = ctx.sim.soldier(ctx.localId);
      if (!me || friendly(ctx.sim.state, me, { id: e.owner, team: e.team })) return true;
      const def = VEHICLES.get(e.def);
      const c = Math.cos(pose.angle);
      const n = Math.sin(pose.angle);
      const hl = def.hull.length / 2;
      const hw = def.hull.width / 2;
      const z = def.hull.height * 0.6;
      if (vis.canSee(pose.x, pose.y, z)) return true;
      for (const [u, v] of CORNERS) if (vis.canSee(pose.x + c * u * hl - n * v * hw, pose.y + n * u * hl + c * v * hw, z)) return true;
      return false;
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
      ex[1] = def.mounts.length > 0 ? mountAt(e, 0, f.interp, f.alpha, frame).yaw - yaw : 0;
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
      // The body on its springs, its lamps.
      const bob = Math.sin(s.bob) * look.springs.bob * Math.min(1, Math.abs(s.fwd) / 6);
      place(body, x, y, bob, yaw, s.pitch, s.roll, ex, 0);
      const lit = lightsOn(ctx, e);
      bodyAnim[0] = s.brake;
      bodyAnim[1] = lit ? 1 : 0;
      drawModel(out, cam, modelRow(look.body), body, VEHICLE_ORDER.body);
      drawMounts(f.interp, f.alpha, f.time, e, def, s, out, cam);
      if (lit) beam(look, s, x, y, yaw, out);
      const dusk = Math.min(1, (ctx.sim.rules.dark - TAIL.from) / (1 - TAIL.from));
      if (s.brake > 0.05 && dusk > 0) tailGlow(look, s, x, y, yaw, s.brake * dusk, out);
    },
    forget(id) {
      shows.delete(id);
    },
    reset() {
      shows.clear();
    },
    held: () => shows.size,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}

const CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** A critically damped-ish spring of the body's `key` ("pitch" or "roll") toward `target` (rad). */
function spring(s: Show, key: "pitch" | "roll", target: number, dt: number): void {
  const v = key === "pitch" ? "pitchV" : "rollV";
  const clamped = Math.max(-0.08, Math.min(0.08, target));
  s[v] += ((clamped - s[key]) * SPRING.stiff - s[v] * SPRING.damp) * dt;
  s[key] += s[v] * dt;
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
function drawMounts(interp: Parameters<typeof mountAt>[2], alpha: number, time: number, e: VehicleEntity, def: VehicleDef, s: Show, out: DrawLists, cam: CameraView): void {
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

/** Its tail lamps' red glow on the ground behind it (`k`: how bright, 0..1): one small light between the lamps. */
function tailGlow(look: VehicleLook, s: Show, x: number, y: number, yaw: number, k: number, out: DrawLists): void {
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  const a = look.tail[0];
  const b = look.tail[look.tail.length - 1];
  if (!a || !b) return;
  const tx = (a.x + b.x) / 2 - TAIL.back;
  const ty = (a.y + b.y) / 2;
  const t = s.tail;
  t.x = x + c * tx - n * ty;
  t.y = y + n * tx + c * ty;
  t.z = (a.z + b.z) / 2;
  t.color[0] = TAIL.color[0] * k;
  t.color[1] = TAIL.color[1] * k;
  t.color[2] = TAIL.color[2] * k;
  out.lights.add(t);
}

/** A gun with its belt in (MAG_STATE.In: 0). */
const MAG_IN = new Float32Array(4);

/** Its headlamps' beam at night: one shadowed cone ahead of it, from its nose. */
function beam(look: VehicleLook, s: Show, x: number, y: number, yaw: number, out: DrawLists): void {
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  const b = s.beam;
  b.x = x + c * look.headlight.at.x - n * look.headlight.at.y;
  b.y = y + n * look.headlight.at.x + c * look.headlight.at.y;
  b.z = look.headlight.at.z;
  b.radius = look.headlight.reach;
  b.cone.x = c;
  b.cone.y = n;
  out.lights.add(b);
}

