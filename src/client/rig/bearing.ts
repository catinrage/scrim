/**
 * How a body carries itself (Heist: the thief and the guard as characters;
 * a team look's `bearing`, client/looks/team-looks.ts): what its arms and its
 * torso do when its hands hold nothing raised — a soldier's are always on a
 * gun; a thief's are empty, a guard's carry a torch.
 *
 * - **Empty hands** hang loose where the bearing says, and swing with the
 *   stride, against the legs (the hand opposite the leading foot goes
 *   forward); the shoulders counter-turn a little with them. Crouched (a
 *   sneak) they go low and out for balance; at a run they come up, the
 *   elbows bent, and pump.
 * - **A torch** (a watchman's): the off hand carries it at the hip while its
 *   light is on, pointing where he looks; suspicious, he holds it out ahead
 *   at the height of his eyes. With his sidearm drawn the torch hand goes
 *   under the gun hand, the two wrists crossed. While his other hand works
 *   at something (cuffs on a pair of wrists) he holds it out to the side,
 *   turned onto the work.
 * - **A holster** (a watchman's): the sidearm stays at the belt while he is
 *   calm — the gun hand swings free, or rests on the grip when he is
 *   suspicious — and is drawn when he is alarmed, or uses it: the hand goes to
 *   the holster, the gun comes up into its hold; it goes back the same way.
 * - **Under a load** (a `burden` status look: a bag of loot on the back) the
 *   off hand holds its strap at the shoulder, and the back bends to it.
 *
 * The rig (rig.ts) keeps one BearingState and steps it every frame; the
 * numbers are the aim frame's (forward, right, up from the floor — down with
 * a crouch, as every hand is), body space. Without a bearing none of this
 * runs: a soldier's pose is what it was.
 */
import { clamp, clamp01, dampAngle, smoothstep, wrapAngle } from "../../core/math";
import type { BearingId, HoldStyleId } from "../looks";
import { stepLength } from "./gait";
import type { HoldPlacement, WPoint } from "./holds";
import type { GunOffset } from "./reloads";

const P = (x: number, y: number, z: number): WPoint => ({ x, y, z });

/** Where the two hands are (the aim frame). */
export interface HandsAt {
  readonly left: WPoint;
  readonly right: WPoint;
}

/** A torch carried in the off hand while its bearer's light is on. */
export interface TorchCarry {
  /** Where the hand holds it calm (at the hip, forearm level), and suspicious (held out ahead, at the height of the eyes). */
  readonly carry: WPoint;
  readonly raised: WPoint;
  /** With a gun in the other hand: where the torch hand goes on the gun (its frame: under the grip, wrists crossed). */
  readonly under: WPoint;
  /**
   * While the other hand works at a spot (the body down and facing it): where the torch is held meanwhile — out to
   * the side, clear of the work, turned onto it: it lights what the other hand does.
   */
  readonly work: WPoint;
  /** And the way that arm's elbow bends there (the aim frame: forward, right, up): out to its side, so the forearm — and the torch on it — points in at the work. */
  readonly workElbow: WPoint;
}

/** A sidearm kept at the belt until it is wanted. */
export interface Holster {
  /** The holds it takes (an item held so is holstered: a pistol's). */
  readonly holds: readonly HoldStyleId[];
  /** Where the gun hand finds its grip (the hips' frame: forward, right, up from the pelvis). */
  readonly at: WPoint;
  /** The alert it is drawn at (2: alarmed), and how long it stays out after its last use (s). */
  readonly draw: number;
  readonly keep: number;
  /** Seconds a draw takes, the share of it the hand spends reaching for the grip, and the gun's offset there. */
  readonly time: number;
  readonly reach: number;
  readonly holstered: GunOffset;
}

export interface Bearing {
  /** Empty hands standing, sneaking (crouched) and running. */
  readonly rest: HandsAt;
  readonly low: HandsAt;
  readonly run: HandsAt;
  /** How far they swing fore and aft (m) at a walk, a sneak and a run, and how far the leading hand rises (m). */
  readonly swing: { readonly walk: number; readonly low: number; readonly run: number; readonly lift: number };
  /** The shoulders' counter-turn at a full swing (rad). */
  readonly counter: number;
  /** How empty hands are "held": the shoulders and hips square to the aim, the elbows loose (the rig's HoldPlacement). */
  readonly empty: HoldPlacement;
  /** The elbows' bend backward (0: out and down only): hanging, and more as the hands come up at a run. */
  readonly elbowHang: number;
  readonly elbowBack: number;
  /** A lean into a run (m at the chest), over the rig's own. */
  readonly lean: number;
  /** Suspicious: a lean in to peer (m), and how far (rad) and how fast (Hz) the head looks from side to side. */
  readonly peer: number;
  readonly scan: number;
  readonly scanRate: number;
  readonly torch?: TorchCarry;
  readonly holster?: Holster;
  // appended (Nightfall: the Hollow's hunched gait)
  /** A stoop whatever the pace (m at the chest: the back bent, the head forward), over the rig's own. Absent: none. */
  readonly stoop?: number;
  // appended (the idle: rig/breath.ts)
  /** How it breathes standing still: its rate and its size by these (absent: a soldier's). */
  readonly breath?: { readonly rate: number; readonly size: number };
}

const EMPTY: HoldPlacement = { forward: 0.11, right: 0.2, up: 0.93, shoulderYaw: 0, stanceYaw: 0.12, bladed: false, freeHand: P(0.11, -0.2, 0.93), yawOffset: 0, inHand: true, elbowL: -0.3, elbowR: 0.3 };

export const BEARINGS: Readonly<Record<BearingId, Bearing>> = {
  // A thief: nothing in the hands. Loose and ready standing; low and wide in a sneak; pumping at a run.
  prowler: {
    // Close to the body: from above a thief is his head and his shoulders, nothing held out.
    rest: { left: P(0.11, -0.2, 0.93), right: P(0.11, 0.2, 0.93) },
    low: { left: P(0.32, -0.29, 0.98), right: P(0.27, 0.3, 0.95) },
    run: { left: P(0.2, -0.2, 1.1), right: P(0.2, 0.2, 1.1) },
    swing: { walk: 0.12, low: 0.05, run: 0.19, lift: 0.09 },
    counter: 0.14,
    empty: EMPTY,
    elbowHang: 0.5,
    elbowBack: 0.6,
    lean: 0.05,
    peer: 0,
    scan: 0,
    scanRate: 0,
  },
  // A guard: upright and unhurried, the torch in the off hand, the gun hand free until he is alarmed.
  watchman: {
    rest: { left: P(0.09, -0.22, 0.94), right: P(0.09, 0.22, 0.94) },
    low: { left: P(0.26, -0.26, 1.0), right: P(0.22, 0.28, 0.98) },
    run: { left: P(0.18, -0.21, 1.08), right: P(0.18, 0.22, 1.08) },
    swing: { walk: 0.09, low: 0.04, run: 0.16, lift: 0.07 },
    counter: 0.08,
    empty: { ...EMPTY, stanceYaw: 0.2, forward: 0.09, right: 0.22, up: 0.94, freeHand: P(0.09, -0.22, 0.94) },
    elbowHang: 0.4,
    elbowBack: 0.6,
    lean: 0.03,
    peer: 0.05,
    scan: 0.6,
    scanRate: 0.42,
    // Suspicious, the torch is held out ahead at the height of the eyes: from above, an arm reaching where he looks.
    // At a work it is held out at the side, the elbow out, turned in onto what the other hand does.
    torch: { carry: P(0.24, -0.19, 1.06), raised: P(0.5, -0.07, 1.47), under: P(-0.025, -0.07, -0.065), work: P(0.2, -0.36, 1.2), workElbow: P(-0.5, -0.8, -0.45) },
    holster: {
      holds: ["pistol"],
      at: P(0.0, 0.225, -0.02),
      draw: 2,
      keep: 2.5,
      time: 0.45,
      reach: 0.36,
      holstered: { forward: -0.47, right: 0.2, up: -0.4, yaw: 0, pitch: -1.25 },
    },
  },
  // One of the Hollow (Nightfall): stooped at rest, lower at a run — the back bent, the head down and forward —, the
  // empty arms hanging low and swinging wide; from above, a hunched back and a head thrust out ahead of it.
  stalker: {
    rest: { left: P(0.12, -0.23, 0.93), right: P(0.12, 0.23, 0.93) },
    low: { left: P(0.34, -0.3, 0.93), right: P(0.3, 0.3, 0.91) },
    run: { left: P(0.2, -0.23, 1.08), right: P(0.2, 0.23, 1.08) },
    swing: { walk: 0.11, low: 0.06, run: 0.19, lift: 0.08 },
    counter: 0.18,
    empty: { ...EMPTY, forward: 0.12, right: 0.23, up: 0.93, freeHand: P(0.12, -0.23, 0.93) },
    elbowHang: 0.25,
    elbowBack: 0.4,
    lean: 0.1,
    peer: 0,
    scan: 0,
    scanRate: 0,
    stoop: 0.09,
    // Standing, a Hollow heaves: slow, deep breaths through its stoop.
    breath: { rate: 0.7, size: 1.5 },
  },
};

/** The bearing a team look names (undefined: none — a soldier's). */
export const bearingOf = (id: BearingId | undefined): Bearing | undefined => (id ? BEARINGS[id] : undefined);

/** Where the strap of a load on the back is held (the aim frame: at the off shoulder), and what the load does to the body. */
export const BURDEN = {
  grip: P(0.15, -0.13, 1.31),
  /** The back bends to it (m at the chest), the head comes down and forward (m), the stride's bob grows. */
  hunch: 0.07,
  head: 0.035,
  bob: 0.6,
  /** The free arm labours: its swing by this. */
  swing: 1.35,
} as const;

/** What a rig keeps of its bearing between frames (all eased). */
export interface BearingState {
  /** The arms' swing: −1 the left hand foremost .. 1 the right. */
  arm: number;
  /** Where the swing is in its cycle (rad: two steps a turn), what it is still off the legs by (rad), and how far through its swing the left foot was last frame (−1: planted). */
  phase: number;
  off: number;
  through: number;
  /** The alert shown (0 calm .. 1 suspicious .. 2 alarmed). */
  alert: number;
  /** The sidearm: 0 in its holster .. 1 in its hold; the time it was last wanted out. */
  drawn: number;
  usedAt: number;
  /** A load on the back (0..1). */
  burden: number;
  /** The shoulders' and hips' turn off the aim (rad), eased between holds. */
  turn: number;
  stance: number;
  placed: boolean;
}

export const bearingState = (): BearingState => ({ arm: 0, phase: 0, off: 0, through: -1, alert: 0, drawn: 0, usedAt: -1e9, burden: 0, turn: 0, stance: 0, placed: false });

/** Stand at ease at once (a spawn, a teleport). */
export function resetBearing(st: BearingState): void {
  st.arm = st.phase = st.off = st.alert = st.drawn = st.burden = st.turn = st.stance = 0;
  st.through = -1;
  st.usedAt = -1e9;
  st.placed = false;
}

/** Seconds the shown alert takes from one level to the next, and a load to settle on the back or come off it; how fast the shoulders' turn follows (1/s). */
const RATE = { alert: 0.4, burden: 0.45, turn: 12 } as const;

/** `now` moved toward `to` at a steady pace: all the way from 0 to 1 in `time` s. */
const toward = (now: number, to: number, time: number, dt: number): number => now + clamp(to - now, -dt / time, dt / time);
/** The arms' swing: how fast it closes on the legs' rhythm (1/s), and how far ahead of them it runs (s: the hands ease to their spots, a little late). */
const SWING = { lock: 7, lead: 0.05 } as const;

/**
 * The arms' swing for this frame: a steady beat at the stride's cadence — a turn every two steps of the gait's own
 * length at this speed —, locked to the legs: as the left foot passes the middle of its swing (`through`: how far
 * through it is, 0..1; −1 planted) the arms pass through theirs, the right hand going forward. Locked to one foot,
 * so an uneven stride (the feet's own rule lets a run fall into pairs of quick steps) still gets an even swing; a
 * body that stops lets its arms hang.
 */
export function stepSwing(st: BearingState, through: number, speed: number, moving: number, stride: number, dt: number): number {
  const rate = (Math.PI * speed) / Math.max(stepLength(speed, stride), 1e-3);
  if (st.through >= 0 && st.through < 0.5 && through >= 0.5) st.off = wrapAngle(-st.phase);
  st.through = through;
  const fix = st.off * (1 - Math.exp(-SWING.lock * Math.max(0, dt)));
  st.off -= fix;
  st.phase = wrapAngle(st.phase + rate * dt + fix);
  st.arm = Math.sin(st.phase + rate * SWING.lead) * clamp01(moving * 1.5);
  return st.arm;
}

/** The eased values follow their targets: the alert, the load, the turn of the shoulders and hips with what is held. */
export function stepBearing(st: BearingState, alert: number, burden: number, hold: HoldPlacement, dt: number): void {
  st.alert = toward(st.alert, clamp(alert, 0, 2), RATE.alert, dt);
  st.burden = toward(st.burden, clamp01(burden), RATE.burden, dt);
  if (!st.placed) {
    st.turn = hold.shoulderYaw;
    st.stance = hold.stanceYaw;
    st.placed = true;
    return;
  }
  st.turn = dampAngle(st.turn, hold.shoulderYaw, RATE.turn, dt);
  st.stance = dampAngle(st.stance, hold.stanceYaw, RATE.turn, dt);
}

/** A sidearm put away because its hand is wanted goes back this much faster than it is drawn. */
const AWAY = 1.8;

/**
 * The sidearm's draw this frame (0 in its holster .. 1 in its hold): out while `wanted` — its bearer alarmed, or
 * using it — and for the holster's `keep` s after, then back; a linear run over the holster's time either way.
 * `away`: its hand is wanted for something else now (a work): it goes back at once, and quickly.
 */
export function stepDraw(st: BearingState, h: Holster, wanted: boolean, away: boolean, time: number, dt: number): number {
  if (wanted && !away) st.usedAt = time;
  const out = !away && (wanted || time - st.usedAt < h.keep);
  const k = dt / Math.max(h.time, 1e-3);
  st.drawn = out ? Math.min(1, st.drawn + k) : Math.max(0, st.drawn - k * (away ? AWAY : 1));
  return st.drawn;
}

/** Is the gun in the hand at draw `drawn` (past the reach for its grip)? */
export const inFist = (h: Holster, drawn: number): boolean => drawn > h.reach;

/** How far the hand has gone to the grip in its holster (0..1) while the gun is still in it. */
export const toGrip = (h: Holster, drawn: number): number => smoothstep(0, 1, clamp01(drawn / h.reach));

/** How far the gun has come up from its holster into its hold (0..1) once it is in the hand. */
export const raised = (h: Holster, drawn: number): number => smoothstep(0, 1, clamp01((drawn - h.reach) / (1 - h.reach)));

/** `out` = the holster's offset × (1 − k): the gun from where it hangs (k 0) up into its hold (k 1). */
export function holsterOffset(h: Holster, k: number, out: GunOffset): GunOffset {
  const o = h.holstered;
  const q = 1 - k;
  out.forward = o.forward * q;
  out.right = o.right * q;
  out.up = o.up * q;
  out.yaw = o.yaw * q;
  out.pitch = o.pitch * q;
  return out;
}

/** What `freeHands` is told of the body this frame. */
export interface FreeInput {
  /** The stride (0 still .. 1), the run (0..1), the crouch (0..1, eased), and the hips' turn off the aim (rad). */
  moving: number;
  run: number;
  crouch: number;
  hips: number;
  /** The off hand carries the torch (its light is on). */
  lit: boolean;
}

/** Scratch: a hand's spot before its swing. */
const spot = { x: 0, y: 0, z: 0 };

/** `out` = a + (b − a) k. */
function mixPoint(out: { x: number; y: number; z: number }, a: WPoint, b: WPoint, k: number): void {
  out.x = a.x + (b.x - a.x) * k;
  out.y = a.y + (b.y - a.y) * k;
  out.z = a.z + (b.z - a.z) * k;
}

/**
 * Where a bearing's free hands are this frame (the aim frame, into `left` and `right`): their rest spots — blended
 * to the low ones crouched, the high ones at a run —, swung fore and aft along the hips' way by the stride, the
 * leading hand rising; the off hand on a load's strap, or carrying the torch — at the hip, or raised when suspicious.
 */
export function freeHands(b: Bearing, st: BearingState, inp: FreeInput, left: { x: number; y: number; z: number }, right: { x: number; y: number; z: number }): void {
  const c = inp.crouch;
  const run = inp.run * (1 - c);
  const amp = (b.swing.walk + (b.swing.run - b.swing.walk) * run) * (1 - c) + b.swing.low * c;
  const fx = Math.cos(inp.hips);
  const fy = Math.sin(inp.hips);
  const load = st.burden;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? "left" : "right";
    const out = i === 0 ? left : right;
    mixPoint(spot, b.rest[side], b.run[side], run);
    mixPoint(out, spot, b.low[side], c);
    // The right hand leads with the left foot (arm > 0), the left with the right.
    const lead = (i === 0 ? -1 : 1) * st.arm * (i === 1 ? 1 + (BURDEN.swing - 1) * load : 1);
    out.x += fx * amp * lead;
    out.y += fy * amp * lead;
    out.z += b.swing.lift * Math.max(0, lead) * (run + 0.4 * (1 - run)) * (1 - c);
  }
  // The off hand: on the strap of a load, or carrying the torch (raised when suspicious), which does not swing.
  const wary = clamp01(st.alert);
  if (b.torch && inp.lit) mixPoint(left, b.torch.carry, b.torch.raised, smoothstep(0, 1, wary));
  if (load > 0) mixPoint(left, left, BURDEN.grip, smoothstep(0, 1, load));
}
