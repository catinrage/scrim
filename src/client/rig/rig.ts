/**
 * The soldier rig (PLAN §5 "The soldier: how the body moves"): computed on
 * the CPU every frame from the interpolated sim position, the aim and the
 * sim's events, like Sonic Sense's Warden legs; the shader draws the parts
 * between the joints it returns.
 *
 *  - legs follow movement (gait.ts), torso follows aim: the hips turn toward
 *    the movement, the shoulders toward the aim, the spine twists between;
 *  - hip sway and a head bob with each step, a lean into acceleration, a
 *    flinch spring on hits and a recoil kick on shots;
 *  - two-bone arms from the shoulders to the weapon's grips (holds.ts), with
 *    keyframed reloads, switches, knife swings and throws (actions.ts);
 *  - crouched (the sim's Soldier.crouch, eased): the pelvis low, knees bent,
 *    the torso leaning in, the head and the gun down with it (crouch.ts);
 *  - death: a fall along the killing blow (death.ts);
 *  - flashed: the off-hand over the eyes, the head turned away (blind.ts);
 *  - standing still with idle hands, it breathes: millimetres of chest, a
 *    slight sway of the gun, now and then a weight shift or a glance
 *    (breath.ts).
 *
 * Time comes from the frame (slow-motion scaled dt and the interpolated sim
 * time), so the rig is smooth at any frame rate and in slow motion.
 * Deterministic: the same inputs give the same poses.
 */
import { angleDiff, clamp, damp, dampAngle, smoothstep } from "../../core/math";
import type { ItemId } from "../../sim/items/types";
import type { ReloadStage } from "../../sim/state";
import { itemAnchors, lookOf } from "../looks";
import { actionLayer, createActions, type ActionState } from "./actions";
import { CROUCH_POSE, crouchEase, crouchFeet, kneelPole, pelvisDropOf, stillOf } from "./crouch";
import { blindLayer, easeBlind } from "./blind";
import { breathPose, createBreath, handsBusy, stepBreath, type BreathInput } from "./breath";
import { BODY, MAG_STATE, restPose, type RigPose } from "./body";
import { deathPose, type DeathInfo, type FallLay } from "./death";
import { createGait, gaitPhase, snapGait, stepGait, type Gait } from "./gait";
import { holdOf, weaponPoint } from "./holds";
import { solveTwoBone } from "./ik";
import type { HandBlend, HandRef } from "./keys";
import { hipTarget, limitTwist, spring1, spring2, stepSpring1, stepSpring2 } from "./torso";
import { add, inFrame, mix3, norm, toFrame, v3, type V3 } from "./vec";
import type { GunOffset } from "./reloads";

export interface RigInput {
  /** Interpolated position on the floor. */
  x: number;
  y: number;
  /** Aim angle, and the point aimed at (the gun converges on it). */
  aim: number;
  aimX: number;
  aimY: number;
  /** The item in hand (its look says how it is held; the soldier system passes only items with a look), null: none. */
  inHand: ItemId | null;
  /** The mode the item in hand is in (`ItemDef.modes`' index: its model may differ — a suppressor on or off). */
  mode?: number;
  /** A pinned grenade is held (1 full throw, 2 lob). */
  grenadeHold: number;
  /** Interpolated sim time (s) and slow-motion scaled seconds since the last frame. */
  time: number;
  dt: number;
  /** How blind a flashbang left it (its `blinded` status, sim/damage/status.ts `blindness`: 0..1), and the world angle toward that flash (blind.ts). */
  blind?: number;
  toFlash?: number | null;
  /** How far down it is (Soldier.crouch, interpolated: 0 standing .. 1 crouched; crouch.ts eases it). */
  crouch?: number;
  /**
   * Seated at a mount (sim/seats/: an M2's spade grips, a mortar's tube): where its hands go (body space), the left
   * and the right — its own item stays unseen (`inHand` null). Absent: its own hands.
   */
  mount?: MountHands | null;
}

/** Where a seated soldier's hands hold its mount (body space). */
export interface MountHands {
  readonly left: V3;
  readonly right: V3;
}

/** Recoil impulse per metre of the weapon's kick (m/s per m). */
const KICK_IMPULSE = 62;
/** Hands and gun ease toward their keyed spots at this rate (1/s), in the aim frame. */
const HAND_RATE = 22;

export class SoldierRig {
  readonly actions: ActionState = createActions();
  pose: RigPose;
  private gait: Gait;
  private hipYaw: number;
  private backward = false;
  private vx = 0;
  private vy = 0;
  private ax = 0;
  private ay = 0;
  private lastX: number;
  private lastY: number;
  private sway = 0;
  private readonly lean = spring2();
  private readonly flinch = spring2();
  private readonly headFlinch = spring2();
  private readonly kick = spring1();
  private gun: GunOffset = { forward: 0, right: 0, up: 0, yaw: 0, pitch: 0 };
  private handL: V3 | null = null;
  private handR: V3 | null = null;
  private death: (DeathInfo & { at: number }) | null = null;
  /** Blindness, eased (blind.ts). */
  private blind = 0;
  /** Idle breathing (breath.ts): its state, what it asks of this frame and what it adds to the pose (reused). */
  private readonly breath = createBreath();
  private readonly breathIn: BreathInput = { dt: 0, time: 0, idle: false, run: 0, crouch: 0, seed: 0 };
  private readonly breathOut = breathPose();
  /** The crouched stance's rest spots for the boots (crouch.ts crouchFeet; reused). */
  private readonly crouchRest: [number, number][] = [
    [0, 0],
    [0, 0],
  ];

  constructor(
    readonly id: number,
    x: number,
    y: number,
    aim: number,
  ) {
    this.lastX = x;
    this.lastY = y;
    this.hipYaw = aim;
    this.gait = createGait(x, y, aim, BODY.feetSquare);
    this.pose = restPose(x, y, aim);
  }

  /** Stable per-soldier random 0..1. */
  get seed(): number {
    const h = Math.sin(this.id * 12.9898 + 78.233) * 43758.5453;
    return h - Math.floor(h);
  }

  get dead(): boolean {
    return this.death !== null;
  }

  /** How much it breathes idly now (breath.ts: 0 moving or busy, 1 standing still a while). */
  get breathing(): number {
    return this.breath.weight;
  }

  /** Stand at (x, y) at once: feet at rest, springs still (spawn, teleport). */
  snap(x: number, y: number, aim: number): void {
    this.lastX = x;
    this.lastY = y;
    this.vx = this.vy = this.ax = this.ay = 0;
    this.hipYaw = aim;
    this.backward = false;
    snapGait(this.gait, x, y, aim, BODY.feetSquare);
    for (const s of [this.lean, this.flinch, this.headFlinch]) s.x = s.y = s.vx = s.vy = 0;
    this.kick.v = this.kick.dv = 0;
    this.handL = this.handR = null;
    this.death = null;
    this.blind = 0;
    this.breath.still = this.breath.weight = this.breath.exertion = 0;
  }

  // ------------------------------------------------------------------ events

  onSpawn(x: number, y: number, aim: number): void {
    this.snap(x, y, aim);
    Object.assign(this.actions, createActions());
  }

  onShot(at: number, weapon: ItemId): void {
    this.actions.shot = { at, weapon };
    // The hammer falls.
    this.actions.charge = null;
    // The gun kicks back by its model's anchors (nothing for an item without a look).
    this.kick.dv += (itemAnchors(weapon)?.kick ?? 0) * KICK_IMPULSE;
  }

  onReload(at: number, weapon: ItemId, stage: ReloadStage | "done" | "cancel"): void {
    if (stage === "done" || stage === "cancel" || stage === "idle") this.actions.reload = null;
    else this.actions.reload = { stage, stageStart: at, weapon };
  }

  onSwitch(at: number, from: ItemId | null, to: ItemId, drawTime: number): void {
    this.actions.draw = { at, dur: drawTime, from, to };
    this.actions.reload = null;
    this.actions.pin = null;
    this.actions.charge = null;
    this.actions.toggle = null;
  }

  /** A charge (a revolver's hammer) began building, or was let go of: the hammer comes back with it, or falls. */
  onCharge(at: number, stage: "start" | "full" | "cancel", item: ItemId): void {
    if (stage === "start") this.actions.charge = { at, item };
    else if (stage === "cancel") this.actions.charge = null;
  }

  /** A channel began on `item` in mode `mode` (a toggle taking `time` s), or ended: the hands work it meanwhile. */
  onBusy(at: number, what: string, state: "start" | "done" | "cancel", item: ItemId, time: number, mode: number): void {
    if (what !== "toggle") return;
    this.actions.toggle = state === "start" ? { at, dur: time, item, mode } : null;
  }

  onMelee(at: number, heavy: boolean): void {
    this.actions.melee = { at, heavy };
  }

  onPin(at: number, lob: boolean): void {
    this.actions.pin = { at, lob };
  }

  onThrow(at: number, lob: boolean, kind: ItemId): void {
    this.actions.thrown = { at, lob, kind };
    this.actions.pin = null;
  }

  /** A blow travelling along `angle` (rad): the torso and head flinch away from it. */
  onHit(angle: number, damage: number): void {
    const push = Math.min(3.2, 0.9 + damage * 0.035);
    this.flinch.vx += Math.cos(angle) * push;
    this.flinch.vy += Math.sin(angle) * push;
    this.headFlinch.vx += Math.cos(angle) * push * 1.5;
    this.headFlinch.vy += Math.sin(angle) * push * 1.5;
  }

  /**
   * The killing blow landed, travelling along `angle`: the body goes down along it — or along `lay` (rig/fall-room.ts:
   * turned along a wall, with the room there), which keeps it on its own floor, short of walls.
   */
  onDeath(at: number, angle: number, lay?: FallLay): void {
    if (this.death) return;
    this.death = { from: this.pose, angle: lay?.angle ?? angle, seed: this.seed, at, room: lay?.room, back: lay?.back, side: lay?.side };
  }

  // ------------------------------------------------------------------ update

  update(inp: RigInput): RigPose {
    const dt = Math.max(0, inp.dt);
    if (this.death) {
      this.pose = deathPose(this.death, Math.max(0, inp.time - this.death.at));
      return this.pose;
    }
    if (Math.hypot(inp.x - this.lastX, inp.y - this.lastY) > Math.max(1, dt * 12)) this.snap(inp.x, inp.y, inp.aim);
    this.trackVelocity(inp.x, inp.y, dt);
    const layer = actionLayer(this.actions, inp.time, inp.inHand, inp.grenadeHold);
    const shown = layer.shown;
    // How what is shown is held (its look's hold style and offset; empty hands as a grenade's, the left hand free).
    const look = lookOf(shown);
    const hold = holdOf(look);
    const speed = Math.hypot(this.vx, this.vy);
    const moving = smoothstep(0.25, 0.9, speed);
    const run = smoothstep(2.6, 4.4, speed);
    // Crouched: everything below bends toward CROUCH_POSE by this much (crouch.ts).
    const c = crouchEase(inp.crouch ?? 0);
    const bobShare = 1 - (1 - CROUCH_POSE.bob) * c;
    // Standing still with idle hands, it breathes (breath.ts): millimetres, out of step with the others.
    const bi = this.breathIn;
    bi.dt = dt;
    bi.time = inp.time;
    bi.idle = moving < 0.02 && !handsBusy(this.actions, inp.time, inp.grenadeHold) && (inp.blind ?? 0) < 0.05;
    bi.run = run;
    bi.crouch = c;
    bi.seed = this.seed;
    const br = stepBreath(this.breath, bi, this.breathOut);

    // Springs: lean into acceleration (and a little into a run), flinch, recoil.
    const leanX = clamp(this.ax * 0.004, -0.09, 0.09) + clamp(this.vx * 0.012, -0.06, 0.06);
    const leanY = clamp(this.ay * 0.004, -0.09, 0.09) + clamp(this.vy * 0.012, -0.06, 0.06);
    stepSpring2(this.lean, leanX, leanY, 70, 10, dt);
    stepSpring2(this.flinch, 0, 0, 170, 9, dt);
    stepSpring2(this.headFlinch, 0, 0, 150, 7, dt);
    stepSpring1(this.kick, 0, 900, 40, dt);
    const kick = this.kick.v;

    // Shoulders to the aim, hips to the movement, the spine twisting between.
    // A blow twists the shoulders away from it (the flinch's sideways part, across the aim).
    const flinchTwist = clamp((Math.cos(inp.aim) * this.flinch.y - Math.sin(inp.aim) * this.flinch.x) * 3.5, -0.5, 0.5);
    const shoulderYaw = inp.aim + hold.shoulderYaw + layer.twist + kick * 2.5 + flinchTwist;
    const hip = hipTarget(inp.aim + hold.shoulderYaw, hold.stanceYaw - hold.shoulderYaw, Math.atan2(this.vy, this.vx), speed, this.backward);
    this.backward = hip.backward;
    this.hipYaw = limitTwist(shoulderYaw, dampAngle(this.hipYaw, hip.yaw, 9, dt));

    // Feet.
    // Crouched and still, a kneel (the rear knee down, its shin back); crouch-walking, a low squat (crouch.ts).
    const still = stillOf(moving);
    const kneel = c * still;
    const drop = pelvisDropOf(c, still);
    const rest = crouchFeet(hold.bladed && moving < 0.5 ? BODY.feetBladed : BODY.feetSquare, c, kneel, this.crouchRest);
    stepGait(this.gait, { x: inp.x, y: inp.y, vx: this.vx, vy: this.vy, hipYaw: this.hipYaw, rest, dt, stride: 1 - (1 - CROUCH_POSE.stride) * c });
    const phase = gaitPhase(this.gait);
    const swing = phase.foot >= 0 ? Math.sin(Math.PI * phase.t) : 0;
    this.sway = damp(this.sway, phase.foot < 0 ? 0 : (phase.foot === 0 ? 1 : -1) * swing * 0.028 * moving * bobShare, 14, dt);

    // Pelvis: sways over the standing foot, bobs with the stride, sinks at a run, never out of the legs' reach.
    const base = v3(inp.x, inp.y, 0);
    const lean = v3(this.lean.x, this.lean.y, 0);
    let pelvis = inFrame(base, this.hipYaw, 0, this.sway + br.hipShift, BODY.pelvisHeight - BODY.runCrouch * run - 0.02 * moving + 0.025 * swing * moving * bobShare - drop);
    pelvis = add(pelvis, v3(-lean.x * 0.15, -lean.y * 0.15, 0));
    const hipAt = (side: number, p: V3): V3 => inFrame(p, this.hipYaw, 0, side * BODY.hipHalfWidth, 0);
    const [fl, fr] = this.gait.feet;
    const ankleL = v3(fl.x, fl.y, BODY.ankleHeight + fl.lift);
    const ankleR = v3(fr.x, fr.y, BODY.ankleHeight + fr.lift + CROUCH_POSE.toesUp * kneel);
    pelvis = v3(pelvis.x, pelvis.y, Math.min(pelvis.z, reachHeight(hipAt(-1, pelvis), ankleL), reachHeight(hipAt(1, pelvis), ankleR)));
    const hipL = hipAt(-1, pelvis);
    const hipR = hipAt(1, pelvis);
    const legL = solveTwoBone(hipL, ankleL, BODY.thigh, BODY.shin, kneePole(fl.yaw));
    const legR = solveTwoBone(hipR, ankleR, BODY.thigh, BODY.shin, kneelPole(kneePole(fr.yaw), fr.yaw, kneel));

    // Torso and head ride the pelvis, lean, flinch and recoil.
    const flinch = v3(this.flinch.x, this.flinch.y, 0);
    const kickBack = v3(-Math.cos(inp.aim) * kick, -Math.sin(inp.aim) * kick, 0);
    // Crouched, the torso hunches and leans in over the gun, the head low and forward.
    const hunch = CROUCH_POSE.lean * c + br.swell;
    const chestRise = BODY.chestRise + (CROUCH_POSE.chestRise - BODY.chestRise) * c + br.lift;
    // A weight shift moves the hips more than the chest: half of it comes back above them.
    const settle = br.hipShift * 0.5;
    const chest = add(
      add(
        v3(pelvis.x + lean.x * 0.7 + Math.cos(shoulderYaw) * hunch + Math.sin(this.hipYaw) * settle, pelvis.y + lean.y * 0.7 + Math.sin(shoulderYaw) * hunch - Math.cos(this.hipYaw) * settle, pelvis.z + chestRise),
        flinch,
      ),
      v3(kickBack.x * 0.3, kickBack.y * 0.3, 0),
    );
    const headUp = BODY.headHeight - BODY.pelvisHeight;
    const head = add(
      inFrame(v3(pelvis.x + lean.x, pelvis.y + lean.y, pelvis.z), shoulderYaw, 0.01 + CROUCH_POSE.headLean * c, 0, headUp + (CROUCH_POSE.headAbove - headUp) * c + br.lift + br.shoulders),
      v3(this.headFlinch.x + flinch.x * 0.5 + kickBack.x * 0.5, this.headFlinch.y + flinch.y * 0.5 + kickBack.y * 0.5, 0),
    );
    const roll = kick * 1.2;
    const top = BODY.shoulderHeight - BODY.pelvisHeight - BODY.chestRise;
    // Up the spine, which leans forward crouched: the shoulders further in than the chest.
    const shoulderFwd = CROUCH_POSE.shoulderLean * c;
    const shoulderL = inFrame(chest, shoulderYaw, shoulderFwd, -BODY.shoulderHalfWidth, top + br.shoulders + roll * BODY.shoulderHalfWidth);
    const shoulderR = inFrame(chest, shoulderYaw, shoulderFwd, BODY.shoulderHalfWidth, top + br.shoulders - roll * BODY.shoulderHalfWidth);

    // The weapon: the hold's grip spot in the aim frame, moved by the action and riding the torso (down with it crouched).
    const down = v3(Math.cos(inp.aim) * CROUCH_POSE.handsForward * c, Math.sin(inp.aim) * CROUCH_POSE.handsForward * c, -drop - CROUCH_POSE.handsHunch * c);
    const frame = add(add(base, down), add(v3(lean.x * 0.8, lean.y * 0.8, 0), v3(flinch.x * 0.8, flinch.y * 0.8, 0)));
    const g = layer.gun;
    this.gun = {
      forward: damp(this.gun.forward, g.forward, HAND_RATE, dt),
      right: damp(this.gun.right, g.right, HAND_RATE, dt),
      up: damp(this.gun.up, g.up, HAND_RATE, dt),
      yaw: damp(this.gun.yaw, g.yaw, HAND_RATE, dt),
      pitch: damp(this.gun.pitch, g.pitch, HAND_RATE, dt),
    };
    // The gun rides the step, and the chest's breath.
    const gunBob = -0.012 * swing * moving + br.lift * 0.6;
    const grip = inFrame(frame, inp.aim, hold.forward + this.gun.forward, hold.right + this.gun.right, hold.up + this.gun.up + gunBob);
    const toAim = Math.hypot(inp.aimX - grip.x, inp.aimY - grip.y) > 1.5 ? Math.atan2(inp.aimY - grip.y, inp.aimX - grip.x) : inp.aim;
    const gunYaw = inp.aim + clamp(angleDiff(inp.aim, toAim), -0.3, 0.3) + hold.yawOffset + this.gun.yaw + kick * 0.5 + br.gunYaw;
    const gunPitch = this.gun.pitch + kick * 1.4 + br.gunPitch;
    const resolve = (ref: HandRef): V3 =>
      ref.frame === "gun" ? weaponPoint(grip, gunYaw, gunPitch, ref.p) : inFrame(frame, inp.aim, ref.p.x, ref.p.y, ref.p.z);
    const blend = (b: HandBlend): V3 => mix3(resolve(b.a), resolve(b.b), b.k);
    const geo = look ? itemAnchors(shown) : undefined;
    let rightT = layer.right ? blend(layer.right) : grip;
    let leftT: V3;
    if (layer.left) leftT = blend(layer.left);
    else if (geo?.support) {
      // The off hand rides a pump (the look's cycle) as it is worked.
      const pump = look?.cycle === "pump" ? layer.action * geo.travel : 0;
      leftT = resolve({ frame: "gun", p: { x: geo.support.x - pump, y: geo.support.y, z: geo.support.z } });
    } else leftT = inFrame(frame, inp.aim, hold.freeHand.x, hold.freeHand.y, hold.freeHand.z);
    if (!shown) rightT = inFrame(frame, inp.aim, 0.12, 0.26, 1.02);
    // Seated at a gun or a tube: the hands on its grips.
    if (inp.mount) {
      leftT = inp.mount.left;
      rightT = inp.mount.right;
    }
    // Ease the hands in the aim frame (turning never drags them), then add the recoil.
    const localL = toFrame(frame, inp.aim, leftT);
    const localR = toFrame(frame, inp.aim, rightT);
    this.handL = this.handL ? mix3(this.handL, localL, 1 - Math.exp(-HAND_RATE * dt)) : localL;
    this.handR = this.handR ? mix3(this.handR, localR, 1 - Math.exp(-HAND_RATE * dt)) : localR;
    const handL = add(inFrame(frame, inp.aim, this.handL.x, this.handL.y, this.handL.z), kickBack);
    const handR = add(inFrame(frame, inp.aim, this.handR.x, this.handR.y, this.handR.z), kickBack);
    // A blade or a grenade rides the right hand itself; a gun sits where the grip is, the hands on it.
    const held = shown !== null && hold.inHand;
    const origin = held ? handR : add(grip, kickBack);
    const armL = solveTwoBone(shoulderL, handL, BODY.upperArm, BODY.forearm, elbowPole(inp.aim, hold.elbowL, -0.85));
    const armR = solveTwoBone(shoulderR, handR, BODY.upperArm, BODY.forearm, elbowPole(inp.aim, hold.elbowR, -0.9));

    this.pose = {
      x: inp.x,
      y: inp.y,
      aim: inp.aim,
      pelvis,
      hipYaw: this.hipYaw,
      chest,
      chestForward: c > 0 ? norm(v3(Math.cos(shoulderYaw), Math.sin(shoulderYaw), -CROUCH_POSE.chestDip * c)) : v3(Math.cos(shoulderYaw), Math.sin(shoulderYaw), 0),
      shoulderRoll: roll,
      head,
      headYaw: inp.aim + (shoulderYaw - inp.aim) * 0.3 + br.glance,
      bob: (swing - 0.5) * 0.03 * moving,
      hipL,
      hipR,
      kneeL: legL.mid,
      kneeR: legR.mid,
      ankleL: legL.end,
      ankleR: legR.end,
      footYawL: fl.yaw,
      footYawR: fr.yaw,
      shoulderL,
      shoulderR,
      elbowL: armL.mid,
      elbowR: armR.mid,
      handL: armL.end,
      handR: armR.end,
      weapon: { id: shown, origin, yaw: gunYaw, pitch: gunPitch, action: layer.action, mag: shown ? layer.mag : MAG_STATE.In, mode: shown !== null && shown === inp.inHand ? (layer.mode ?? inp.mode) : undefined },
      fallen: 0,
      toes: kneel,
    };
    // Flashed: the off-hand over the eyes, the head turned away, a stagger.
    this.blind = easeBlind(this.blind, inp.blind ?? 0, dt);
    if (this.blind > 1e-3) this.pose = blindLayer(this.pose, { amount: this.blind, toFlash: inp.toFlash ?? null, time: inp.time, seed: this.seed });
    return this.pose;
  }

  /** Smoothed velocity and acceleration from the interpolated positions (walls and stops included). */
  private trackVelocity(x: number, y: number, dt: number): void {
    if (dt <= 0) return;
    const rvx = (x - this.lastX) / dt;
    const rvy = (y - this.lastY) / dt;
    this.lastX = x;
    this.lastY = y;
    const vx = damp(this.vx, rvx, 25, dt);
    const vy = damp(this.vy, rvy, 25, dt);
    this.ax = damp(this.ax, (vx - this.vx) / dt, 12, dt);
    this.ay = damp(this.ay, (vy - this.vy) / dt, 12, dt);
    this.vx = vx;
    this.vy = vy;
  }
}

/** Knees bend forward over the boot, a little up. */
const kneePole = (footYaw: number): V3 => norm(v3(Math.cos(footYaw), Math.sin(footYaw), 0.15));

/** Elbow bend direction: `right` across the aim (+ right), `up` (− down). */
function elbowPole(aim: number, right: number, up: number): V3 {
  return norm(v3(-Math.sin(aim) * right, Math.cos(aim) * right, up));
}

/** Highest the hip may be and still reach the ankle with the knee a touch bent. */
function reachHeight(hip: V3, ankle: V3): number {
  const legs = (BODY.thigh + BODY.shin) * 0.985;
  const h = Math.hypot(hip.x - ankle.x, hip.y - ankle.y);
  return ankle.z + Math.sqrt(Math.max(0.04, legs * legs - h * h));
}
