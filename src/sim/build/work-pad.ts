/**
 * WORKS "pad" (sim/build/types.ts `PadWork`): a pad that sends whoever stands on it to its other end — the
 * Teleporter Pads'. A pair is two buildings of one owner: an entrance (`role` "in") and an exit ("out"); the
 * entrance is linked to its owner's exit while one stands whole.
 *
 * - **Stand on the entrance** — a living body on the floor within `radius` m of its middle, friend or foe: the pad
 *   does not ask whose it is — for `dwell` s, and it is at the exit: a jump, by the jumps' one room rule
 *   (sim/warp.ts `roomNear`: on the exit, or pushed out of what it overlaps there, no further than `nudge` m). It
 *   keeps its velocity, its facing and what its hands are doing. `warp` says so (how "pad"), and each pad its own
 *   `building` event ("sent", "received").
 * - **No room at the exit** (something stands on it that is no soldier, a wall was built over it): nothing happens
 *   (`warpFail` "no-room", `building` "jammed") and the count starts again — said again ("charging") for whoever
 *   still stands on it.
 * - **It rests** `rest` s after each jump, taking nobody; a pad with no exit standing takes nobody at all.
 * - One at a time: the one who has stood on it longest (the first by the roster among those who stepped on together).
 *
 * Its state: who it is counting for (`rider`, -1 nobody), for how long (`dwell`), and how long it still rests.
 */
import * as smath from "../../core/smath";
import { BUILDINGS } from "../content";
import type { SimContext, SimRead, SimWhole } from "../context";
import { TICK_DT } from "../types";
import { roomNear, warpFail, warpSoldier } from "../warp";
import { LAYER } from "../world/entity";
import { BUILDING } from "./building";
import { say } from "./say";
import type { BuildingDef, BuildingEntity, PadWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";
import type { Known } from "../known";

export interface PadState extends WorkState {
  rider: number;
  dwell: number;
  rest: number;
}

/** What a pad's jump is called (`warp.how`). */
export const PAD_JUMP = "pad";

const near: number[] = [];
const at = { x: 0, y: 0 };

/** The pad work of definition `def`, if it has one. */
const padOf = (def: BuildingDef): PadWork | undefined => def.works.find((w): w is PadWork => w.kind === "pad");

/**
 * The exit entrance `e` sends to: its owner's pad of role "out" standing whole (the first by id), or null: none —
 * the entrance is idle.
 */
export function exitOf(ctx: SimWhole, e: Readonly<Known<BuildingEntity>>): BuildingEntity | null;
export function exitOf(ctx: SimRead, e: Readonly<Known<BuildingEntity>>): Known<BuildingEntity> | null;
export function exitOf(ctx: SimRead, e: Readonly<Known<BuildingEntity>>): Known<BuildingEntity> | null {
  for (const o of ctx.world.all(BUILDING)) {
    if (o.owner !== e.owner || o.progress < 1 || o === e) continue;
    if (padOf(BUILDINGS.get(o.def))?.role === "out") return o;
  }
  return null;
}

export const PAD: WorkBehaviour<PadWork, PadState> = {
  kind: "pad",
  init: () => ({ rider: -1, dwell: 0, rest: 0 }),
  step(ctx, e, def, work, st, powered) {
    if (st.rest > 0) st.rest = Math.max(0, st.rest - TICK_DT);
    const exit = work.role === "in" && powered && st.rest <= 0 ? exitOf(ctx, e) : null;
    if (!exit) {
      st.rider = -1;
      st.dwell = 0;
      return;
    }
    // Who stands on it: the one it was counting for while it stays, else the first there by the roster.
    let rider = -1;
    for (const id of ctx.world.near(e.x, e.y, work.radius, LAYER.Body, near)) {
      const s = ctx.world.soldier(id);
      if (!s || !s.alive || s.hidden || s.seat >= 0 || s.lift > 0 || smath.hypot(s.x - e.x, s.y - e.y) > work.radius) continue;
      if (id === st.rider) {
        rider = id;
        break;
      }
      if (rider < 0) rider = id;
    }
    if (rider !== st.rider) {
      st.rider = rider;
      st.dwell = 0;
      if (rider >= 0) say(ctx, e, "charging", rider);
    }
    if (rider < 0) return;
    st.dwell += TICK_DT;
    if (st.dwell < work.dwell - 1e-9) return;
    send(ctx, e, def, work, st, exit);
  },
};

/** The entrance's count is full: its rider jumps to `exit`, where there is room for it. */
function send(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: PadWork, st: PadState, exit: BuildingEntity): void {
  const s = ctx.world.soldier(st.rider);
  st.dwell = 0;
  if (!s) {
    st.rider = -1;
    return;
  }
  if (!roomNear(ctx, exit.x, exit.y, s.radius, work.nudge, at)) {
    warpFail(ctx, s.id, PAD_JUMP, def.id, "no-room", exit.x, exit.y);
    say(ctx, e, "jammed", s.id);
    // It counts for nobody now: the next tick finds whoever still stands on it, and says it counts again.
    st.rider = -1;
    return;
  }
  st.rider = -1;
  st.rest = work.rest;
  say(ctx, e, "sent", s.id);
  warpSoldier(ctx, s, at.x, at.y, { how: PAD_JUMP, item: def.id, sourceId: e.id, otherId: -1 });
  say(ctx, exit, "received", s.id);
}

/** How full entrance state `st`'s count is, 0..1 (the client's ring round whoever stands on it). */
export const padCharge = (work: PadWork, st: Readonly<PadState>): number => (st.rider < 0 ? 0 : Math.min(1, st.dwell / work.dwell));
