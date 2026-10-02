/**
 * A sentry's brain (WORKS "sentry": sim/build/work-sentry.ts; the state it keeps is in its building's record): what
 * a seated gunner does at a nest's gun (sim/bot-operator.ts), built in — acquire, track, fire, lose, go back to
 * rest. One tick of it:
 *
 * 1. **Sense** (sim/build/sentry-senses.ts): what there is to fire at now — the target it is on while its sense
 *    still has it, else the best of the rest.
 * 2. **Decide**:
 *    - *rest*: nothing to fire at. Its gun sweeps its sector (its definition's `scan`), or lies along its facing.
 *    - *alert*: it has made a new target out (`building` "alert") and reacts — `react` s before a round goes. Its
 *      gun turns to it meanwhile.
 *    - *track*: its gun follows the target at its traverse; laid on it (within `laid` and the target's own width),
 *      its trigger is pulled — unless its sense has it only from afar (`far`: made out, not yet in reach).
 *    - *lost*: its sense no longer has the target: its gun holds on where it last had it for `linger` s — back on
 *      it at once if it shows again, reacting anew to anyone else —, then it rests.
 * 3. **Lay the gun**: toward what it decided, inside its arc, no faster than its traverse (sim/seats/mount.ts).
 * 4. **The gun's hands** (sim/build/sentry-gun.ts): the trigger pulled or not. With friendly fire on, a friend
 *    standing in the line of a gun that fires along its aim holds its fire.
 *
 * So a turn rate and a reaction delay are what a flank is made of: come from outside its arc and it never sees
 * you; cross its arc close and fast and its gun cannot keep up; give it a second and it has you.
 *
 * Without the power it needs it does nothing: its gun hangs where it was, its target forgotten. Running dry it says
 * so once (`building` "empty"), and again when it has rounds ("loaded"). Deterministic: no dice.
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { aimInArc, pivotOf, traverse } from "../seats/mount";
import type { MountDef } from "../seats/types";
import { friendly } from "../teams/teams";
import { TICK_DT } from "../types";
import { say } from "./say";
import { firesDirect, loaded, releaseGun, stepGun } from "./sentry-gun";
import { sense, type Quarry, type Watch } from "./sentry-senses";
import { SENTRY, type SentryWork } from "./sentry-types";
import type { BuildingEntity, WorkState } from "./types";
import type { Known } from "../known";

/** A sentry's state in its building's record (plain numbers and switches). */
export interface SentryState extends WorkState {
  /** What it is doing (SENTRY: rest, alert, track, lost). */
  mode: number;
  /** What it is on (a soldier's id, or a thing's; -1: nothing). */
  target: number;
  /** s left of its reaction (alert), or of its hold on where it lost its target (lost). */
  clock: number;
  /** Where it last had its target: the point, the height its gun is laid at there (-1: chest to chest), how wide it is. */
  tx: number;
  ty: number;
  tz: number;
  tr: number;
  /** How many of its modules are fitted, in their order. */
  mods: number;
  /** It has run dry, and said so. */
  dry: boolean;
  /** It works: it has the power it needs (what burns only then: its spotlight). */
  live: boolean;
  /** Its target is made out but not yet in its reach (a sense that sees further than it fires: the sky's): laid on, not fired at. */
  far: boolean;
}

/** A fresh sentry: at rest, on nothing, nothing fitted. */
export const newSentry = (): SentryState => ({ mode: SENTRY.rest, target: -1, clock: 0, tx: 0, ty: 0, tz: -1, tr: 0, mods: 0, dry: false, live: false, far: false });

/** A friend this near the line of a gun's fire holds it (m beyond its body), with friendly fire on. */
const LINE_MARGIN = 0.25;
/** A target nearer than this is laid on as if it were this far (m): the bearing of a point on top of the pivot means nothing. */
const NEAR = 0.3;

const pivot = { x: 0, y: 0 };
const quarry: Quarry = { id: -1, x: 0, y: 0, z: null, r: 0, far: false };
const watch: Watch = { e: null as unknown as BuildingEntity, work: null as unknown as SentryWork, mount: null as unknown as MountDef, index: 0, x: 0, y: 0, thermal: false };

/** Has one of the modules fitted to a sentry (`mods` of them, in order) given its eye heat? */
export function seesHeat(work: SentryWork, mods: number): boolean {
  const list = work.modules;
  if (!list) return false;
  for (let i = 0; i < mods && i < list.length; i++) if (list[i]!.thermal) return true;
  return false;
}

/** Where a sentry's gun lies at rest now: sweeping its sector (its `scan`), or along its building's facing. */
export function restHeading(time: number, e: Readonly<Known<BuildingEntity>>, work: SentryWork): number {
  const scan = work.scan;
  if (!scan || scan.share <= 0 || scan.period <= 0) return e.angle;
  const arc = Math.min(work.mount.arc, Math.PI);
  // Each sentry on its own beat (its id): two side by side do not sweep as one.
  return e.angle + arc * scan.share * smath.sin((time / scan.period + e.id * 0.37) * Math.PI * 2);
}

/** A living friend of building `e`'s side stands in the line from (x, y) along `yaw`, within `reach` m: nothing is fired through it. */
function friendInLine(ctx: SimContext, e: Readonly<Known<BuildingEntity>>, x: number, y: number, yaw: number, reach: number): boolean {
  const side = { id: e.owner, team: e.team };
  const dx = smath.cos(yaw);
  const dy = smath.sin(yaw);
  for (const s of ctx.state.soldiers) {
    if (!s.alive || s.hidden || !friendly(ctx.state, side, s)) continue;
    const along = (s.x - x) * dx + (s.y - y) * dy;
    if (along <= 0 || along > reach) continue;
    if (Math.abs((s.x - x) * dy - (s.y - y) * dx) <= s.radius + LINE_MARGIN) return true;
  }
  return false;
}

/** One tick of the sentry `work` of building `e` (its state `st`, its gun the building's mount `index`), `powered` or not. */
export function stepSentry(ctx: SimContext, e: BuildingEntity, work: SentryWork, st: SentryState, index: number, powered: boolean): void {
  const mount = work.mount;
  const m = e.mounts[index];
  if (!m) return;
  if (!powered) {
    // Dead: it lets go of everything, and its gun hangs where it was.
    if (st.live || st.mode !== SENTRY.rest) releaseGun(ctx, e, index);
    st.live = false;
    st.mode = SENTRY.rest;
    st.target = -1;
    stepGun(ctx, e, mount, index, false, null);
    return;
  }
  st.live = true;
  pivotOf(e, mount, pivot);
  watch.e = e;
  watch.work = work;
  watch.mount = mount;
  watch.index = index;
  watch.x = pivot.x;
  watch.y = pivot.y;
  watch.thermal = seesHeat(work, st.mods);
  decide(ctx, e, work, st, sense(ctx, watch, st.target, quarry));
  // Lay the gun: on its target (or where it lost it), else where it rests.
  const resting = st.mode === SENTRY.rest;
  const dist = resting ? 0 : smath.hypot(st.tx - pivot.x, st.ty - pivot.y);
  const want = resting ? restHeading(ctx.state.time, e, work) : dist > 1e-6 ? smath.atan2(st.ty - pivot.y, st.tx - pivot.x) : m.yaw;
  m.yaw = traverse(m.yaw, aimInArc(want, e.angle, mount.arc), mount.turn * TICK_DT);
  if (!resting) m.aimDist = Math.max(NEAR, dist);
  // Its trigger: on its target, laid on it, nothing of its own in the way.
  const def = ITEMS.get(m.item.def);
  let pull = st.mode === SENTRY.track && !st.far && Math.abs(angleDiff(m.yaw, want)) <= work.laid + smath.atan2(st.tr, Math.max(NEAR, dist));
  if (pull && ctx.state.rules.friendlyFire && firesDirect(def, m) && friendInLine(ctx, e, pivot.x, pivot.y, m.yaw, dist)) pull = false;
  stepGun(ctx, e, mount, index, pull, resting || st.tz < 0 ? null : st.tz);
  // (One whose magazine refills by itself — a coil's charge — is never out of rounds: it only gathers.)
  const has = def.ammo?.regen !== undefined || loaded(ctx, m, def);
  if (has === st.dry) {
    st.dry = !has;
    say(ctx, e, has ? "loaded" : "empty");
  }
}

/** What the sentry does about what its sense found (`has`: the target in `quarry`): its mode, its target, its clocks. */
function decide(ctx: SimContext, e: BuildingEntity, work: SentryWork, st: SentryState, has: boolean): void {
  if (has) {
    if (st.mode === SENTRY.rest || quarry.id !== st.target) {
      // A new target: it reacts before it fires.
      st.mode = SENTRY.alert;
      st.clock = work.react;
      st.target = quarry.id;
      say(ctx, e, "alert");
    } else if (st.mode === SENTRY.lost) st.mode = SENTRY.track;
    st.tx = quarry.x;
    st.ty = quarry.y;
    st.tz = quarry.z ?? -1;
    st.tr = quarry.r;
    st.far = quarry.far;
    if (st.mode === SENTRY.alert) {
      st.clock -= TICK_DT;
      if (st.clock <= 1e-9) st.mode = SENTRY.track;
    }
    return;
  }
  if (st.mode === SENTRY.alert || st.mode === SENTRY.track) {
    st.mode = SENTRY.lost;
    st.clock = work.linger;
    return;
  }
  if (st.mode !== SENTRY.lost) return;
  st.clock -= TICK_DT;
  if (st.clock > 1e-9) return;
  st.mode = SENTRY.rest;
  st.target = -1;
}
