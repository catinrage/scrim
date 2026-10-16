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
 *  - tased: down on its knees, rigid and arched, the fists clenched in, shaking (shock.ts);
 *  - standing still, its aim still and its hands idle, it breathes: the
 *    chest heaves, the upper body and the gun sway a centimetre (the gun
 *    still pointing where it aims), now and then a weight shift or a glance
 *    (breath.ts);
 *  - with a bearing (a thief's, a guard's: bearing.ts, rig-manner.ts): empty
 *    hands that swing with the stride, a torch in the off hand, a sidearm
 *    drawn from its holster; at work on a spot in the world (a lock, a pair
 *    of wrists: work.ts) it turns to it, kneels and brings both hands to it;
 *    bound, it is on its knees, its wrists behind its back (bound.ts);
 *  - hands up: both empty hands high either side of the head (hands-up.ts).
 *
 * Time comes from the frame (slow-motion scaled dt and the interpolated sim
 * time), so the rig is smooth at any frame rate and in slow motion.
 * Deterministic: the same inputs give the same poses. A living rig allocates
 * nothing per frame: it writes one live pose in place (body.ts LivePose) with
 * kept scratch (the arms: rig-arms.ts); a flashed body's layer and a fall's
 * frames are poses of their own while they play.
 */
import { angleDiff, clamp, damp, dampAngle, smoothstep } from "../../core/math";
import type { ItemId } from "../../sim/items/types";
import type { ReloadStage } from "../../sim/state";
import { itemAnchors, lookOf } from "../looks";
import { actionLayer, actionPose, createActions, type ActionState } from "./actions";
import { CROUCH_POSE, crouchEase, crouchFeet, pelvisDropOf, stillOf } from "./crouch";
import { blindLayer, easeBlind } from "./blind";
import { easeShock, shockLayer } from "./shock";
import { BREATH, breathPose, createBreath, handsBusy, stepBreath, type BreathInput } from "./breath";
import { BODY, clonePose, restPose, type LivePose, type RigInput, type RigPose } from "./body";
import { boundLayer, easeBound } from "./bound";
import { easeHandsUp, handsUpLayer } from "./hands-up";
import { bendSpine, manner, mannerArms, mannerHands, mannerInto, mannerState, noManner, offYawOf, resetManner, stepManner } from "./rig-manner";
import { deathPose, FALL_TIME, type DeathInfo, type FallLay } from "./death";
import { carryGait, createGait, gaitPhase, snapGait, stepGait, type Gait, type GaitInput, type GaitPhase } from "./gait";
import { holdOf } from "./holds";
import { armsInput, armsState, poseArms } from "./rig-arms";
import { poseLegs } from "./rig-legs";
import { poseRideLegs, rideHips } from "./ride";
import { hipTarget, limitTwist, spring1, spring2, stepSpring1, stepSpring2, type HipChoice } from "./torso";
import { inFrameTo, normTo, offsetTo, set3, type MutV3 } from "./vec";
import { easeShake, easeShield, shakeAt, thrustAt } from "./shield-arm";

/** The channels that are work on a building (sim/build/types.ts WORK): the hands go at it the same way for each. */
const BUILDING_WORK: ReadonlySet<string> = new Set(["build", "repair", "dismantle"]);

export type { RigInput } from "./body";

/** How fast a hold that rises goes up to its raised spot and back (1/s: about a fifth of a second). */
const RAISE_RATE = 14;
/** Recoil impulse per metre of the weapon's kick (m/s per m). */
const KICK_IMPULSE = 62;
/** A heavy gait's footfall: how hard each `dip` m kicks the body's drop spring (m/s per m). */
const DIP_KICK = 22;

/** The feet's rest spots `rest`, `k` times as far apart (into `out`). */
function widen(rest: readonly (readonly [number, number])[], k: number, out: [number, number][]): readonly (readonly [number, number])[] {
  for (let i = 0; i < 2; i++) {
    const a = rest[i] ?? [0, i === 0 ? -0.12 : 0.12];
    out[i]![0] = a[0];
    out[i]![1] = a[1] * k;
  }
  return out;
}

/** From this long after the blow (s) the fall lies still: its last pose is kept (death.ts FALL_TIME, and a margin). */
const SETTLED = FALL_TIME + 0.05;

// Scratch for `update` (never re-entered): the body's spot, the lean, the flinch, the head's base.
const BASE: MutV3 = { x: 0, y: 0, z: 0 };
const LEAN: MutV3 = { x: 0, y: 0, z: 0 };
const FLINCH: MutV3 = { x: 0, y: 0, z: 0 };
const HEAD_BASE: MutV3 = { x: 0, y: 0, z: 0 };
const SHAKE: MutV3 = { x: 0, y: 0, z: 0 };
const SPINE = { forward: 0, rise: 0 };

export class SoldierRig {
  readonly actions: ActionState = createActions();
  /** The pose last computed: the live one while it stands (written in place every frame), a fall's, a flash's. */
  pose: RigPose;
  /** The pose a living rig writes in place. */
  private readonly live: LivePose;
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
  private death: (DeathInfo & { at: number }) | null = null;
  /** The fall's last pose, once it lies still (null: still falling, or standing). */
  private fallen: RigPose | null = null;
  /** Getting up (a body raised: `onRise`): the fall it is played back along, since when, and for how long (s). */
  private rise: { angle: number; room?: number; back?: number; side?: readonly [number, number]; at: number; time: number } | null = null;
  /** Kept between frames, written in place: the action layer, the hips' choice, the gait's input and phase, the arms. */
  private readonly layer = actionPose();
  private readonly hip: HipChoice = { yaw: 0, backward: false };
  private readonly gaitIn: GaitInput = { x: 0, y: 0, vx: 0, vy: 0, hipYaw: 0, rest: BODY.feetSquare, dt: 0, stride: 1 };
  private readonly phase: GaitPhase = { foot: -1, t: 0 };
  private readonly hands = armsState();
  private readonly arms = armsInput(this.layer, holdOf(undefined));
  /** Blindness, eased (blind.ts). */
  private blind = 0;
  /** A current's convulsion, eased (shock.ts). */
  private shock = 0;
  /** A riot shield it carries, eased: 1 up .. 0 slung, -1 none; a chainsaw's shake, eased (rig/shield-arm.ts). */
  private shieldUp = -1;
  private shake = 0;
  /** Idle breathing (breath.ts): its state, what it asks of this frame and what it adds to the pose (reused). */
  private readonly breath = createBreath();
  private readonly breathIn: BreathInput = { dt: 0, time: 0, idle: false, run: 0, crouch: 0, seed: 0 };
  private readonly breathOut = breathPose();
  /** The aim last frame (NaN: none yet) and how fast it turns (rad/s, eased): turning it is aiming, no idle. */
  private lastAim = Number.NaN;
  private aimRate = 0;
  /** The crouched stance's rest spots for the boots (crouch.ts crouchFeet; reused). */
  private readonly crouchRest: [number, number][] = [
    [0, 0],
    [0, 0],
  ];
  /** Its bearing, the work its hands are at and a cued reach, as they stand (rig-manner.ts), and what they ask this frame. */
  private readonly manner = mannerState();
  private readonly now = manner();
  /** How far it is bound, eased (bound.ts). */
  private bound = 0;
  /** How far its hands are up, eased (hands-up.ts). */
  private up = 0;
  /** How far what it holds is raised to its hold's `raised` spot (binoculars to the eyes), eased. */
  private raise = 0;
  /** A heavy gait's dip as each boot lands (rig/gait-styles.ts): the spring, and the boots set down so far. */
  private readonly dip = spring1();
  private plants = 0;
  /** A heavy gait's stance (the feet's rest spots, widened). */
  private readonly wideRest: [number, number][] = [
    [0, 0],
    [0, 0],
  ];
  /** Astride a saddle last frame (rig/ride.ts): off it, it stands where it stepped down. */
  private riding = false;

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
    this.live = clonePose(restPose(x, y, aim));
    this.pose = this.live;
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
    this.hands.placed = false;
    this.death = null;
    this.fallen = null;
    this.rise = null;
    this.blind = 0;
    this.shock = 0;
    this.shieldUp = -1;
    this.shake = 0;
    this.breath.still = this.breath.weight = this.breath.exertion = 0;
    this.lastAim = Number.NaN;
    this.aimRate = 0;
    resetManner(this.manner);
    this.bound = 0;
    this.up = 0;
    this.raise = 0;
    this.dip.v = this.dip.dv = 0;
  }

  // ------------------------------------------------------------------ events

  /**
   * Through a portal (the portal gun): carried from (x, y) to (x2, y2) and turned by `turn` — its feet and stride,
   * its velocity, lean and hips with it, as if the floor had moved under it — neither stood square (a snap) nor
   * stretched across the jump.
   */
  onTransit(x: number, y: number, x2: number, y2: number, turn: number): void {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const carry = (px: number, py: number, out: { x: number; y: number }): void => {
      out.x = x2 + c * (px - x) - s * (py - y);
      out.y = y2 + s * (px - x) + c * (py - y);
    };
    const at = { x: 0, y: 0 };
    carry(this.lastX, this.lastY, at);
    this.lastX = at.x;
    this.lastY = at.y;
    const turnV = (vx: number, vy: number): [number, number] => [c * vx - s * vy, s * vx + c * vy];
    [this.vx, this.vy] = turnV(this.vx, this.vy);
    [this.ax, this.ay] = turnV(this.ax, this.ay);
    for (const sp of [this.lean, this.flinch, this.headFlinch]) {
      [sp.x, sp.y] = turnV(sp.x, sp.y);
      [sp.vx, sp.vy] = turnV(sp.vx, sp.vy);
    }
    this.hipYaw += turn;
    carryGait(this.gait, carry, turn);
  }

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

  onSwitch(at: number, from: ItemId | null, to: ItemId | null, drawTime: number): void {
    this.actions.draw = { at, dur: drawTime, from, to };
    this.actions.reload = null;
    this.actions.pin = null;
    this.actions.charge = null;
    this.actions.toggle = null;
    this.actions.kit = null;
  }

  /** A charge (a revolver's hammer) began building, or was let go of: the hammer comes back with it, or falls. */
  onCharge(at: number, stage: "start" | "full" | "cancel", item: ItemId): void {
    if (stage === "start") this.actions.charge = { at, item };
    else if (stage === "cancel") this.actions.charge = null;
  }

  /**
   * A channel began on `item` in mode `mode` (a toggle taking `time` s; a blade's wind-up), or ended: the hands work it
   * meanwhile — a toggle of the item in hand (a suppressor), a blade raised for its blow, or a channel on the kit its
   * look says how to work (`hands`: a bandage, a medkit, a crate, a mask, goggles; `on`: the worn thing is on now, so
   * it is coming off).
   */
  onBusy(at: number, what: string, state: "start" | "done" | "cancel", item: ItemId, time: number, mode: number, on = false): void {
    if (what === "melee") {
      // A chop wound up: the arm goes up (it falls on the chop's own `melee`; called off, it comes down again).
      this.actions.windup = state === "start" ? { at, dur: time } : state === "cancel" ? null : this.actions.windup;
      return;
    }
    // Work on a building is done the same way with or without a tool in the hand (sim/build/labour.ts).
    const hands = BUILDING_WORK.has(what) ? "work" : lookOf(item)?.channel?.hands;
    if (hands) {
      this.actions.kit = state === "start" ? { at, dur: time, hands, off: on } : null;
      return;
    }
    if (what !== "toggle") return;
    this.actions.toggle = state === "start" ? { at, dur: time, item, mode } : null;
  }

  /**
   * A blast vest arming (sim/armour/vest.ts): its trigger up in the off fist for the `time` s of the hold (and a
   * moment over: it goes off at the end), or — `time` 0: let go of, or gone off — the hands back to what they held.
   */
  onTrigger(at: number, time: number): void {
    if (time > 0) this.actions.kit = { at, dur: time + 0.25, hands: "trigger", off: false };
    else if (this.actions.kit?.hands === "trigger") this.actions.kit = null;
  }

  /** A swing (`item`: what swung it — a shield's bash thrusts the plate, rig/shield-arm.ts; anything else swings the blade in hand). */
  onMelee(at: number, heavy: boolean, item?: ItemId): void {
    if (lookOf(item)?.swing === "bash") this.actions.bash = at;
    else this.actions.melee = { at, heavy };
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
   * turned along a wall, with the room there), which keeps it on its own floor, short of walls; `rate` times as fast
   * as a shot body (a blast's: rig/death.ts BLAST_FALL).
   */
  onDeath(at: number, angle: number, lay?: FallLay, rate = 1): void {
    if (this.death) return;
    // From the pose as it stood (a copy: the live one is written again once it stands up elsewhere).
    this.death = { from: clonePose(this.pose), angle: lay?.angle ?? angle, seed: this.seed, at, room: lay?.room, back: lay?.back, side: lay?.side, rate };
    this.fallen = null;
  }

  /**
   * It gets up off the floor (a body raised: the sim's `raise`): from `at`, over `time` s, the fall of a body that
   * went down there along `angle` — or along `lay`, as the floor let it lie (rig/fall-room.ts) — played backwards,
   * from lying still to the pose it stands in.
   */
  onRise(at: number, angle: number, time: number, lay?: FallLay): void {
    this.rise = { angle: lay?.angle ?? angle, room: lay?.room, back: lay?.back, side: lay?.side, at, time: Math.max(time, 1e-3) };
  }

  /** Is it still getting up (`onRise`)? */
  get rising(): boolean {
    return this.rise !== null;
  }

  // ------------------------------------------------------------------ update

  /**
   * The pose this frame. A living rig writes it into its one live pose
   * (body.ts LivePose: the same object every frame, nothing allocated): copy
   * it (`clonePose`) to keep it past the next update.
   */
  update(inp: RigInput): RigPose {
    const dt = Math.max(0, inp.dt);
    if (this.death) return this.fall(inp.time);
    // Astride a saddle (a quad's: rig/ride.ts) — and off it, on its feet where it stepped down.
    const ride = inp.ride ?? null;
    if (Math.hypot(inp.x - this.lastX, inp.y - this.lastY) > Math.max(1, dt * 12) || (!ride && this.riding)) this.snap(inp.x, inp.y, inp.aim);
    this.riding = ride !== null;
    this.trackVelocity(inp.x, inp.y, dt);
    // Its bearing, the work its hands are at, a cued reach (rig-manner.ts): which way the body faces, whether a
    // sidearm is out of its holster, how far down it kneels. Without any of them: the aim, what is in hand, nothing.
    // (How far it is bound, eased: bound.ts — the layer below, and its turn away from whoever binds it.)
    this.bound = easeBound(this.bound, inp.bound ?? 0, dt);
    const m = stepManner(this.manner, inp, this.actions, dt, this.seed, this.bound, this.now);
    const aim = m.aim;
    const layer = actionLayer(this.actions, inp.time, m.inHand, inp.grenadeHold, this.layer);
    if (m.on) mannerHands(this.manner, m, layer, this.hands, inp, dt);
    const shown = layer.shown;
    // How what is shown is held (its look's hold style and offset; empty hands as a grenade's, the left hand free —
    // a bearing's own way with empty hands).
    const look = lookOf(shown);
    const hold = shown === null && m.bearing ? m.bearing.empty : holdOf(look);
    // (A rider is carried: its legs and its body do not go at the speed it goes.)
    const speed = ride ? 0 : Math.hypot(this.vx, this.vy);
    const moving = smoothstep(0.25, 0.9, speed);
    const run = smoothstep(2.6, 4.4, speed);
    // Crouched: everything below bends toward CROUCH_POSE by this much (crouch.ts).
    // Down on one knee for a kit action (a crate set down) as much as the stance says.
    const c = crouchEase(Math.max(inp.crouch ?? 0, layer.kneel, m.kneel));
    const bobShare = (1 - (1 - CROUCH_POSE.bob) * c) * m.bob;
    // Standing still, its aim still, its hands idle, it breathes (breath.ts): out of step with the others.
    if (dt > 0) this.aimRate = damp(this.aimRate, Number.isNaN(this.lastAim) ? 0 : Math.abs(angleDiff(this.lastAim, inp.aim)) / dt, 12, dt);
    this.lastAim = inp.aim;
    const bi = this.breathIn;
    bi.dt = dt;
    bi.time = inp.time;
    bi.idle = moving < 0.02 && this.aimRate < BREATH.turn && !((inp.scope ?? 0) > 0) && !handsBusy(this.actions, inp.time, inp.grenadeHold) && (inp.blind ?? 0) < 0.05 && !m.busy;
    bi.run = run;
    bi.crouch = c;
    bi.seed = this.seed;
    bi.rate = m.bearing?.breath?.rate;
    bi.size = m.bearing?.breath?.size;
    const br = stepBreath(this.breath, bi, this.breathOut);

    // Springs: lean into acceleration (and a little into a run), flinch, recoil.
    // (Standing idle, the upper body's slow sway leans it too: the head, the chest and the gun ride it.)
    // (A rider leans into its turn instead, as its seat says.)
    let leanX = (ride ? -Math.sin(ride.heading) * ride.side : clamp(this.ax * 0.004, -0.09, 0.09) + clamp(this.vx * 0.012, -0.06, 0.06)) + Math.cos(inp.aim) * br.swayFwd - Math.sin(inp.aim) * br.swaySide;
    let leanY = (ride ? Math.cos(ride.heading) * ride.side : clamp(this.ay * 0.004, -0.09, 0.09) + clamp(this.vy * 0.012, -0.06, 0.06)) + Math.sin(inp.aim) * br.swayFwd + Math.cos(inp.aim) * br.swaySide;
    // Dazed (P7d: a status's wobble), the upper body reels in a slow loop, out of step with the others.
    const sway = inp.sway ?? 0;
    if (sway > 0) {
      leanX += Math.sin(inp.time * 2.3 + this.seed * 6.3) * sway * 0.6;
      leanY += Math.cos(inp.time * 1.7 + this.seed * 4.1) * sway * 0.6;
    }
    stepSpring2(this.lean, leanX, leanY, 70, 10, dt);
    stepSpring2(this.flinch, 0, 0, 170, 9, dt);
    stepSpring2(this.headFlinch, 0, 0, 150, 7, dt);
    stepSpring1(this.kick, 0, 900, 40, dt);
    const kick = this.kick.v;

    // Shoulders to the aim, hips to the movement, the spine twisting between.
    // A blow twists the shoulders away from it (the flinch's sideways part, across the aim).
    const flinchTwist = clamp((Math.cos(aim) * this.flinch.y - Math.sin(aim) * this.flinch.x) * 3.5, -0.5, 0.5);
    // (A bearing eases the shoulders' and hips' turn between what it holds and empty hands, and counter-turns the
    // shoulders with the arms' swing: rig-manner.ts.)
    const holdYaw = m.bearing ? m.turn : hold.shoulderYaw;
    const stanceYaw = m.bearing ? m.stance : hold.stanceYaw;
    const shoulderYaw = aim + holdYaw + layer.twist + kick * 2.5 + flinchTwist + m.twist;
    const hip = hipTarget(aim + holdYaw, stanceYaw - holdYaw, Math.atan2(this.vy, this.vx), speed, this.backward, this.hip);
    this.backward = ride ? false : hip.backward;
    // (Astride a saddle, the hips face along the hull, turned toward the aim as far as the seat lets them.)
    this.hipYaw = limitTwist(shoulderYaw, dampAngle(this.hipYaw, ride ? rideHips(ride, shoulderYaw) : hip.yaw, 9, dt));

    // Feet.
    // Crouched and still, a kneel (the rear knee down, its shin back); crouch-walking, a low squat (crouch.ts).
    const still = stillOf(moving);
    const kneel = c * still;
    const drop = pelvisDropOf(c, still);
    const heavy = inp.gait;
    // (Astride a saddle: no steps — its boots rest where the seat puts them.)
    const swing = ride ? 0 : this.stepFeet(inp, hold, c, kneel, moving, run, bobShare, aim, speed, m, dt);

    // Pelvis: sways over the standing foot, bobs with the stride, sinks at a run, never out of the legs' reach.
    const p = this.live;
    // (Reaching for a far spot its hands work at, the hips go forward over the front foot: m.shift.)
    const base = set3(BASE, inp.x + Math.cos(aim) * m.shift, inp.y + Math.sin(aim) * m.shift, 0);
    const lean = set3(LEAN, this.lean.x, this.lean.y, 0);
    const height = BODY.pelvisHeight - BODY.runCrouch * run - 0.02 * moving + 0.025 * swing * moving * bobShare * (heavy?.bob ?? 1) - drop;
    // The legs (rig-legs.ts): the pelvis within their reach of the planted boots, the hips, knees and ankles — or on a
    // saddle, its boots on their rests (rig/ride.ts).
    if (ride) poseRideLegs(p, this.hipYaw, base, lean, ride);
    else poseLegs(p, this.gait.feet, this.hipYaw, base, lean, this.sway + br.hipShift, height, kneel, Math.max(0, -this.dip.v));
    const pelvis = p.pelvis;
    const fl = this.gait.feet[0];
    const fr = this.gait.feet[1];

    // Torso and head ride the pelvis, lean, flinch and recoil.
    const flinch = set3(FLINCH, this.flinch.x, this.flinch.y, 0);
    const kickBack = set3(this.arms.kickBack, -Math.cos(aim) * kick, -Math.sin(aim) * kick, 0);
    // Crouched, the torso hunches and leans in over the gun, the head low and forward (a bearing's run, a load on
    // the back and a spot the hands work at lean it further: m.hunch).
    const upright = CROUCH_POSE.lean * c + br.swell;
    const bent = m.hunch * run + m.lean + (ride ? ride.hunch : 0);
    const rise = BODY.chestRise + (CROUCH_POSE.chestRise - BODY.chestRise) * c + br.lift;
    // The spine keeps its length as the manner bends it further (rig-manner.ts `bendSpine`): the chest comes down as
    // it goes forward, and no further than a back bends.
    const spine = bent > 0 ? bendSpine(upright, rise, bent, SPINE) : null;
    const hunch = spine ? spine.forward : upright;
    const chestRise = spine ? spine.rise : rise;
    const sink = rise - chestRise;
    // A weight shift moves the hips more than the chest: half of it comes back above them.
    const settle = br.hipShift * 0.5;
    const chest = set3(
      p.chest,
      pelvis.x + lean.x * 0.7 + Math.cos(shoulderYaw) * hunch + Math.sin(this.hipYaw) * settle + flinch.x + kickBack.x * 0.3,
      pelvis.y + lean.y * 0.7 + Math.sin(shoulderYaw) * hunch - Math.cos(this.hipYaw) * settle + flinch.y + kickBack.y * 0.3,
      pelvis.z + chestRise + flinch.z + 0,
    );
    const headUp = BODY.headHeight - BODY.pelvisHeight;
    set3(HEAD_BASE, pelvis.x + lean.x, pelvis.y + lean.y, pelvis.z);
    inFrameTo(p.head, HEAD_BASE, shoulderYaw, 0.01 + CROUCH_POSE.headLean * c + (hunch - upright) * 1.15 + m.headDown, 0, headUp + (CROUCH_POSE.headAbove - headUp) * c + br.lift + br.shoulders - sink - m.headDown);
    offsetTo(p.head, p.head, this.headFlinch.x + flinch.x * 0.5 + kickBack.x * 0.5, this.headFlinch.y + flinch.y * 0.5 + kickBack.y * 0.5, 0);
    const roll = kick * 1.2;
    const top = BODY.shoulderHeight - BODY.pelvisHeight - BODY.chestRise;
    // Up the spine, which leans forward crouched: the shoulders further in than the chest.
    const shoulderFwd = CROUCH_POSE.shoulderLean * c;
    // (A breath widens them a hair.)
    const half = BODY.shoulderHalfWidth + br.spread;
    inFrameTo(p.shoulderL, chest, shoulderYaw, shoulderFwd, -half, top + br.shoulders + roll * BODY.shoulderHalfWidth);
    inFrameTo(p.shoulderR, chest, shoulderYaw, shoulderFwd, half, top + br.shoulders - roll * BODY.shoulderHalfWidth);

    // The weapon and the arms (rig-arms.ts): the hold's grip spot in the aim frame, moved by the action and riding
    // the torso (down with it crouched).
    const a = this.arms;
    const handsForward = CROUCH_POSE.handsForward;
    const dx = Math.cos(aim) * handsForward * c;
    const dy = Math.sin(aim) * handsForward * c;
    const dz = -drop - CROUCH_POSE.handsHunch * c;
    // A running chainsaw buzzes the hands and the saw (rig/shield-arm.ts).
    this.shake = easeShake(this.shake, inp.shake ?? 0, dt);
    const buzz = shakeAt(this.shake, inp.time, this.seed, SHAKE);
    set3(a.frame, base.x + dx + (lean.x * 0.8 + flinch.x * 0.8) + buzz.x, base.y + dy + (lean.y * 0.8 + flinch.y * 0.8) + buzz.y, base.z + dz + buzz.z);
    a.aim = aim;
    // (At work the gun in hand is the tool, pointed where the body faces — not at the player's own aim point.)
    a.aimX = m.working > 0 ? inp.x + Math.cos(aim) * 4 : inp.aimX;
    a.aimY = m.working > 0 ? inp.y + Math.sin(aim) * 4 : inp.aimY;
    a.dt = dt;
    a.kick = kick;
    // The gun rides the step, and the chest's breath (and the idle's sway, through the lean); it keeps pointing at the aim.
    a.bob = -0.012 * swing * moving + br.lift * 0.6;
    a.swayPitch = br.gunPitch;
    a.shown = shown;
    a.look = look;
    a.hold = hold;
    a.inHand = inp.inHand;
    a.mode = inp.mode;
    a.mount = inp.mount ?? null;
    a.empty = inp.empty ?? false;
    // Looking through it (its scope up): a hold that rises goes up to the eyes (binoculars), and comes down again.
    this.raise = damp(this.raise, (inp.scope ?? 0) > 0 && hold.raised ? 1 : 0, RAISE_RATE, dt);
    a.raise = this.raise;
    // A riot shield up on the off arm, or slung (rig/shield-arm.ts); a bash thrusts it out.
    this.shieldUp = easeShield(this.shieldUp, inp.shield, dt);
    const bash = this.actions.bash;
    const thrust = bash !== null ? thrustAt(inp.time - bash) : 0;
    a.shield = this.shieldUp;
    a.thrust = thrust;
    a.turn = inp.shieldTurn ?? 0;
    // A bearing's free hands, a torch under the gun, the hands at a spot in the world (rig-manner.ts).
    if (m.on) mannerInto(this.manner, m, a, pelvis, this.hipYaw, inp, this.seed);
    else noManner(a);
    poseArms(p, this.hands, a);
    p.offYaw = offYawOf(this.manner, m, p.handL, inp);
    p.shield = this.shieldUp >= 0 ? this.shieldUp : undefined;
    p.shieldThrust = thrust;
    p.shieldTurn = a.turn;

    p.x = inp.x;
    p.y = inp.y;
    p.aim = aim;
    p.hipYaw = this.hipYaw;
    if (c > 0) normTo(p.chestForward, Math.cos(shoulderYaw), Math.sin(shoulderYaw), -CROUCH_POSE.chestDip * c);
    else set3(p.chestForward, Math.cos(shoulderYaw), Math.sin(shoulderYaw), 0);
    p.shoulderRoll = roll;
    p.headYaw = aim + (shoulderYaw - aim) * 0.3 + br.glance + (sway > 0 ? Math.sin(inp.time * 2.9 + this.seed * 3.7) * sway * 2.5 : 0) + m.look;
    p.bob = (swing - 0.5) * 0.03 * moving;
    if (!ride) {
      p.footYawL = fl.yaw;
      p.footYawR = fr.yaw;
      p.toes = kneel;
    }
    p.fallen = 0;
    this.pose = p;
    // Getting up (`onRise`): the fall from this very pose, played backwards — nothing else is laid over it meanwhile.
    const up = this.rise;
    if (up) {
      const u = (inp.time - up.at) / up.time;
      if (u < 1) return (this.pose = deathPose({ from: p, angle: up.angle, seed: this.seed, room: up.room, back: up.back, side: up.side }, FALL_TIME * (1 - Math.max(0, u))));
      this.rise = null;
    }
    // Flashed: the off-hand over the eyes, the head turned away, a stagger (a pose of its own while it lasts).
    this.blind = easeBlind(this.blind, inp.blind ?? 0, dt);
    if (this.blind > 1e-3) this.pose = blindLayer(p, { amount: this.blind, toFlash: inp.toFlash ?? null, time: inp.time, seed: this.seed });
    // Tased: rigid, arched back, the fists clenched in, shaking (a layer of its own while it lasts: shock.ts).
    this.shock = easeShock(this.shock, inp.shock ?? 0, dt);
    if (this.shock > 1e-3) this.pose = shockLayer(this.pose, { amount: this.shock, time: inp.time, seed: this.seed });
    // Hands up (the sim's `handsUp`): both empty hands high either side of the head (hands-up.ts).
    this.up = easeHandsUp(this.up, inp.handsUp ?? 0, dt);
    if (this.up > 1e-3) this.pose = handsUpLayer(this.pose, this.up, inp.time, this.seed);
    // Bound (cuffed, or the cuffs going on): on its knees, the wrists drawn behind its back (bound.ts).
    if (this.bound > 1e-3) this.pose = boundLayer(this.pose, this.bound);
    return this.pose;
  }

  /**
   * The fall at `time`: a pose a frame while it lasts, then the one it came to rest in, kept (death.ts). A fallen rig
   * needs nothing else: a body whose soldier is back plays its fall on by this alone (the soldier system's corpses).
   * A standing rig: its pose as it is.
   */
  fall(time: number): RigPose {
    const d = this.death;
    if (!d) return this.pose;
    const t = Math.max(0, time - d.at) * (d.rate ?? 1);
    this.pose = t >= SETTLED ? (this.fallen ??= deathPose(d, t)) : deathPose(d, t);
    return this.pose;
  }

  /**
   * The boots' steps this frame (gait.ts): toward where the body goes, at the stance and stride its crouch, its hold
   * and a heavy gait give; each footfall's jolt; a bearing's arms swinging with them; the hips' sway over the standing
   * foot. The stride's swing now (0 between steps .. 1 mid-step).
   */
  private stepFeet(inp: RigInput, hold: ReturnType<typeof holdOf>, c: number, kneel: number, moving: number, run: number, bobShare: number, aim: number, speed: number, m: ReturnType<typeof stepManner>, dt: number): number {
    const gi = this.gaitIn;
    gi.x = inp.x;
    gi.y = inp.y;
    gi.vx = this.vx;
    gi.vy = this.vy;
    gi.hipYaw = this.hipYaw;
    gi.rest = crouchFeet(hold.bladed && moving < 0.5 ? BODY.feetBladed : BODY.feetSquare, c, kneel, this.crouchRest);
    gi.dt = dt;
    gi.stride = 1 - (1 - CROUCH_POSE.stride) * c;
    // A heavy gait (an armour's: rig/gait-styles.ts): wider, its own stride, swing, lift and footfall.
    const heavy = inp.gait;
    if (heavy) gi.rest = widen(gi.rest, heavy.stance, this.wideRest);
    gi.stride *= heavy?.stride ?? 1;
    gi.swing = heavy?.swing;
    gi.lift = heavy?.lift;
    gi.slam = heavy?.slam;
    stepGait(this.gait, gi);
    // Each boot it sets down jolts the body: it drops, and springs back.
    if (this.gait.plants !== this.plants) {
      this.plants = this.gait.plants;
      this.dip.dv -= (heavy?.dip ?? 0) * DIP_KICK * moving;
    }
    stepSpring1(this.dip, 0, 420, 26, dt);
    const phase = gaitPhase(this.gait, this.phase);
    const swing = phase.foot >= 0 ? Math.sin(Math.PI * phase.t) : 0;
    if (m.bearing) mannerArms(this.manner, m.bearing, this.gait.feet[0].t, speed, gi.stride ?? 1, moving, run, c, angleDiff(aim, this.hipYaw), inp.lit ?? false, dt);
    this.sway = damp(this.sway, phase.foot < 0 ? 0 : (phase.foot === 0 ? 1 : -1) * swing * 0.028 * moving * bobShare * (heavy?.sway ?? 1), 14, dt);
    return swing;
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
