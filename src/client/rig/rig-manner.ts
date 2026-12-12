/**
 * The rig's manner (rig/rig.ts; Heist: the thief and the guard): what a
 * bearing (bearing.ts), a channel worked at a spot in the world and a cued
 * reach (work.ts) ask of the body this frame, gathered in one place so the
 * rig itself stays a soldier's. Four steps a frame, in the rig's order:
 *
 *  1. `stepManner`, before the action layer: which way the body faces (the
 *     aim, the spot its hands work at, or — bound by someone — away from
 *     them), whether a sidearm is out of its holster (what the hands show),
 *     how far it kneels, leans and turns;
 *  2. `mannerHands`, on the action layer: a holstered sidearm out of the
 *     hand, the gun coming up from the holster, the tool shown while it
 *     works; the shoulders' turn eased between what is held and empty hands;
 *  3. `mannerArms`, after the gait: the arms' swing, where free hands hang;
 *  4. `mannerInto`, before the arms are posed: those spots in the world,
 *     the hand on the holster, a torch under the gun, the hands at the work
 *     (a torch held aside and turned onto it: `offYawOf`, once they are).
 *
 * Without a bearing, a work or a cue (`MannerNow.on` false) every number
 * here is the identity — the aim (nobody binding it), what is in hand, 0, 1 —
 * and steps 2–4 are skipped: the pose is what it always was. Nothing
 * allocates.
 */
import { angleDiff, clamp, clamp01, dampAngle, smoothstep } from "../../core/math";
import type { ItemId } from "../../sim/items/types";
import { lookOf } from "../looks";
import type { ActionPose, ActionState } from "./actions";
import { bearingState, BURDEN, freeHands, holsterOffset, inFist, raised, resetBearing, stepBearing, stepDraw, stepSwing, toGrip, type Bearing, type BearingState } from "./bearing";
import { MAG_STATE, type RigInput } from "./body";
import { holdOf } from "./holds";
import { NO_OFFSET, type GunOffset } from "./reloads";
import type { ArmsInput, ArmsState } from "./rig-arms";
import { inFrameTo, mixTo, type MutV3, type V3 } from "./vec";
import { CUE_LEAN, CUE_TWIST, cueState, resetCue, stepCue, stepWork, workFacing, workHands, workReach, WORKS, workState, type CueState, type Reaching, type WorkState } from "./work";

/** What a rig keeps of its manner between frames. */
export interface MannerState {
  bearing: BearingState;
  work: WorkState;
  cue: CueState;
  /** The sidearm was in the fist last frame (the frame it is taken, the gun starts at its holster). */
  hadFist: boolean;
  /** The sidearm that was at the belt when its bearer last had it in hand (null: it was in the fist, or there is none). */
  belted: ItemId | null;
  /** Free hands this frame (the aim frame), and how much of a run the body is at. */
  freeL: MutV3;
  freeR: MutV3;
  run: number;
  crouch: number;
  /** Bound by someone: the facing it was turned to (its back to them), while it has one. */
  facing: number;
  faced: boolean;
}

export const mannerState = (): MannerState => ({
  bearing: bearingState(),
  work: workState(),
  cue: cueState(),
  hadFist: false,
  belted: null,
  freeL: { x: 0, y: 0, z: 0 },
  freeR: { x: 0, y: 0, z: 0 },
  run: 0,
  crouch: 0,
  facing: 0,
  faced: false,
});

/** At ease at once (a spawn, a teleport). */
export function resetManner(st: MannerState): void {
  resetBearing(st.bearing);
  st.work.w = st.work.ramp = 0;
  resetCue(st.cue);
  st.hadFist = false;
  st.belted = null;
  st.run = st.crouch = 0;
  st.faced = false;
}

/** What the manner asks of the body this frame. */
export interface MannerNow {
  /** Any of it applies (a bearing, a work, a cue); false: a soldier, every number below the identity. */
  on: boolean;
  bearing: Bearing | undefined;
  /** Which way the body faces: the aim, turned to the spot its hands work at. */
  aim: number;
  /** What its hands show (null with a sidearm still in its holster). */
  inHand: ItemId | null;
  /** The sidearm's draw (0 holstered .. 1 in its hold), whether what is in hand is one (it holsters), and whether the hand has it. */
  holsters: boolean;
  drawn: number;
  fist: boolean;
  /** What is shown is a gun both hands could hold (not something in the fist itself). */
  gun: boolean;
  /** How much of a work shows (0..1), and whether the hands are at something (no idle breathing). */
  working: number;
  busy: boolean;
  /** Down on a knee at least this far (0..1). */
  kneel: number;
  /** The stride's bob by this (1: a soldier's). */
  bob: number;
  /** The shoulders' and hips' turn off the aim (rad), eased; the shoulders' extra twist (rad). */
  turn: number;
  stance: number;
  twist: number;
  /** The chest leans in: this much at a full run (m), and this much whatever the pace (m); the head hangs (m). */
  hunch: number;
  lean: number;
  headDown: number;
  /** The hips go forward of where the body stands (m, along its facing): a reach for a far spot. */
  shift: number;
  /** The head's turn off the body's facing (rad): a glance where the player aims, a look from side to side. */
  look: number;
  /** How suspicious it shows (0..1; nothing once alarmed). */
  wary: number;
}

export const manner = (): MannerNow => ({
  on: false,
  bearing: undefined,
  aim: 0,
  inHand: null,
  holsters: false,
  drawn: 1,
  fist: true,
  gun: false,
  working: 0,
  busy: false,
  kneel: 0,
  bob: 1,
  turn: 0,
  stance: 0,
  twist: 0,
  hunch: 0,
  lean: 0,
  headDown: 0,
  shift: 0,
  look: 0,
  wary: 0,
});

const REACH: Reaching = { shift: 0, lean: 0 };

/** How long after a round, and a blow, a sidearm still counts as in use (s). */
const USED = { shot: 0.3, melee: 0.6 } as const;
/** Working at a spot, the head turns this much of the way back to where the player aims, at most this far (rad). */
const GLANCE = { share: 0.65, max: 1.1 } as const;
/** The tool shows in the hand once this much of the work does. */
const TOOL_AT = 0.3;
/**
 * Bound by someone, a body is turned until its back is to them: all the way by the time it is this far bound (the
 * first half of the cuffs going on); a new binder's side is followed at this rate (1/s); below `free` it is its own.
 */
const TURN = { by: 0.5, follow: 10, free: 1e-3 } as const;

/**
 * The facing of a body someone binds (`bound`: how far, eased — the rig's): its own aim, turned as the bonds go on
 * until its back is to whoever binds it — its wrists come round to their hands, wherever they came at it from — and
 * kept there while it is bound; free again it turns back the way it went. Its own aim, untouched, with nobody at it.
 */
function boundFacing(st: MannerState, inp: RigInput, bound: number, dt: number): number {
  if (inp.boundFacing !== undefined) {
    st.facing = st.faced ? dampAngle(st.facing, inp.boundFacing, TURN.follow, dt) : inp.boundFacing;
    st.faced = true;
  }
  if (!st.faced) return inp.aim;
  if (bound <= TURN.free) {
    st.faced = false;
    return inp.aim;
  }
  return inp.aim + angleDiff(inp.aim, st.facing) * smoothstep(0, TURN.by, bound);
}

/** Is what is in hand being used now (a reload, a charge, a toggle, a round just fired, a blow)? */
function using(a: Readonly<ActionState>, time: number): boolean {
  if (a.reload || a.charge) return true;
  if (a.toggle && time < a.toggle.at + a.toggle.dur) return true;
  if (a.shot && time - a.shot.at < USED.shot) return true;
  return a.melee !== null && time - a.melee.at < USED.melee;
}

/** Step 1: what the manner asks this frame, into `out` (returned). `seed`: the rig's (its head's rhythm); `bound`: how far it is bound, eased. */
export function stepManner(st: MannerState, inp: RigInput, actions: Readonly<ActionState>, dt: number, seed: number, bound: number, out: MannerNow): MannerNow {
  const bearing = inp.bearing;
  let work = inp.work ?? null;
  // A sidearm stays at the belt until it is wanted — its bearer alarmed, or using it — and goes back there first when
  // its hand is wanted for a work: the work waits for the hand.
  const h = bearing?.holster;
  const hold = h && inp.inHand !== null ? lookOf(inp.inHand)?.hold : undefined;
  out.holsters = h !== undefined && hold !== undefined && h.holds.includes(hold);
  out.drawn = 1;
  out.fist = true;
  out.inHand = inp.inHand;
  if (h && out.holsters) {
    // (Its hand is wanted from the moment a work begins until it is back from it: the last of the work still shows.)
    out.drawn = stepDraw(st.bearing, h, (inp.alert ?? 0) >= h.draw || using(actions, inp.time), work !== null || st.work.ramp > 0, inp.time, dt);
    out.fist = inFist(h, out.drawn);
    st.belted = out.fist ? null : inp.inHand;
    if (!out.fist) out.inHand = null;
    else if (work) work = null;
  } else if (h) {
    // What is in hand is no sidearm: that one is at the belt, and comes from there when it is wanted again.
    st.bearing.drawn = 0;
  }
  const working = stepWork(st.work, work, dt);
  const cue = stepCue(st.cue, inp.cue, inp.time);
  const facing = boundFacing(st, inp, bound, dt);
  out.bearing = bearing;
  out.working = working;
  out.aim = facing;
  out.gun = false;
  out.busy = false;
  out.kneel = 0;
  out.bob = 1;
  out.turn = out.stance = out.twist = out.hunch = out.lean = out.headDown = out.shift = out.look = out.wary = 0;
  out.on = bearing !== undefined || working > 0 || cue.reach > 0 || cue.kneel > 0 || cue.twist > 0;
  if (!out.on) return out;
  out.busy = working > 0 || cue.reach > 0;
  if (working > 0) {
    out.aim = workFacing(st.work, inp.x, inp.y, facing);
    workReach(st.work, inp.x, inp.y, REACH);
    out.lean = REACH.lean * working;
    out.shift = REACH.shift * working;
    // The body faces the work; the head still glances where the player aims.
    out.look = clamp(angleDiff(out.aim, inp.aim), -GLANCE.max, GLANCE.max) * GLANCE.share;
  }
  out.kneel = Math.max(working * WORKS[st.work.style].kneel, cue.kneel);
  // A cued reach is down to the floor: the back bends to it as the hands go.
  out.lean += cue.reach * CUE_LEAN;
  if (cue.twist > 0) out.twist = clamp(angleDiff(out.aim, Math.atan2(cue.y - inp.y, cue.x - inp.x)), -CUE_TWIST, CUE_TWIST) * cue.twist;
  if (!bearing) return out;
  const bs = st.bearing;
  // (The alert and the load run steadily: eased here, they start and stop gently.)
  const wary = smoothstep(0, 1, clamp01(bs.alert)) * (1 - smoothstep(0, 1, clamp01(bs.alert - 1)));
  const load = smoothstep(0, 1, bs.burden);
  out.wary = wary;
  out.twist -= bs.arm * bearing.counter;
  out.hunch = bearing.lean;
  out.lean += BURDEN.hunch * load + bearing.peer * wary + (bearing.stoop ?? 0);
  out.headDown = BURDEN.head * load + (bearing.crane ?? 0);
  out.bob = 1 + BURDEN.bob * load;
  if (wary > 0) out.look += wary * bearing.scan * Math.sin(inp.time * bearing.scanRate * Math.PI * 2 + seed * 6.2832);
  return out;
}

const OFFSET: GunOffset = { ...NO_OFFSET };

/** Nothing in the hands, nothing keyed: the layer of an idle, empty hand. */
function emptyLayer(layer: ActionPose): void {
  layer.shown = null;
  layer.left = layer.right = null;
  layer.twist = 0;
  layer.action = 0;
  layer.mag = MAG_STATE.In;
  layer.crane = 0;
  layer.mode = undefined;
  Object.assign(layer.gun, NO_OFFSET);
}

/**
 * Step 2, on the action layer the rig just made: a sidearm still in its holster is not in the hand, whatever the
 * layer shows; one being drawn comes up from the holster (the eased gun starts there the frame the hand takes it);
 * at work, the tool is what the firing hand shows. Then the bearing's eased values follow what is held now.
 */
export function mannerHands(st: MannerState, m: MannerNow, layer: ActionPose, hands: ArmsState, inp: RigInput, dt: number): void {
  const bearing = m.bearing;
  const h = bearing?.holster;
  if (m.holsters && h) {
    if (!m.fist) emptyLayer(layer);
    else {
      holsterOffset(h, raised(h, m.drawn), OFFSET);
      const g = layer.gun;
      g.forward += OFFSET.forward;
      g.right += OFFSET.right;
      g.up += OFFSET.up;
      g.yaw += OFFSET.yaw;
      g.pitch += OFFSET.pitch;
      if (!st.hadFist) Object.assign(hands.gun, g);
    }
    st.hadFist = m.fist;
  } else {
    st.hadFist = false;
    // Changing from a sidearm that was at the belt: there is none in the hand to lower (the layer shows what was
    // in hand until the change is half done).
    if (st.belted !== null) {
      if (layer.shown === st.belted) emptyLayer(layer);
      else st.belted = null;
    }
  }
  if (m.working > TOOL_AT && st.work.tool !== null) {
    emptyLayer(layer);
    layer.shown = st.work.tool;
  }
  const hold = layer.shown === null && bearing ? bearing.empty : holdOf(lookOf(layer.shown));
  m.gun = layer.shown !== null && !hold.inHand;
  if (!bearing) return;
  stepBearing(st.bearing, inp.alert ?? 0, inp.burden ?? 0, hold, dt);
  m.turn = st.bearing.turn;
  m.stance = st.bearing.stance;
}

/**
 * Step 3, after the gait: the arms' swing against the legs (`leftFoot`: how far the left boot is through its swing,
 * −1 planted), and where the bearing's free hands hang (the aim frame).
 */
export function mannerArms(st: MannerState, bearing: Bearing, leftFoot: number, speed: number, stride: number, moving: number, run: number, crouch: number, hips: number, lit: boolean, dt: number): void {
  stepSwing(st.bearing, leftFoot, speed, moving, stride, dt);
  st.run = run;
  st.crouch = crouch;
  FREE.moving = moving;
  FREE.run = run;
  FREE.crouch = crouch;
  FREE.hips = hips;
  FREE.lit = lit;
  freeHands(bearing, st.bearing, FREE, st.freeL, st.freeR);
}

const FREE = { moving: 0, run: 0, crouch: 0, hips: 0, lit: false };
const SPOT: MutV3 = { x: 0, y: 0, z: 0 };
/** A cue's hands at its spot: this far either side of the line to it (m). */
const CUE_APART = 0.1;
/** The hand resting on a holstered grip sits this far above the holster's spot (m). */
const ON_GRIP = 0.03;

/**
 * Step 4, before the arms are posed: the free hands' spots in the world — the gun hand on its holster while it
 * reaches for the grip, or rests on it, suspicious —, the torch hand under a gun in the other, and the hands at the
 * spot they work on or reach for.
 */
export function mannerInto(st: MannerState, m: MannerNow, a: ArmsInput, pelvis: V3, hipYaw: number, inp: RigInput, seed: number): void {
  const bearing = m.bearing;
  a.free = bearing !== undefined;
  a.under = 0;
  a.underGun = null;
  a.reach = 0;
  a.elbowBack = 0;
  a.poleL = null;
  a.poleBy = 0;
  if (bearing) {
    inFrameTo(a.freeL, a.frame, a.aim, st.freeL.x, st.freeL.y, st.freeL.z);
    inFrameTo(a.freeR, a.frame, a.aim, st.freeR.x, st.freeR.y, st.freeR.z);
    a.elbowBack = (bearing.elbowHang + bearing.elbowBack * st.run) * (1 - st.crouch);
    const h = bearing.holster;
    if (h && m.holsters && !m.fist) {
      const g = Math.max(toGrip(h, m.drawn), m.wary);
      if (g > 0) mixTo(a.freeR, a.freeR, inFrameTo(SPOT, pelvis, hipYaw, h.at.x, h.at.y, h.at.z + ON_GRIP), g);
    }
    const torch = bearing.torch;
    if (torch && (inp.lit ?? false) && m.gun) {
      a.underGun = torch.under;
      a.under = m.holsters && h ? raised(h, m.drawn) : 1;
    }
  }
  if (m.working > 0) {
    workHands(st.work, inp.x, inp.y, inp.time, seed, a.reachR, a.reachL);
    // A torch in the off hand stays out of the work: held to the side, it lights what the other hand does.
    const torch = bearing?.torch;
    if (torch && (inp.lit ?? false)) {
      inFrameTo(a.reachL, a.frame, a.aim, torch.work.x, torch.work.y, torch.work.z);
      a.poleL = torch.workElbow;
      a.poleBy = m.working;
    }
    a.reach = m.working;
  } else if (st.cue.reach > 0) {
    const c = st.cue;
    const dx = c.x - inp.x;
    const dy = c.y - inp.y;
    const d = Math.hypot(dx, dy) || 1;
    const rx = (-dy / d) * CUE_APART;
    const ry = (dx / d) * CUE_APART;
    a.reachR.x = c.x + rx;
    a.reachR.y = c.y + ry;
    a.reachR.z = c.z;
    a.reachL.x = c.x - rx;
    a.reachL.y = c.y - ry;
    a.reachL.z = c.z;
    a.reach = st.cue.reach;
  }
}

/**
 * Which way a thing carried in the off hand points once the arms are posed (`handL`: where that hand is, body space):
 * the body's facing — turned onto the spot the other hand works at, by as much of the work as shows, when it is a
 * bearing's torch (it lights the work). Undefined: the facing itself (nothing to say).
 */
export function offYawOf(st: MannerState, m: MannerNow, handL: V3, inp: RigInput): number | undefined {
  if (!m.on || m.working <= 0 || !m.bearing?.torch || !(inp.lit ?? false)) return undefined;
  const to = Math.atan2(st.work.y - handL.y, st.work.x - handL.x);
  return m.aim + angleDiff(m.aim, to) * m.working;
}

/** The farthest a back bends forward from upright (rad). */
const SPINE_MAX = 1.25;

/**
 * The spine bent `bent` m further forward at the chest than it stands (`upright` m forward of the pelvis, `rise` m
 * above it): turned about the pelvis at its own length, so the chest comes down as it goes forward — m for m at
 * first, then less and less, never past the farthest a back bends. Into `out` (returned).
 */
export function bendSpine(upright: number, rise: number, bent: number, out: { forward: number; rise: number }): { forward: number; rise: number } {
  const length = Math.hypot(upright, rise);
  const stands = Math.atan2(upright, rise);
  const room = Math.max(1e-3, SPINE_MAX - stands);
  const turn = stands + room * Math.tanh(bent / (length * room));
  out.forward = length * Math.sin(turn);
  out.rise = length * Math.cos(turn);
  return out;
}

/** A soldier's arms: none of the manner's (the rig, when `MannerNow.on` is false). */
export function noManner(a: ArmsInput): void {
  a.free = false;
  a.under = 0;
  a.underGun = null;
  a.reach = 0;
  a.elbowBack = 0;
  a.poleL = null;
  a.poleBy = 0;
}
