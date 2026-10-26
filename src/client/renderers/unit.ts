/**
 * The `unit` kind's renderer (base war: sim/units/): the units that are not soldiers on foot, from their looks
 * (client/looks/unit-looks.ts), where they are between ticks — the playtest: a Motor Pool's pickups showed only their
 * ring and icon, at every height.
 *
 *  - a vehicle (the Motor Pool's technical): the pickup's wheels turning with the road it covers, its body over them in
 *    its side's livery, its sun shadow along the hull; the M2 on its pintle over the bed, turned to its aim, kicked
 *    back by each round, its barrel shimmering as it heats;
 *  - an airframe (the Airfield's recon drone): Scrim's quadcopter at its lift, its rotors spinning, leaning into its
 *    turns, its nav lights and strobe lit, its shadow on the ground under it.
 *
 * Units on foot have no look here: the commander's view draws them as Scrim's soldiers (client/commander/bodies.ts).
 * Seen as the fog of war says (the system's default).
 */
import type { CameraView, ShockView } from "../../render/frame";
import { UNIT_KIND, type UnitEntity } from "../../sim/units/types";
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import { DRONE_LOOKS, type DroneLook } from "../looks/drone-looks";
import { NAV } from "../looks/drone/models";
import { NO_ANIM2, drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { UNIT_LOOKS, type UnitLook } from "../looks/unit-looks";
import { VEHICLE_LOOKS, type VehicleLook } from "../looks/vehicle-looks";
import { drawShadow, RING, NO_PAINT } from "../rig/draw";
import type { ClientContext } from "../system";
import { droneAloft, DRONE_ORDER } from "./drone";
import { droneGlow } from "./drone-airframe";
import { VEHICLE_ORDER } from "./vehicle";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

/** A gun's kick per round (m) and its way home (1/s). */
const KICK = { back: 0.035, rate: 16 } as const;
/** A hot barrel's shimmer: from this heat, how strong, how far along the barrel from the pintle (m). */
const HAZE = { from: 0.28, strength: 0.9, ahead: 0.9 } as const;
/** An airframe's lean into its turns (rad per rad/s, at most), its rotors' strobe (rad/s), its lights (HDR). */
const AIR = { lean: 0.12, most: 0.3, strobe: 60, shadow: 1.35 } as const;
const RED = [3.2, 0.25, 0.12] as const;
const GREEN = [0.3, 2.6, 0.55] as const;
const WHITE = [3.4, 3.4, 3.2] as const;

interface Show {
  /** Where it was last drawn, its wheels' turn (rad), its gun's kick, its rotors' strobe, its lean (rad), its clock. */
  x: number;
  y: number;
  angle: number;
  wheel: number;
  kick: number;
  spin: number;
  roll: number;
  t: number;
  readonly extra: Float32Array;
  readonly shadow: Float32Array;
  readonly haze: ShockView;
}

const wheels = placeOf();
const body = placeOf();
const gun = placeOf();
const air = placeOf();
const bodyAnim: [number, number, number, number] = [0, 0, 0, 0];
const gunAnim: [number, number, number, number] = [0, 0, 0, 0];
const airAnim: [number, number, number, number] = [0, 0, 0, 0];
body.anim = bodyAnim;
gun.anim = gunAnim;
air.anim = airAnim;
/** A gun with its belt in. */
const MAG_IN = new Float32Array(4);
const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
const P2 = [0, 0, 0, 0];

export function unitRenderer(): EntityRenderer<Known<UnitEntity>> {
  const shows = new Map<number, Show>();
  const offs: (() => void)[] = [];
  const showOf = (e: Known<UnitEntity>, pose: Pose): Show => {
    let s = shows.get(e.id);
    if (!s) {
      s = { x: pose.x, y: pose.y, angle: pose.angle, wheel: 0, kick: 0, spin: (e.id % 13) * 0.7, roll: 0, t: 0, extra: new Float32Array(12), shadow: new Float32Array(64), haze: { x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 } };
      shows.set(e.id, s);
    }
    return s;
  };
  return {
    kind: UNIT_KIND,
    attach(ctx) {
      offs.push(
        ctx.sim.events.on("shot", (ev) => {
          if (ev.mountId === undefined) return;
          const s = shows.get(ev.mountId);
          if (s) s.kick = 1;
        }),
      );
    },
    update(_ctx, f) {
      for (const s of shows.values()) {
        s.kick *= Math.exp(-KICK.rate * f.dt);
        s.t += f.dt;
      }
    },
    draw(ctx, f, e, pose, out, cam) {
      const look = UNIT_LOOKS.find(e.def);
      if (!look) return;
      const s = showOf(e, pose);
      if (look.vehicle) drawVehicle(ctx, e, pose, s, look.vehicle, out, cam);
      else if (look.drone) drawDrone(ctx, e, pose, s, look.drone, out, cam, f.dt);
      s.x = pose.x;
      s.y = pose.y;
      s.angle = pose.angle;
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

/** Its side's livery: the look's paint for its team, else the first civilian colour. */
function livery(ctx: ClientContext, look: VehicleLook, team: number): readonly [number, number, number] {
  const def = ctx.sim.state.teams[team]?.def;
  return (def ? look.liveries[def] : undefined) ?? look.civilian[0]!;
}

function drawVehicle(ctx: ClientContext, e: Known<UnitEntity>, pose: Pose, s: Show, v: NonNullable<UnitLook["vehicle"]>, out: DrawLists, cam: CameraView): void {
  const look = VEHICLE_LOOKS.find(v.look);
  if (!look) return;
  const { x, y } = pose;
  const yaw = pose.angle;
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  // The road it covered since the last frame, along its nose: its wheels turn by it.
  const fwd = (x - s.x) * c + (y - s.y) * n;
  s.wheel = (s.wheel + fwd / look.wheelRadius) % (Math.PI * 2);
  // Its sun shadow: the look's capsules along the hull.
  let k = 0;
  for (const cap of look.shadow) {
    s.shadow.set([x + c * cap.a.x - n * cap.a.y, y + n * cap.a.x + c * cap.a.y, cap.a.z, cap.r, x + c * cap.b.x - n * cap.b.y, y + n * cap.b.x + c * cap.b.y, cap.b.z, 0], k);
    k += 8;
  }
  drawShadow(out, cam, s.shadow, look.shadow.length, x, y, 0, 1, RING.None, NO_PAINT);
  const ex = s.extra;
  ex.fill(0);
  ex[3] = s.wheel;
  const paint = livery(ctx, look, e.team);
  ex[8] = paint[0];
  ex[9] = paint[1];
  ex[10] = paint[2];
  placeOn(wheels, x, y, 0, yaw, ex, 0.55);
  drawModel(out, cam, modelRow(look.wheels), wheels, VEHICLE_ORDER.wheels);
  placeOn(body, x, y, 0, yaw, ex, 0);
  bodyAnim[0] = 0;
  bodyAnim[1] = ctx.sim.rules.dark > 0.5 ? 1 : 0;
  drawModel(out, cam, modelRow(look.body), body, VEHICLE_ORDER.body);
  // The gun on its pintle, turned to its aim, kicked back along it.
  const m = e.mounts[0];
  const aim = m ? m.yaw : yaw;
  const px = x + c * v.pintle.x - n * v.pintle.y;
  const py = y + n * v.pintle.x + c * v.pintle.y;
  const back = s.kick * KICK.back;
  gun.x = px - Math.cos(aim) * back;
  gun.y = py - Math.sin(aim) * back;
  gun.z = v.pintle.z;
  gun.yaw = aim;
  gun.pitch = 0;
  gun.roll = 0;
  gun.scale = -1;
  gunAnim[3] = m?.item.heat ?? 0;
  gun.anim2 = MAG_IN;
  gun.baseX = px;
  gun.baseY = py;
  gun.floor = v.pintle.z;
  gun.shadow = 0;
  drawModel(out, cam, modelRow(v.gun.model), gun, VEHICLE_ORDER.gun);
  const heat = m?.item.heat ?? 0;
  if (v.gun.haze && heat > HAZE.from) {
    const h = s.haze;
    h.x = px + Math.cos(aim) * HAZE.ahead;
    h.y = py + Math.sin(aim) * HAZE.ahead;
    h.radius = v.gun.haze.radius * (0.8 + 0.4 * heat);
    h.strength = HAZE.strength * ((heat - HAZE.from) / (1 - HAZE.from));
    out.shocks.push(h);
  }
}

function placeOn(p: typeof body, x: number, y: number, z: number, yaw: number, ex: Float32Array, shadow: number): void {
  p.x = p.baseX = x;
  p.y = p.baseY = y;
  p.z = z;
  p.yaw = yaw;
  p.pitch = 0;
  p.roll = 0;
  p.scale = 1;
  p.anim2 = ex;
  p.floor = 0;
  p.shadow = shadow;
}

function drawDrone(ctx: ClientContext, e: Known<UnitEntity>, pose: Pose, s: Show, d: NonNullable<UnitLook["drone"]>, out: DrawLists, cam: CameraView, dt: number): void {
  const look = DRONE_LOOKS.find(d.look);
  if (!look) return;
  const scale = look.scale * d.scale;
  const z = Math.max(pose.z, e.z);
  // It leans into its turn, as hard as it turns.
  const turn = dt > 0 ? wrap(pose.angle - s.angle) / dt : 0;
  const want = Math.max(-AIR.most, Math.min(AIR.most, turn * AIR.lean));
  s.roll += (want - s.roll) * Math.min(1, dt * 6);
  s.spin = (s.spin + AIR.strobe * dt) % (Math.PI * 200);
  const aloft = droneAloft("fly", z, out.overheadTop);
  shadowOf(ctx, out, pose, z, look, scale);
  air.x = air.baseX = pose.x;
  air.y = air.baseY = pose.y;
  air.z = air.floor = z;
  air.yaw = pose.angle;
  air.pitch = -0.12;
  air.roll = s.roll;
  air.scale = scale;
  airAnim[0] = 0;
  airAnim[1] = 0.88 + 0.12 * Math.sin(s.t * 3.2);
  airAnim[2] = s.spin;
  airAnim[3] = 0;
  air.anim2 = NO_ANIM2;
  air.shadow = 0;
  air.aloft = aloft;
  drawModel(out, cam, modelRow(look.model), air, DRONE_ORDER.body);
  // Its nav lights (red left, green right) and the strobe blinking at its tail, brighter at night.
  const night = ctx.sim.rules.dark;
  const c = Math.cos(pose.angle);
  const n = Math.sin(pose.angle);
  const r = look.lights.glow * scale;
  const arm = NAV.front * 0.175 * scale;
  const strength = 0.35 + night * 0.65;
  for (const [side, color] of [[-1, RED], [1, GREEN]] as const) {
    droneGlow(out, pose.x + (c - n * side) * arm, pose.y + (n + c * side) * arm, z + NAV.z * scale, color, r, strength, 1.3, aloft);
  }
  if (s.t % look.lights.every < look.lights.lit) droneGlow(out, pose.x + c * NAV.strobe.x * scale, pose.y + n * NAV.strobe.x * scale, z + NAV.strobe.z * scale, WHITE, r * 1.4, strength * 1.4, 1.3, aloft);
}

const wrap = (a: number): number => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/** Its shadow on the ground under it, down the sun's direction, larger than it (it reads from above). */
function shadowOf(ctx: ClientContext, out: DrawLists, pose: Pose, z: number, look: DroneLook, scale: number): void {
  const sun = out.sky.sunDir;
  if (sun[2] < 0.05) return;
  const ground = ctx.sim.map.groundAt(pose.x, pose.y);
  const h = z - ground;
  const sx = pose.x - (sun[0] / sun[2]) * h;
  const sy = pose.y - (sun[1] / sun[2]) * h;
  const r = 0.36 * scale * AIR.shadow + h * 0.03 + 0.1;
  P0[0] = pose.x;
  P0[1] = pose.y;
  P0[2] = z;
  P0[3] = pose.angle;
  P1[0] = 0;
  P1[1] = scale * AIR.shadow;
  P1[2] = ground;
  P1[3] = 0.85;
  P2[0] = P2[1] = P2[2] = P2[3] = 0;
  out.entities.add("drone", sx, sy, ground + 0.005, 0, r, r, DRONE_ORDER.shadow, P0, P1, P2);
}
