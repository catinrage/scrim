/**
 * The `drone` kind's renderer (docs/tracks/drone.md; P7c's recipe): a quadcopter where it flies or lies, from its look
 * (client/looks/drone/looks.ts), drawn larger than life (its look's `scale`) with the model shader:
 *
 * - its airframe turned where it faces, leaning into each push (the sim's `ax`, `ay`, eased: it tips its nose down
 *   to speed up, back to brake, rolls into a turn), its rotors spinning — their blur, the blades strobing round, a
 *   little faster as it works — or stopped: spinning up at launch, winding down as it lands; tumbling as it falls,
 *   askew where it broke;
 * - its grenades in the clamp's two jaws, as many as it still carries (two at most: the rest wait behind them);
 * - its lights: the nav lights (red left, green right) and the white strobe blinking at the tail, each a halo that
 *   reads — and blooms — at night;
 * - its shadow, cast by the sun on the ground under it (it reads where it is from above), softer the higher it flies;
 * - its pilot's controller, in the pilot's hands.
 *
 * In the air above every block and canopy it is drawn aloft (EntityDraw.aloft): last, over the walls, the roofs, the
 * palms' crowns, the awnings and the particles under it, its rotors' blur and its lights too (the playtest: over a wall
 * or a roof only its frame showed — the blur wrote the floor's depth, and the canopies were drawn after it); its
 * shadow stays on the ground, under them.
 *
 * Its own pilot sees it on the feed too (the playtest: the quad must show in flight — the feed's camera flies well above
 * it, a chase view). The fog of war: an enemy's airframe, lights and shadow only where the local eye sees it (an
 * enemy's drone overhead is seen from nearly anywhere in play), a friend's always; an enemy pilot's controller only
 * with its pilot seen.
 */
import { DRONES } from "../../sim/content";
import { DRONE, flying, LEG } from "../../sim/drone/drone";
import { CLEAR_HEIGHT } from "../../sim/drone/flight";
import type { DroneEntity, DroneMode } from "../../sim/drone/types";
import { eyeHeight } from "../../sim/stance";
import { friendly } from "../../sim/teams/teams";
import type { CameraView } from "../../render/frame";
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import { DRONE_LOOKS, type DroneLook } from "../looks/drone-looks";
import { CLAMP, MOTORS, NAV } from "../looks/drone/models";
import { NO_ANIM2, drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { livePose } from "../rig/anchors";
import { DRAW_SCALE } from "../rig/space";
import { darkness } from "../sky";
import type { ClientContext, FrameInfo } from "../system";
import { feedShows } from "../systems/drone-view";
import type { EntityRenderer } from "./types";
import type { Known, KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** Draw orders: its shadow on the ground (with the soldiers' shadows), the airframe and its grenades over the soldiers. */
export const DRONE_ORDER = { shadow: 4.2, body: 6.4, grenade: 6.39, controller: 6.1, glow: 6.5 } as const;
/** Its shadow is drawn this much larger than the airframe: it reads from above. */
const SHADOW_SCALE = 1.35;
/** How quickly its lean follows its push (1/s), its rotors spin up and wind down (1/s). */
const EASE = { lean: 7, power: 2.2 } as const;
/** The nav lights' and the strobe's colours (linear, HDR). */
const RED = [3.2, 0.25, 0.12] as const;
const GREEN = [0.3, 2.6, 0.55] as const;
const WHITE = [3.4, 3.4, 3.2] as const;

interface DroneDraw {
  pitch: number;
  roll: number;
  /** Rotor strobe angle (rad), and how hard its motors turn (0 stopped .. 1 flying). */
  spin: number;
  power: number;
  /** Its own clock (s): the strobe's blink, a fall's tumble. */
  t: number;
}

const place = placeOf();
const anim: [number, number, number, number] = [0, 0, 0, 0];
place.anim = anim;
const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
const P2 = [0, 0, 0, 0];

export function droneRenderer(): EntityRenderer<Known<DroneEntity>> {
  const draws = new Map<number, DroneDraw>();
  const drawOf = (id: number): DroneDraw => {
    let d = draws.get(id);
    if (!d) {
      d = { pitch: 0, roll: 0, spin: (id * 1.37) % 6.28, power: 0, t: 0 };
      draws.set(id, d);
    }
    return d;
  };

  return {
    kind: DRONE.id,
    update(ctx, f) {
      const dt = f.dt;
      for (const e of ctx.sim.world.all(DRONE)) {
        const d = drawOf(e.id);
        const look = DRONE_LOOKS.get(e.def);
        d.t += dt;
        // Its motors: spinning up at launch (over its spin-up), turning while it flies, winding down on the ground.
        const def = DRONES.get(e.def);
        const want = e.mode === "launch" ? Math.min(1, e.timer / def.spinUp) : flying(e.mode) ? 1 : e.mode === "fall" ? 0.35 : 0;
        d.power += (want - d.power) * Math.min(1, dt * (want > d.power ? 8 : EASE.power));
        const work = Math.min(1, Math.hypot(e.ax, e.ay) / def.accel);
        d.spin = (d.spin + look.strobe * d.power * (0.85 + 0.3 * work) * dt) % (Math.PI * 200);
        // Its lean: into the push (nose down to speed up), eased; a fall tumbles it; a wreck lies askew.
        let pitch = 0;
        let roll = 0;
        if (e.mode === "fall") {
          pitch = Math.sin(d.t * 6.3) * 0.55;
          roll = Math.sin(d.t * 4.9 + 1) * 0.7;
        } else if (e.mode === "wreck") {
          pitch = -0.18;
          roll = 0.42;
        } else {
          const c = Math.cos(e.angle);
          const s = Math.sin(e.angle);
          const fwd = e.ax * c + e.ay * s;
          const side = -e.ax * s + e.ay * c;
          pitch = clamp(-fwd * look.lean, look.leanMax);
          roll = clamp(-side * look.lean, look.leanMax);
        }
        const k = Math.min(1, dt * (e.mode === "wreck" ? 20 : EASE.lean));
        d.pitch += (pitch - d.pitch) * k;
        d.roll += (roll - d.roll) * k;
      }
    },
    visible: () => true,
    draw(ctx, f, e, pose, out, cam) {
      const look = DRONE_LOOKS.get(e.def);
      const d = drawOf(e.id);
      // Its own pilot sees it on the feed as anyone does: the feed's camera is well above it.
      const own = e.seats[0] === ctx.localId && feedShows(e);
      if (own || seenOrFriendly(ctx, e, pose)) {
        const aloft = droneAloft(e.mode, pose.z, out.overheadTop);
        drawShadow(ctx, out, cam, e, pose, look);
        drawAirframe(out, cam, e, pose, d, look, aloft);
        drawGrenades(out, cam, e, pose, d, look, aloft);
        if (d.power > 0.05 || flying(e.mode)) drawLights(ctx, out, e, pose, d, look, aloft);
      }
      drawController(ctx, f, out, cam, e, look);
    },
    forget(id) {
      draws.delete(id);
    },
    reset() {
      draws.clear();
    },
    held: () => draws.size,
  };
}

const clamp = (v: number, max: number): number => Math.max(-max, Math.min(max, v));

/**
 * Is a drone at height `z` aloft — in the air above everything under it: every block and pole top (CLEAR_HEIGHT) and
 * every canopy drawn this frame (`overheadTop`, DrawLists: the world's systems draw them first)? Then the whole quad is
 * drawn over them (EntityDraw.aloft); climbing past a palm's crown, or on the ground, it is drawn with the soldiers.
 */
export function droneAloft(mode: DroneMode, z: number, overheadTop: number): boolean {
  return (flying(mode) || mode === "fall") && z > Math.max(CLEAR_HEIGHT, overheadTop);
}

/** Its pilot is drawn for the local player (itself, a friend; an enemy only where the eye sees it, eye to eye). */
function pilotShown(ctx: ClientContext, s: KnownSoldier): boolean {
  const vis = ctx.visibility;
  if (!vis.enabled || s.id === ctx.localId) return true;
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (!me || friendly(ctx.sim.state, me, s)) return true;
  return vis.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
}

/** An enemy's drone is drawn where the local eye sees it; a friend's always. */
function seenOrFriendly(ctx: ClientContext, e: Known<DroneEntity>, pose: Pose): boolean {
  const vis = ctx.visibility;
  if (!vis.enabled) return true;
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (!me || e.team < 0 || friendly(ctx.sim.state, me, e)) return true;
  return vis.canSee(pose.x, pose.y, pose.z);
}

/** The airframe where it is: its lean, its rotors (spinning or stopped), its strobe's blink. */
function drawAirframe(out: DrawLists, cam: CameraView, e: Known<DroneEntity>, pose: Pose, d: DroneDraw, look: DroneLook, aloft: boolean): void {
  const spinning = d.power > 0.04;
  place.x = pose.x;
  place.y = pose.y;
  place.z = pose.z;
  place.yaw = pose.angle;
  place.pitch = d.pitch;
  place.roll = d.roll;
  place.scale = look.scale;
  anim[0] = 0;
  anim[1] = flying(e.mode) && d.t % look.lights.every < look.lights.lit ? 1 : 0;
  anim[2] = spinning ? d.spin : 0;
  anim[3] = 0;
  place.anim2 = NO_ANIM2;
  place.baseX = pose.x;
  place.baseY = pose.y;
  place.floor = pose.z;
  // Down on the ground its skids leave a contact shadow; in the air the sun's shadow is its own draw.
  place.shadow = pose.z < LEG + 0.3 ? 0.35 : 0;
  place.aloft = aloft;
  drawModel(out, cam, modelRow(spinning ? look.model : look.still), place, DRONE_ORDER.body);
}

/** Its grenades in the clamp's two jaws, as many as it still carries up to two (left first), turned and tipped with it. */
function drawGrenades(out: DrawLists, cam: CameraView, e: Known<DroneEntity>, pose: Pose, d: DroneDraw, look: DroneLook, aloft: boolean): void {
  if (e.bombs <= 0 || e.mode === "wreck") return;
  const row = modelRow(look.grenade);
  const c = Math.cos(pose.angle);
  const s = Math.sin(pose.angle);
  const sc = look.scale;
  for (let i = 0; i < Math.min(2, e.bombs); i++) {
    const side = i === 0 ? -1 : 1;
    const lx = CLAMP.x * sc;
    const ly = side * CLAMP.y * sc;
    // Tipped with the airframe: a lean moves the clamp under it a little.
    const lz = CLAMP.z * sc + lx * Math.sin(d.pitch) - ly * Math.sin(d.roll);
    place.x = pose.x + c * lx - s * ly;
    place.y = pose.y + s * lx + c * ly;
    place.z = pose.z + lz;
    place.yaw = pose.angle;
    place.pitch = d.pitch;
    place.roll = d.roll;
    place.scale = sc;
    anim[0] = anim[1] = anim[2] = anim[3] = 0;
    place.anim2 = NO_ANIM2;
    place.baseX = pose.x;
    place.baseY = pose.y;
    place.floor = pose.z;
    place.shadow = 0;
    place.aloft = aloft;
    drawModel(out, cam, row, place, DRONE_ORDER.grenade);
  }
}

/** Its nav lights (red left, green right) and the strobe's blink: halos, strongest at night. */
function drawLights(ctx: ClientContext, out: DrawLists, e: Known<DroneEntity>, pose: Pose, d: DroneDraw, look: DroneLook, aloft: boolean): void {
  const night = darkness(ctx.settings.timeOfDay);
  // By day a small LED barely shows against the sun; at night it is what shows of it.
  const strength = (0.06 + 0.94 * night * night) * Math.min(1, d.power * 1.5 + (flying(e.mode) ? 0.3 : 0));
  const c = Math.cos(pose.angle);
  const s = Math.sin(pose.angle);
  const sc = look.scale;
  const r = look.lights.glow * (0.8 + 0.4 * night);
  for (const [mx, my] of MOTORS) {
    const lx = mx * NAV.front * sc;
    const ly = my * NAV.front * sc;
    glow(out, pose.x + c * lx - s * ly, pose.y + s * lx + c * ly, pose.z + NAV.z * sc + 0.06, my < 0 ? RED : GREEN, r, strength * 0.75, 2.2, aloft);
  }
  if (flying(e.mode) && d.t % look.lights.every < look.lights.lit) {
    const lx = NAV.strobe.x * sc;
    glow(out, pose.x + c * lx, pose.y + s * lx, pose.z + NAV.strobe.z * sc + 0.06, WHITE, r * 2.2, strength * 1.3, 2.5, aloft);
  }
}

/** A light's halo (the drone shader's glow mode), additive (aloft: drawn last, with the airframe). */
function glow(out: DrawLists, x: number, y: number, z: number, col: readonly [number, number, number], r: number, strength: number, core: number, aloft: boolean): void {
  P0[0] = x;
  P0[1] = y;
  P0[2] = z;
  P0[3] = 0;
  P1[0] = 1;
  P1[1] = 0;
  P1[2] = 0;
  P1[3] = strength;
  P2[0] = col[0];
  P2[1] = col[1];
  P2[2] = col[2];
  P2[3] = core;
  out.entities.add("drone", x, y, z, 0, r, r, DRONE_ORDER.glow, P0, P1, P2, undefined, undefined, true).aloft = aloft;
}

/** Its shadow cast by the sun on the ground under it (none at night, none when it lies there: its skids'). */
function drawShadow(ctx: ClientContext, out: DrawLists, cam: CameraView, e: Known<DroneEntity>, pose: Pose, look: DroneLook): void {
  const sun = out.sky.sunDir;
  if (sun[2] < 0.05 || e.mode === "wreck" || e.mode === "idle") return;
  const ground = ctx.sim.map.groundAt(pose.x, pose.y);
  const h = pose.z - ground;
  if (h < LEG + 0.2) return;
  // Where the shadow lies: down the sun's direction from the drone to the ground.
  const sx = pose.x - (sun[0] / sun[2]) * h;
  const sy = pose.y - (sun[1] / sun[2]) * h;
  const r = 0.36 * look.scale * SHADOW_SCALE + h * 0.03 + 0.1;
  P0[0] = pose.x;
  P0[1] = pose.y;
  P0[2] = pose.z;
  P0[3] = pose.angle;
  // Drawn a little larger than the airframe (it reads where it is from above), as dark as the sun makes it.
  P1[0] = 0;
  P1[1] = look.scale * SHADOW_SCALE;
  P1[2] = ground;
  P1[3] = 0.85;
  out.entities.add("drone", sx, sy, ground + 0.005, 0, r, r, DRONE_ORDER.shadow, P0, P1);
  void cam;
}

const hands = { x: 0, y: 0, z: 0 };

/** Its pilot's controller, in the pilot's hands (the soldier system's pose this frame), tipped up toward its face. */
function drawController(ctx: ClientContext, _f: FrameInfo, out: DrawLists, cam: CameraView, e: Known<DroneEntity>, look: DroneLook): void {
  const pilot = e.seats[0] ?? -1;
  if (pilot < 0) return;
  const rig = livePose(pilot);
  const s = ctx.sim.soldier(pilot);
  if (!rig || !s?.alive || !pilotShown(ctx, s)) return;
  hands.x = ((rig.handL.x + rig.handR.x) / 2) * DRAW_SCALE.xy;
  hands.y = ((rig.handL.y + rig.handR.y) / 2) * DRAW_SCALE.xy;
  hands.z = ((rig.handL.z + rig.handR.z) / 2) * DRAW_SCALE.z;
  place.x = hands.x;
  place.y = hands.y;
  place.z = hands.z + 0.01;
  place.yaw = rig.aim;
  place.pitch = 0.55;
  place.roll = 0;
  place.scale = -1;
  anim[0] = anim[1] = anim[2] = anim[3] = 0;
  place.anim2 = NO_ANIM2;
  place.baseX = s.x;
  place.baseY = s.y;
  place.floor = 0;
  place.shadow = 0;
  place.aloft = false;
  drawModel(out, cam, modelRow(look.controller), place, DRONE_ORDER.controller);
}
