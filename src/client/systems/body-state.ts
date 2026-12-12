/**
 * What Heist's characters add to each soldier's rig (the soldiers system,
 * client/systems/soldiers.ts), read from the sim every frame — no item, team
 * or status is named here; each is found through its look:
 *
 * - its **bearing** — its team look's (client/looks/team-looks.ts) —, its
 *   alert (a guard's, the sim's `Soldier.alert`: sim/guards/alert.ts) and
 *   whether its light is on;
 * - the **work** its hands are at: a channel (`Soldier.busy`) on an item
 *   whose look says how the body works it (`ItemLook.channel.work`), at the
 *   spot of the entity it is on (client/renderers/work-points.ts: a lock, a
 *   dial) or on the wrists of whoever it restrains (the sim's own query of
 *   who that is);
 * - a **cue** another part of the client gave its body (client/rig/cues.ts:
 *   a bag taken up, put down);
 * - the **load** on its back and how far it is **bound** — its statuses'
 *   looks (`burden`, `bound`: client/looks/status-looks.ts) —, bound already
 *   by as much as cuffs going on it have got on, and turned meanwhile so its
 *   back is to whoever puts them on.
 */
import { clamp01 } from "../../core/math";
import { restraining } from "../../sim/items/restrain";
import type { ItemId } from "../../sim/items/types";
import type { SimView } from "../../sim/view";
import { lookOf, type WorkStyleId } from "../looks";
import { statusLookOf } from "../looks/status-looks";
import { actorLookOf } from "../looks/actor-looks";
import { teamLook } from "../looks/team-looks";
import { workPoint } from "../renderers/work-points";
import { livePose } from "../rig/anchors";
import { bearingOf, type Bearing } from "../rig/bearing";
import { wristsOf } from "../rig/bound";
import { cueOf } from "../rig/cues";
import { DRAW_SCALE, toBody } from "../rig/space";
import type { RigCue, RigWork } from "../rig/work";
import type { KnownSoldier } from "../../sim/known";

/** A work the rig is told of, kept and rewritten (no allocation a frame). */
interface Work {
  style: WorkStyleId;
  x: number;
  y: number;
  z: number;
  u: number;
  tool: ItemId | null;
}

/** This frame's values for one soldier's rig. */
export interface BodyState {
  bearing: Bearing | undefined;
  alert: number;
  lit: boolean;
  work: RigWork | null;
  cue: RigCue | null;
  burden: number;
  bound: number;
  /** Someone is binding it now: the facing that puts its back to them (rad); undefined: nobody is. */
  boundFacing: number | undefined;
  /** Its hands up (the sim's `handsUp`): 1, or 0. */
  handsUp: number;
  /** The kept work record `work` points at while there is one. */
  readonly at: Work;
}

export const bodyState = (): BodyState => ({ bearing: undefined, alert: 0, lit: false, work: null, cue: null, burden: 0, bound: 0, boundFacing: undefined, handsUp: 0, at: { style: "pick", x: 0, y: 0, z: 0, u: 0, tool: null } });

/** How heavy a load a body carries (the `burden` looks: laden), 0..1 at the rig. */
export function burdenOf(s: Pick<KnownSoldier, "status" | "alive">): number {
  if (!s.alive) return 0;
  let k = 0;
  for (const inst of s.status) {
    const look = statusLookOf(inst.id)?.body;
    if (look?.kind === "burden") k = Math.max(k, look.weight * clamp01(inst.amount));
  }
  return k;
}

/** How far a body is bound by what it carries (the `bound` looks: cuffed), 0..1 at the rig. */
export function boundOf(s: Pick<KnownSoldier, "status" | "alive">): number {
  if (!s.alive) return 0;
  let k = 0;
  for (const inst of s.status) {
    const look = statusLookOf(inst.id)?.body;
    if (look?.kind === "bound") k = Math.max(k, look.amount * clamp01(inst.amount));
  }
  return k;
}

/** Cuffs going on one on his feet: the hands at the small of his back, this far behind his centre (m) and this high (body space). */
const BEHIND_REACH = 0.18;
const BEHIND_HEIGHT = 0.95;

/** How far through its channel a soldier is (0..1; 0 with none). */
const progress = (s: Readonly<KnownSoldier>): number => (s.busy && s.busy.total > 0 ? clamp01(1 - s.busy.left / s.busy.total) : 0);

const spot = { x: 0, y: 0, z: 0 };

/** Someone being bound this frame: how far the bonds have got on (0..1), and the facing that puts its back to whoever binds it (rad). */
export interface Restraint {
  progress: number;
  facing: number;
}

/** The records `restraints` hands out, kept and rewritten (no allocation a frame). */
const kept: Restraint[] = [];

/**
 * Whom the soldiers are restraining this frame, how far each has got and from which side: into `out` (cleared
 * first), by the id of the one being bound. The sim's own query says who (sim/items/restrain.ts). The records are
 * this module's, good until the next call.
 */
export function restraints(sim: SimView, out: Map<number, Restraint>): Map<number, Restraint> {
  out.clear();
  let n = 0;
  for (const s of sim.state.soldiers) {
    const b = s.busy;
    // (Cuffs going on one on his feet, from behind: he stands as he was until they are on — he may yet get away.)
    if (!s.alive || !b || b.item === "" || b.on) continue;
    const on = restraining(sim, s);
    if (!on) continue;
    const p = progress(s);
    const had = out.get(on.id);
    // (Two at one: the one further on with it has him.)
    if (had && had.progress >= p) continue;
    const r = had ?? (kept[n] ??= { progress: 0, facing: 0 });
    if (!had) n++;
    r.progress = p;
    r.facing = Math.atan2(on.y - s.y, on.x - s.x);
    out.set(on.id, r);
  }
  return out;
}

/** The work soldier `s`'s hands are at, into `st.at` (true), or none (false). */
function workOf(sim: SimView, s: Readonly<KnownSoldier>, st: BodyState): boolean {
  const b = s.busy;
  if (!s.alive || !b || b.item === "") return false;
  const look = lookOf(b.item);
  const style = look?.channel?.work;
  if (!style) return false;
  const w = st.at;
  // The spot: the entity the channel is on, as its kind says; else whoever its item restrains.
  const e = b.entity === undefined ? undefined : sim.world.get(b.entity);
  if (e) {
    if (!workPoint(e, s.x, s.y, spot)) return false;
    w.x = toBody(spot.x);
    w.y = toBody(spot.y);
    w.z = spot.z / DRAW_SCALE.z;
  } else {
    const on = restraining(sim, s);
    if (!on) return false;
    const pose = livePose(on.id);
    // On his feet (from behind): at the small of his back, where his wrists are to go.
    if (b.on) {
      w.x = toBody(on.x - Math.cos(on.aim) * BEHIND_REACH);
      w.y = toBody(on.y - Math.sin(on.aim) * BEHIND_REACH);
      w.z = BEHIND_HEIGHT;
    } else if (pose) wristsOf(pose, w);
    else {
      w.x = toBody(on.x);
      w.y = toBody(on.y);
      w.z = 0.6;
    }
  }
  w.style = style;
  w.u = progress(s);
  w.tool = b.item;
  return true;
}

/**
 * This frame's values for soldier `s`'s rig, into `st` (returned); `by`: someone binding it now (`restraints`), or
 * nobody; `up`: it still stands (alive, or down in the sim with its fall not shown yet: the soldiers system's).
 */
export function stepBodyState(sim: SimView, s: Readonly<KnownSoldier>, st: BodyState, by: Readonly<Restraint> | undefined, up = s.alive): BodyState {
  // An infected actor can be on any team, including one with no bearing.
  st.bearing = bearingOf(actorLookOf(s.actor)?.skin.infection ? "stalker" : teamLook(sim.state, s.team)?.bearing);
  // (A guard's alert is the guards' brain's: sim/guards/alert.ts — 0 calm, 1 suspicious, 2 alarmed.)
  st.alert = up ? s.alert : 0;
  st.lit = up && s.flashlight;
  st.work = workOf(sim, s, st) ? st.at : null;
  st.cue = up ? cueOf(s.id) : null;
  st.burden = burdenOf(s);
  st.bound = Math.max(boundOf(s), s.alive && by ? by.progress : 0);
  st.boundFacing = s.alive && by ? by.facing : undefined;
  st.handsUp = up && s.handsUp ? 1 : 0;
  return st;
}
