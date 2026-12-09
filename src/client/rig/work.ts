/**
 * The body at work on something in the world (Heist: the thief and the
 * guard): what the rig does while a channel runs on a spot it can touch —
 * a lock picked, a safe's dial worked, cuffs locked on a pair of wrists — and
 * for the moment it takes something up off the floor or puts it down.
 *
 * - **Work** (WORKS, by the channel's look: `ItemLook.channel.work`): the
 *   body turns to the spot, goes down on a knee, leans in as far as the spot
 *   asks and brings both hands to it: the hand with the tool stops short of
 *   it by the tool's length, the off hand beside it; both move a little as
 *   the work goes — a pick's rake and the wrench's slow turn; a cuff's two
 *   clicks. It eases in as the channel starts and out as it ends or is broken
 *   off, from wherever it had got to: nothing pops.
 * - **A cue** (CUES): a short keyed reach — down to a bag on the floor and
 *   up with it to the shoulder (`lift`), or off the back and down to the
 *   floor (`put`) —, the torso turning toward the spot, a dip of the knees.
 *   One that takes over from another still under way starts from where the
 *   body was (`stepCue`).
 *
 * The soldiers system says what is worked on each frame (client/systems/
 * body-state.ts: from the sim's `busy`, the entity it is on and that
 * entity's look); the rig (rig.ts) keeps one WorkState and blends the layer
 * over its free hands. Everything is body space.
 */
import { angleDiff, clamp, clamp01, smoothstep } from "../../core/math";
import type { ItemId } from "../../sim/items/types";
import type { WorkStyleId } from "../looks";
import type { WPoint } from "./holds";
import { keyNum, type NumKeys } from "./keys";
import type { MutV3 } from "./vec";

const P = (x: number, y: number, z: number): WPoint => ({ x, y, z });

/** What the soldiers system tells the rig of a channel on a spot in the world (body space). */
export interface RigWork {
  readonly style: WorkStyleId;
  /** The spot: a lock's keyhole, a dial, the wrists. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** How far through the channel is (0..1). */
  readonly u: number;
  /** The tool the firing hand shows meanwhile (an item with a look), or null: bare hands. */
  readonly tool: ItemId | null;
}

/** A short reach the soldiers system cues (body space): what, when it began (sim time) and where. */
export interface RigCue {
  readonly style: CueStyleId;
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type CueStyleId = "lift" | "put" | "stick";

export interface WorkDef {
  /** How far down on a knee it goes (0..1). */
  readonly kneel: number;
  /** The tool's hand stops this far short of the spot (m: the tool reaches it); the off hand's place from the spot (m, facing it: forward, right, up). */
  readonly short: number;
  readonly off: WPoint;
  /** The hands' own motion as the work goes (m): the tool hand's rake along the reach and across it, the off hand's turn. */
  readonly rake: number;
  readonly turn: number;
  /** The tool hand's jolts along the channel (its fraction, m toward the spot): a ratchet's clicks. */
  readonly jolts: NumKeys;
  /**
   * A spot farther than this from its feet (m) is reached for: the hips go forward over the front foot by up to
   * `shift` (m), then the back bends in by up to `lean` (m at the chest).
   */
  readonly near: number;
  readonly shift: number;
  readonly lean: number;
  /** Seconds to ease in, and out. */
  readonly easeIn: number;
  readonly easeOut: number;
  /** Its tool stays on the work when the channel has run out (cuffs, locked on): the hand comes away empty. */
  readonly leaves?: boolean;
}

/** A channel this far through when it stops has run out (it was not broken off). */
const RAN_OUT = 0.95;

export const WORKS: Readonly<Record<WorkStyleId, WorkDef>> = {
  // A lock: the pick in the firing hand, raked in and out and up and down; the wrench in the off hand, just under it, turning slowly.
  pick: { kneel: 1, short: 0.1, off: P(-0.085, -0.045, -0.035), rake: 0.009, turn: 0.005, jolts: [[0, 0]], near: 0.74, shift: 0.15, lean: 0.14, easeIn: 0.32, easeOut: 0.38 },
  // Cuffs: the firing hand brings them to the wrists and ratchets them shut, twice; the off hand holds the wrists
  // steady from its own side (a hand that carries a torch holds that on the work instead: bearing.ts).
  cuff: {
    kneel: 1,
    short: 0.02,
    off: P(-0.04, -0.11, 0.02),
    rake: 0.004,
    turn: 0.003,
    jolts: [
      [0, 0],
      [0.5, 0],
      [0.56, 0.025],
      [0.62, 0],
      [0.8, 0],
      [0.86, 0.025],
      [0.92, 0],
    ],
    near: 0.56,
    shift: 0.16,
    lean: 0.14,
    easeIn: 0.34,
    easeOut: 0.4,
    leaves: true,
  },
};

export interface CueDef {
  /** Seconds it takes. */
  readonly time: number;
  /** Along it (its fraction): how far the hands are at the spot, how far down the knees dip, how far the torso turns to it. */
  readonly reach: NumKeys;
  readonly kneel: NumKeys;
  readonly twist: NumKeys;
}

export const CUES: Readonly<Record<CueStyleId, CueDef>> = {
  // Down to it, a grip, and up: the knees bend and straighten under the weight.
  lift: {
    time: 0.75,
    reach: [
      [0, 0],
      [0.3, 1],
      [0.42, 1],
      [0.85, 0],
    ],
    kneel: [
      [0, 0],
      [0.3, 0.95],
      [0.45, 0.95],
      [1, 0],
    ],
    twist: [
      [0, 0],
      [0.3, 1],
      [0.5, 0.8],
      [1, 0],
    ],
  },
  // Off the shoulder and down to the floor, let go, up again.
  put: {
    time: 0.7,
    reach: [
      [0, 0],
      [0.45, 1],
      [0.6, 1],
      [1, 0],
    ],
    kneel: [
      [0, 0],
      [0.45, 0.95],
      [0.62, 0.95],
      [1, 0],
    ],
    twist: [
      [0, 0],
      [0.45, 1],
      [0.6, 0.8],
      [1, 0],
    ],
  },
  // Reach out with both hands at chest/waist height to press a charge flat onto a car or wall, then pull back.
  stick: {
    time: 0.45,
    reach: [
      [0, 0],
      [0.3, 1],
      [0.55, 1],
      [0.9, 0],
      [1, 0],
    ],
    kneel: [
      [0, 0],
      [0.3, 0.12],
      [0.55, 0.12],
      [0.9, 0],
      [1, 0],
    ],
    twist: [
      [0, 0],
      [0.25, 1],
      [0.6, 0.85],
      [0.94, 0.02],
      [1, 0],
    ],
  },
};

/** How far the torso turns toward a cue's spot (rad, at most), and how far the back bends down to it (m at the chest). */
export const CUE_TWIST = 0.75;
export const CUE_LEAN = 0.2;

/** What a rig keeps of its work between frames. */
export interface WorkState {
  /** How much of the work shows (0..1), its linear run under it. */
  w: number;
  ramp: number;
  /** The work it shows (kept while it eases out): its style, its spot, how far it got, its tool. */
  style: WorkStyleId;
  x: number;
  y: number;
  z: number;
  u: number;
  tool: ItemId | null;
}

export const workState = (): WorkState => ({ w: 0, ramp: 0, style: "pick", x: 0, y: 0, z: 0, u: 0, tool: null });

/** This frame's work: `work` taken on (or the last one let go of), its weight eased. Returns the weight. */
export function stepWork(st: WorkState, work: RigWork | null, dt: number): number {
  if (work) {
    st.style = work.style;
    st.x = work.x;
    st.y = work.y;
    st.z = work.z;
    st.u = work.u;
    st.tool = work.tool;
  }
  const def = WORKS[st.style];
  if (!work && def.leaves && st.u >= RAN_OUT) st.tool = null;
  const step = Math.max(0, dt) / Math.max(work ? def.easeIn : def.easeOut, 1e-3);
  st.ramp = work ? Math.min(1, st.ramp + step) : Math.max(0, st.ramp - step);
  st.w = smoothstep(0, 1, st.ramp);
  return st.w;
}

/** A small irregular motion in −1..1 at time `t` (two rates out of step), `i` keeps each part's own. */
function fidget(t: number, seed: number, i: number): number {
  const s = seed * 6.2832 + i * 2.39;
  return 0.6 * Math.sin(t * 9.1 + s) + 0.4 * Math.sin(t * 14.7 + s * 1.9);
}

/**
 * Where the two hands work (body space, into `right` — the tool's — and `left`): at the state's spot as seen from
 * (x, y), the tool hand short of it and jolting with the channel, the off hand beside it, both fidgeting.
 */
export function workHands(st: Readonly<WorkState>, x: number, y: number, time: number, seed: number, right: MutV3, left: MutV3): void {
  const def = WORKS[st.style];
  const dx = st.x - x;
  const dy = st.y - y;
  const d = Math.hypot(dx, dy) || 1;
  const fx = dx / d;
  const fy = dy / d;
  const rake = def.rake * fidget(time, seed, 0) + keyNum(st.u, def.jolts);
  const along = -def.short + rake;
  right.x = st.x + fx * along;
  right.y = st.y + fy * along;
  right.z = st.z + def.rake * 0.7 * fidget(time, seed, 1);
  const o = def.off;
  const turn = def.turn * fidget(time * 0.45, seed, 2);
  left.x = st.x + fx * o.x - fy * o.y;
  left.y = st.y + fy * o.x + fx * o.y;
  left.z = st.z + o.z + turn;
}

/** How far the body reaches for a spot: its hips forward (m), its back bent in (m at the chest). */
export interface Reaching {
  shift: number;
  lean: number;
}

/**
 * How the body reaches for the state's spot from (x, y), into `out`: nothing within the style's `near`; beyond it the
 * hips go forward, m for m, to its `shift`, then the back bends in to its `lean`.
 */
export function workReach(st: Readonly<WorkState>, x: number, y: number, out: Reaching): Reaching {
  const def = WORKS[st.style];
  const far = Math.max(0, Math.hypot(st.x - x, st.y - y) - def.near);
  out.shift = Math.min(far, def.shift);
  out.lean = clamp(far - def.shift, 0, def.lean);
  return out;
}

/** The body's facing while it works: `aim` turned to the state's spot by its weight. */
export function workFacing(st: Readonly<WorkState>, x: number, y: number, aim: number): number {
  const dx = st.x - x;
  const dy = st.y - y;
  if (dx * dx + dy * dy < 1e-6) return aim;
  return aim + angleDiff(aim, Math.atan2(dy, dx)) * st.w;
}

/** What a cue asks of the body at sim time `now`: how far the hands are at its spot, the knees' dip, the torso's turn (0..1 each; all 0 once it is over). */
export interface CueNow {
  reach: number;
  kneel: number;
  twist: number;
}

export function cueAt(cue: RigCue | null | undefined, now: number, out: CueNow): CueNow {
  out.reach = out.kneel = out.twist = 0;
  if (!cue) return out;
  const def = CUES[cue.style];
  const u = (now - cue.at) / def.time;
  if (u < 0 || u >= 1) return out;
  out.reach = clamp01(keyNum(u, def.reach));
  out.kneel = clamp01(keyNum(u, def.kneel));
  out.twist = clamp01(keyNum(u, def.twist));
  return out;
}

/** Seconds a cue goes on, fading, under the one that takes over from it. */
export const CUE_BLEND = 0.25;

/**
 * A rig's cue as it stands (`stepCue`): this frame's values and the spot its hands reach for (body space). One cue
 * may take over from another still under way — a bag taken up and put down again at once —, or be taken away: the
 * first then goes on under the second for a moment, fading (`prev`, and `left`: what showed over its own values as
 * it was taken over from — the last of one before it —, and how far its spot was from the new one's), so the body
 * and the hands' target neither jump nor stop dead.
 */
export interface CueState extends CueNow {
  x: number;
  y: number;
  z: number;
  /** The cue it follows (null: none), the one that took over from, and when (sim time); the time it was last stepped at. */
  cur: RigCue | null;
  prev: RigCue | null;
  since: number;
  time: number;
  readonly left: { reach: number; kneel: number; twist: number; x: number; y: number; z: number };
}

export const cueState = (): CueState => ({ reach: 0, kneel: 0, twist: 0, x: 0, y: 0, z: 0, cur: null, prev: null, since: 0, time: 0, left: { reach: 0, kneel: 0, twist: 0, x: 0, y: 0, z: 0 } });

/** No cue, and nothing left of one (a spawn, a teleport). */
export function resetCue(st: CueState): void {
  st.reach = st.kneel = st.twist = 0;
  st.cur = st.prev = null;
  const l = st.left;
  l.reach = l.kneel = l.twist = l.x = l.y = l.z = 0;
}

/** Scratch: a cue's own values this frame, and those of the one it took over from. */
const KEYED: CueNow = { reach: 0, kneel: 0, twist: 0 };
const WAS: CueNow = { reach: 0, kneel: 0, twist: 0 };

/** This frame of a rig's cue: `cue` followed (or none), the one before it going on under it while it fades. Returns `st`. */
export function stepCue(st: CueState, cue: RigCue | null | undefined, now: number): CueState {
  const next = cue ?? null;
  const l = st.left;
  if (next !== st.cur) {
    // Something of the one followed until now still shows: it goes on from there — its own values, and what was
    // over them (as it was last shown: it moves on this frame like any other). Nothing shows: the new one is alone.
    const shows = st.reach > 0 || st.kneel > 0 || st.twist > 0;
    cueAt(shows ? st.cur : null, st.time, WAS);
    l.reach = st.reach - WAS.reach;
    l.kneel = st.kneel - WAS.kneel;
    l.twist = st.twist - WAS.twist;
    const reaching = next !== null && (st.reach > 0 || st.twist > 0);
    l.x = reaching ? st.x - next.x : 0;
    l.y = reaching ? st.y - next.y : 0;
    l.z = reaching ? st.z - next.z : 0;
    st.prev = shows ? st.cur : null;
    st.cur = next;
    st.since = shows ? now : Number.NEGATIVE_INFINITY;
  }
  cueAt(next, now, KEYED);
  const fade = 1 - smoothstep(0, CUE_BLEND, now - st.since);
  if (fade > 0) {
    cueAt(st.prev, now, WAS);
    st.reach = clamp01(KEYED.reach + (WAS.reach + l.reach - KEYED.reach) * fade);
    st.kneel = clamp01(KEYED.kneel + (WAS.kneel + l.kneel - KEYED.kneel) * fade);
    st.twist = clamp01(KEYED.twist + (WAS.twist + l.twist - KEYED.twist) * fade);
  } else {
    st.reach = KEYED.reach;
    st.kneel = KEYED.kneel;
    st.twist = KEYED.twist;
    st.prev = null;
  }
  // (With none, the spot stays where it was while the last of the reach fades.)
  if (next) {
    st.x = next.x + l.x * fade;
    st.y = next.y + l.y * fade;
    st.z = next.z + l.z * fade;
  }
  st.time = now;
  return st;
}
