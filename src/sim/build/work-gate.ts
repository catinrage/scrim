/**
 * WORKS "gate" (sim/build/types.ts `GateWork`): a door in a wall that opens for its own side — the Team Gate's. A
 * tile building: shut, its tile stands wall-high (sim/build/tiles.ts: its own tile, with its hit points and its
 * armour) and stops bodies, rounds, sight and light for everyone, both ways; enemies have to blow it open.
 *
 * - **It opens for a friend**: a living soldier of its side within `reach` m of its tile, with the floor clear to
 *   it. Like a door (sim/doors/door.ts) it is passable — and seen through — from the moment it starts to slide; it
 *   slides back `linger` s after the last friend has gone, and the doorway closes only when its leaf is home, never
 *   on a body: one standing in it holds it open.
 * - **Blocking that depends on team** (`bars`): while it is open its doorway is still a wall to everyone who is not
 *   of its side — they cannot follow a friend through, nor stand in it to hold it open. Rounds, grenades and eyes
 *   pass an open gate both ways: whoever opens it is exposed through it.
 * - Bots: a way through for its own side, a wall for the rest, open or shut (sim/bot-buildings.ts).
 * - `building` says "open" as it starts to slide, "closing" as its leaf starts back and "shut" as it is home; its
 *   opening and its shutting are heard (sim/noise.ts).
 */
import type { SimRead } from "../context";
import { tilesClear } from "../los";
import { makeNoise } from "../noise";
import { friendly } from "../teams/teams";
import { TICK_DT } from "../types";
import { LAYER } from "../world/entity";
import { nearestOn, toBox } from "./geometry";
import { say } from "./say";
import { syncTiles } from "./tiles";
import type { BuildingDef, BuildingEntity, GateWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";
import type { Known } from "../known";

/**
 * A gate's state: how far its leaf has slid (0 shut — its tile wall — .. 1 open), how long since a friend was by it
 * (s), and the friend it last opened for (its sounds are put down to him: his enemies go and look, his side does not).
 */
export interface GateState extends WorkState {
  open: number;
  alone: number;
  by: number;
}

/** The hand's width outside its tile a friend's line to it ends (m): the floor there is the doorway's own. */
const EDGE = 0.02;

const near: number[] = [];
const at = { x: 0, y: 0 };

/** The living friend of gate `e`'s side by it — within the work's reach of its tile, the floor clear to its edge —, the first by id; -1: none. */
function friendBy(ctx: SimRead, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: GateWork): number {
  const side = { id: e.owner, team: e.team };
  for (const id of ctx.world.near(e.x, e.y, work.reach + 1, LAYER.Body, near)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || s.hidden || !friendly(ctx.state, side, s)) continue;
    const d = toBox(def, e, s.x, s.y);
    if (d > work.reach) continue;
    // In the doorway already, or the floor clear to the gate's near edge (not a friend behind the wall beside it).
    if (d <= 0) return s.id;
    nearestOn(def, e, s.x, s.y, at);
    const k = (d - EDGE) / d;
    if (tilesClear(ctx.map, s.x, s.y, s.x + (at.x - s.x) * k, s.y + (at.y - s.y) * k)) return s.id;
  }
  return -1;
}

export const GATE: WorkBehaviour<GateWork, GateState> = {
  kind: "gate",
  init: () => ({ open: 0, alone: 0, by: -1 }),
  step(ctx, e, def, work, st, powered) {
    const friend = powered ? friendBy(ctx, e, def, work) : -1;
    st.alone = friend >= 0 ? 0 : st.alone + TICK_DT;
    const step = TICK_DT / Math.max(work.slide, TICK_DT);
    if (friend >= 0) {
      if (st.open >= 1) return;
      const shut = st.open <= 0;
      st.open = Math.min(1, st.open + step);
      if (!shut) return;
      // It starts to slide: the doorway is open from now.
      st.by = friend;
      syncTiles(ctx, e, def);
      say(ctx, e, "open", friend);
      makeNoise(ctx, { x: e.x, y: e.y, z: 1, reach: work.noise, by: friend, source: def.id, sourceId: e.id });
      return;
    }
    if (st.open <= 0 || st.alone < work.linger) return;
    // Its leaf starts back: the tick its wait is over.
    if (st.alone - TICK_DT < work.linger) say(ctx, e, "closing", st.by);
    const next = st.open - step;
    if (next > 0) {
      st.open = next;
      return;
    }
    // Home: its tile is wall again — unless a body stands in the doorway, which holds it a crack open.
    st.open = 0;
    if (syncTiles(ctx, e, def) !== null) {
      st.open = step;
      return;
    }
    say(ctx, e, "shut", st.by);
    makeNoise(ctx, { x: e.x, y: e.y, z: 1, reach: work.noise, by: st.by, source: def.id, sourceId: e.id });
  },
  lowered: (_work, st) => st.open > 0,
  bars: (ctx, e, _def, _work, st, s) => st.open > 0 && !friendly(ctx.state, { id: e.owner, team: e.team }, s),
  passes: (ctx, e, _def, _work, _st, s) => friendly(ctx.state, { id: e.owner, team: e.team }, s),
};
