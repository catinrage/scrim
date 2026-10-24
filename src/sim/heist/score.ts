/**
 * How a heist ends and what it was worth (docs/plan M14):
 *
 * - **Secured**: a thief still in play carries a piece of loot into a way out
 *   (one of the mode's extraction zones): it is gone, and what it was worth is
 *   counted (`money`). He may go back for more.
 * - **Won**: with something secured, a thief still in play stands in a way out
 *   empty-handed for LEAVE seconds — the thieves are away with what they have.
 * - **Lost**: there were thieves, and none is left in play — every one is
 *   caught (or dead).
 *
 * Then it is over: the result, the thief who got out and the time are in the
 * state, a `heist` "won" or "lost" event says so, and play is held (the mode's
 * `frozen`). The score is what the state counted on the way — the time, the
 * loot lifted, the alarms raised, the times a thief was seen — and its stars:
 * three for a clean job (no alarm was ever raised), two with one alarm, one
 * with more; none for a heist lost.
 */
import { AREA } from "../areas/area";
import { inArea } from "../areas/apply";
import type { AreaEntity } from "../areas/types";
import type { SimContext } from "../context";
import { bodyTop } from "../stance";
import { CUFFS } from "./cuffs";
import { carriedBy, LOOT, lootDef, secureLoot } from "./loot";
import { announce, heistOn, thiefInPlay } from "./state";
import { HEIST_OBJECTIVE, HEIST_RESULT, HEIST_SIDE, type HeistState } from "./types";
import type { KnownSoldier } from "../known";

/** How long (s) a thief stands in a way out empty-handed, with something secured, before the thieves are away. */
export const LEAVE = 3;

/** The stars of a heist that ended as `st` says: 0 lost; won, 3 with no alarm, 2 with one, 1 with more. */
export function starsOf(st: Readonly<Pick<HeistState, "result" | "alarms">>): number {
  if (st.result !== HEIST_RESULT.Won) return 0;
  return st.alarms <= 0 ? 3 : st.alarms === 1 ? 2 : 1;
}

/** The heist's ways out still in the world, in the state's order. */
function zonesOf(ctx: SimContext, st: Readonly<HeistState>): AreaEntity[] {
  const out: AreaEntity[] = [];
  for (const id of st.zones) {
    const e = ctx.world.get(id);
    if (e?.kind === AREA.id) out.push(e as AreaEntity);
  }
  return out;
}

/** The way out soldier `s` stands in now, or null. */
export function wayOutOf(ctx: SimContext, st: Readonly<HeistState>, s: Readonly<KnownSoldier>): AreaEntity | null {
  for (const zone of zonesOf(ctx, st)) if (inArea(ctx, zone, s.x, s.y, bodyTop(s))) return zone;
  return null;
}

/**
 * What the heist has counted of the world this tick: the thieves the cuffs hold, the loot lifted, and what is to do
 * next — the loot on a thief's back is to be carried out, loot lying about is to be taken, and with none out of a
 * safe yet a lock is to be worked.
 */
export function countHeist(ctx: SimContext, st: HeistState): void {
  for (const c of ctx.world.all(CUFFS)) {
    const s = ctx.world.soldier(c.on);
    if (s && s.team === HEIST_SIDE.Thieves && !st.caught.includes(s.id)) st.caught.push(s.id);
  }
  // (Secured loot is gone from the world: it counts on in `secured`.)
  let loot = st.secured;
  let objective: string = HEIST_OBJECTIVE.Safe;
  for (const e of ctx.world.all(LOOT)) {
    if (e.taken) loot += lootDef(e).value;
    const carrier = e.carrier >= 0 ? ctx.world.soldier(e.carrier) : undefined;
    if (carrier && thiefInPlay(st, carrier)) objective = HEIST_OBJECTIVE.Out;
    // (Loot lying where the level put it is no step of the job: the safe's, out of it or put down, is.)
    else if (objective === HEIST_OBJECTIVE.Safe && (e.taken || e.safe >= 0)) objective = HEIST_OBJECTIVE.Loot;
  }
  st.loot = loot;
  st.objective = objective;
}

/** It is over: `result`, at this time, with its stars. */
function endHeist(ctx: SimContext, st: HeistState, result: string): void {
  st.result = result;
  st.endedAt = ctx.state.time;
  st.stars = starsOf(st);
}

/**
 * One tick of the ending (the mode's tick, once the world has moved): loot carried into a way out is secured; a thief
 * standing there empty-handed with something secured starts the clock to leave (LEAVE s: won) — stepping out stops it;
 * every thief caught, it is lost.
 */
export function stepResult(ctx: SimContext, st: HeistState): void {
  if (!heistOn(st)) return;
  let thieves = 0;
  let inPlay = 0;
  let leaving: { id: number; zone: number; x: number; y: number } | null = null;
  for (const s of ctx.state.soldiers) {
    // (The thieves themselves: something one of them summoned is not one — sim/summons/summon.ts.)
    if (s.team !== HEIST_SIDE.Thieves || s.summon) continue;
    thieves++;
    if (!thiefInPlay(st, s)) continue;
    inPlay++;
    const zone = wayOutOf(ctx, st, s);
    if (!zone) continue;
    const bag = carriedBy(ctx, s.id);
    if (bag) {
      st.money += secureLoot(ctx, bag);
      st.secured++;
    } else if (st.secured > 0) leaving ??= { id: s.id, zone: zone.id, x: s.x, y: s.y };
  }
  if (!leaving) st.leaveAt = -1;
  else if (st.leaveAt < 0) st.leaveAt = ctx.state.time;
  else if (ctx.state.time - st.leaveAt >= LEAVE) {
    st.winner = leaving.id;
    endHeist(ctx, st, HEIST_RESULT.Won);
    announce(ctx, "won", { by: leaving.id, entityId: leaving.zone, x: leaving.x, y: leaving.y, value: st.stars });
    return;
  }
  if (thieves === 0 || inPlay > 0) return;
  endHeist(ctx, st, HEIST_RESULT.Lost);
  // Who caught the last of them, and whom (nobody: the last one died).
  const last = st.caught[st.caught.length - 1] ?? -1;
  const cuffs = ctx.world.all(CUFFS).find((c) => c.on === last);
  const thief = ctx.world.soldier(last);
  announce(ctx, "lost", { by: cuffs?.owner ?? -1, target: last, entityId: cuffs?.id ?? -1, x: thief?.x ?? 0, y: thief?.y ?? 0 });
}
