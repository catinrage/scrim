import { control } from "../hooks/control";
/**
 * The `flag` entity kind (Capture the Flag; definition: FLAGS, content/ctf.ts): a team's flag, one for the whole match,
 * spawned on its stand as the match is set up (sim/teams/mode-ctf.ts) and put back there by every new match (it is a
 * piece of the world as the match began: sim/round-restore.ts). It steps after the soldiers have moved.
 *
 * - **Home**, on its stand: an enemy of its team who touches it — a living player on foot, its centre within the
 *   definition's `touch` of the flag with nothing solid between, carrying no flag — takes it.
 * - **Carried**, it is where its carrier is, and its carrier wears the definition's `burden` (slower) for as long as
 *   it carries it; it keeps its weapons. It is dropped where he stands as he dies or leaves the match (and on Drop,
 *   where the definition allows it: Capture the Flag's does not). Brought onto the ground of its carrier's own base
 *   while his own team's flag is home, it is **captured**: his team scores, and the flag is home again.
 * - **Dropped**, it lies where it fell, its clock running: touched by one of its own team it goes home at once;
 *   touched by an enemy it is taken again (the nearest toucher has it); untouched for the definition's `returnTime` it
 *   goes home by itself. One that lies where nobody can walk to its stand from goes home at once.
 *
 * Nothing but its clock moves it while no match is played (a match's end holds everyone where they stand). It says
 * every change in a `flag` event (sim/ctf/state.ts `flagNews`).
 */
import * as smath from "../../core/smath";
import { BUTTON, hasButton } from "../command";
import { FLAGS } from "../content";
import type { SimContext, SimWhole } from "../context";
import { applyStatus, endStatus, isHeld, statusOf } from "../damage/status";
import { tilesClear } from "../los";
import { inRegion, type Region } from "../map-regions";
import type { Soldier } from "../state";
import { friendly, hostile } from "../teams/teams";
import { score } from "../teams/teams";
import { PHASE, type EntityFields, type EntityKindDef } from "../world/entity";
import { basesOf, baseOfTeam } from "./map";
import { credit, ctfLive, ctfOf, flagNews } from "./state";
import { FLAG_KIND, FLAG_NEWS, FLAG_RETURN, FLAG_STATE, type FlagDef, type FlagEntity } from "./types";
import { reachable } from "./ways";

/** A burden lasts as long as the flag is carried: the hold its status is dosed with (s) — longer than any match. */
export const BURDEN_HOLD = 1e6;

export const FLAG: EntityKindDef<FlagEntity> = {
  id: FLAG_KIND,
  // After the soldiers have moved: a carried flag is where its carrier stands this tick, and a touch is where he is.
  phase: PHASE.Loose,
  // (Touched, not used: E does nothing to it, and nothing queries it by place.)
  layers: 0,
  extent: () => 0,
  interpolate: false,
  // A match's own pieces: a new match puts it back on its stand (sim/round-restore.ts), never takes it away.
  roundScoped: false,
  step: stepFlag,
  // One its carrier may let go of takes G (stepCarried), not the hands (sim/drop-hand.ts).
  takesDrop: (_ctx, e, s) => e.carrier === s.id && flagDef(e).droppable,
};

/** A flag's definition. */
export const flagDef = (e: Readonly<Pick<FlagEntity, "def">>): FlagDef => FLAGS.get(e.def);

/** The flags in the world. */
export const flagsIn = (ctx: Pick<SimWhole, "world">): readonly FlagEntity[] => ctx.world.all(FLAG);

/** Team `team`'s flag (undefined: it has none — no base of its own on the map). */
export const flagOfTeam = (ctx: Pick<SimWhole, "world">, team: number): FlagEntity | undefined => flagsIn(ctx).find((e) => e.team === team);

/** The flag soldier `id` carries, if any. */
export const flagCarriedBy = (ctx: Pick<SimWhole, "world">, id: number): FlagEntity | undefined => flagsIn(ctx).find((e) => e.carrier === id);

/** Team `team`'s flag at `base` (its stand: the region's point, facing its angle) — the kind's one factory, the record's keys in a fixed order. */
export function spawnFlag(ctx: SimContext, def: FlagDef, base: Readonly<Region>, team: number): FlagEntity {
  const angle = smath.atan2(base.uy, base.ux);
  const fields: EntityFields<FlagEntity> = {
    x: base.x,
    y: base.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle,
    owner: -1,
    team,
    def: def.id,
    state: FLAG_STATE.Home,
    carrier: -1,
    homeX: base.x,
    homeY: base.y,
    homeAngle: angle,
    since: ctx.state.time,
    until: -1,
    by: -1,
    dropHeld: false,
  };
  return ctx.world.spawn(FLAG, fields);
}

/** One tick of a flag, by its state. */
function stepFlag(ctx: SimContext, e: FlagEntity): void {
  const def = flagDef(e);
  if (e.state === FLAG_STATE.Carried) return stepCarried(ctx, e, def);
  if (e.state === FLAG_STATE.Dropped && ctx.state.time >= e.until) return goHome(ctx, e, -1, FLAG_RETURN.Time);
  if (!ctfLive(ctx)) return;
  const s = toucher(ctx, e, def);
  if (!s) return;
  if (friendly(ctx.state, s, e)) goHome(ctx, e, s.id, FLAG_RETURN.Touch);
  else take(ctx, e, def, s);
}

/** May `s` touch flag `e` at all: a living player on foot — an enemy carrying no flag, or (where it lies) a friend? */
function mayTouch(ctx: SimContext, e: FlagEntity, s: Soldier): boolean {
  if (!s.alive || s.summon !== null || s.seat >= 0) return false;
  if (hostile(ctx.state, s, e)) return !s.handsUp && flagCarriedBy(ctx, s.id) === undefined;
  return e.state === FLAG_STATE.Dropped && friendly(ctx.state, s, e);
}

/** The soldier touching flag `e` (the nearest of several; the first in the roster among equals), or null. */
function toucher(ctx: SimContext, e: FlagEntity, def: FlagDef): Soldier | null {
  let best: Soldier | null = null;
  let bestD = def.touch;
  for (const s of ctx.state.soldiers) {
    if (!mayTouch(ctx, e, s)) continue;
    const d = smath.hypot(s.x - e.x, s.y - e.y);
    if (d > bestD || (d === bestD && best) || !tilesClear(ctx.map, s.x, s.y, e.x, e.y)) continue;
    best = s;
    bestD = d;
  }
  return best;
}

/** Enemy `s` takes flag `e` — off its stand, or where it lay — and wears its burden. */
function take(ctx: SimContext, e: FlagEntity, def: FlagDef, s: Soldier): void {
  if (ctx.hooks.objectiveStart.size && !control(ctx, "objectiveStart", { soldierId: s.id, entityId: e.id, objective: "flag", duration: 0 })) return;
  const from = e.state === FLAG_STATE.Home ? "stand" : "field";
  e.state = FLAG_STATE.Carried;
  e.carrier = s.id;
  e.by = s.id;
  e.since = ctx.state.time;
  e.until = -1;
  // A Drop held as it is taken up is no press.
  e.dropHeld = true;
  ride(e, s);
  burden(ctx, s, def);
  credit(ctx, s.id, "takes");
  flagNews(ctx, FLAG_NEWS.Taken, e, { by: s.id, side: s.team, note: from });
}

/** The flag is where its carrier is. */
function ride(e: FlagEntity, s: Soldier): void {
  e.x = s.x;
  e.y = s.y;
  e.z = 0;
  e.angle = s.aim;
}

/** Its carrier wears its burden for as long as he carries it (a respawn or a cleanse that took it off: it is back on). */
function burden(ctx: SimContext, s: Soldier, def: FlagDef): void {
  if (statusOf(s, def.burden) === undefined) applyStatus(ctx, s, def.burden, 1, { source: def.id, by: s.id, hold: BURDEN_HOLD });
}

/** Carried: it rides with its carrier — who may die, leave, let go of it, or bring it home. */
function stepCarried(ctx: SimContext, e: FlagEntity, def: FlagDef): void {
  const s = ctx.world.soldier(e.carrier);
  if (!s) return drop(ctx, e, def, null, "gone");
  if (!s.alive) return drop(ctx, e, def, s, "died");
  // Drop (G), on its press, where the flag may be let go of: `s.buttons` is this tick's by now.
  const down = hasButton(s.buttons, BUTTON.Drop);
  const pressed = down && !e.dropHeld;
  e.dropHeld = down;
  if (def.droppable && pressed && !isHeld(s)) return drop(ctx, e, def, s, "dropped");
  ride(e, s);
  burden(ctx, s, def);
  if (ctfLive(ctx) && onOwnBase(ctx, s) && ownFlagHome(ctx, s.team)) capture(ctx, e, def, s);
}

/** Is `s` on the ground of its own team's base? */
function onOwnBase(ctx: SimContext, s: Soldier): boolean {
  const base = baseOfTeam(ctx.map.data, ctx.state, s.team);
  return base !== null && inRegion(base, s.x, s.y);
}

/** Is team `team`'s flag home (or has it none to lose)? */
function ownFlagHome(ctx: SimContext, team: number): boolean {
  const own = flagOfTeam(ctx, team);
  return !own || own.state === FLAG_STATE.Home;
}

/** The carrier of `e` (`s`; null: he is gone) lets go of it where he stood (`why`: "died", "gone", "dropped"): it lies there, its clock running. */
function drop(ctx: SimContext, e: FlagEntity, def: FlagDef, s: Soldier | null, why: string): void {
  const by = e.carrier;
  const now = ctx.state.time;
  e.state = FLAG_STATE.Dropped;
  e.carrier = -1;
  e.by = by;
  e.since = now;
  e.until = now + def.returnTime;
  e.dropHeld = false;
  if (s) {
    e.x = s.x;
    e.y = s.y;
    endStatus(ctx, s, def.burden, why);
  }
  e.z = 0;
  onFloor(ctx, e);
  flagNews(ctx, FLAG_NEWS.Dropped, e, { by, side: s?.team ?? -1, note: why });
  // Where nobody can walk back to its stand from, it does not lie: it goes home.
  const base = baseIndex(ctx, e.team);
  if (base >= 0 && !reachable(ctx.map, base, e.x, e.y)) goHome(ctx, e, -1, FLAG_RETURN.Reach);
}

/** A flag let go of over something solid (its carrier up on a block, a deck) lies on the open floor next to it, if there is any within a step. */
function onFloor(ctx: SimContext, e: FlagEntity): void {
  const tx = Math.floor(e.x);
  const ty = Math.floor(e.y);
  if (ctx.map.isWalkable(tx, ty)) return;
  let best = Number.POSITIVE_INFINITY;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!ctx.map.isWalkable(tx + dx, ty + dy)) continue;
      const x = tx + dx + 0.5;
      const y = ty + dy + 0.5;
      const d = smath.hypot(x - e.x, y - e.y);
      if (d < best) {
        best = d;
        e.x = x;
        e.y = y;
      }
    }
  }
}

/** The index of team `team`'s base among the map's (-1: it has none). */
function baseIndex(ctx: SimContext, team: number): number {
  const base = baseOfTeam(ctx.map.data, ctx.state, team);
  return base ? basesOf(ctx.map.data).indexOf(base) : -1;
}

/** Flag `e` goes back to its stand (`by`: who returned it, -1: nobody; `why`: FLAG_RETURN). */
function goHome(ctx: SimContext, e: FlagEntity, by: number, why: string): void {
  flagNews(ctx, FLAG_NEWS.Returned, e, { by, side: by >= 0 ? e.team : -1, note: why });
  home(ctx, e, by);
  if (by >= 0) {
    credit(ctx, by, "returns");
    const st = ctfOf(ctx.state);
    if (st && st.returns[e.team] !== undefined) st.returns[e.team]!++;
  }
}

/** On its stand again. */
function home(ctx: SimContext, e: FlagEntity, by: number): void {
  e.state = FLAG_STATE.Home;
  e.carrier = -1;
  e.x = e.homeX;
  e.y = e.homeY;
  e.z = 0;
  e.angle = e.homeAngle;
  e.since = ctx.state.time;
  e.until = -1;
  e.by = by;
  e.dropHeld = false;
}

/** `s` brought enemy flag `e` home: his team scores (the teams' scores are the captures), the flag goes back to its stand. */
function capture(ctx: SimContext, e: FlagEntity, def: FlagDef, s: Soldier): void {
  const st = ctfOf(ctx.state);
  if (!st) return;
  if (ctx.hooks.objectiveComplete.size && !control(ctx, "objectiveComplete", { soldierId: s.id, entityId: e.id, objective: "capture", team: s.team })) return;
  score(ctx.state, s.team, 1, ctx);
  if (st.captures[s.team] !== undefined) st.captures[s.team] = ctx.state.teams[s.team]?.score ?? st.captures[s.team]!;
  credit(ctx, s.id, "captures");
  endStatus(ctx, s, def.burden, "captured");
  flagNews(ctx, FLAG_NEWS.Captured, e, { by: s.id, side: s.team, value: st.captures[s.team] ?? 0 });
  home(ctx, e, s.id);
}
