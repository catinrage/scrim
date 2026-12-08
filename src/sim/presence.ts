/**
 * Players come and go (docs/plan M8.8): what becomes of a body while its player is away, when it is back, and once it
 * has left for good — and who watches. A match's server says each by action (sim/actions.ts: `away`, `back`, `quit`,
 * `watch`, `unwatch` — server/match-server.ts holds the seat, and knows whose link is down); what the body does is
 * its mode's, as data (sim/teams/modes.ts):
 *
 * - **Away** (`GameModeDef.away`), its seat held: "stands" — nobody takes it: it holds its last command a moment
 *   (`rules.commandHold`), then stands where it was left; "bot" — a bot takes it as it is, mid-reload or down, and
 *   plays on; "out" — it is taken out of the match (the bench: `SimState.bench`), out of any seat, and leaves the
 *   roster. Either way it is marked (`Soldier.away`) and said once (`presence`).
 * - **Back**: the bot hands it over as it stands; from the bench it is put back as itself — its id, its score — alive
 *   where its mode puts one that joins.
 * - **Gone for good** (`GameModeDef.gone`): "bot" — the body is a bot's from now on, under the name of the bot whose
 *   place its player took (`as`; it took nobody's: it goes — a side that had grown is its size again); "out" — it
 *   goes. What it owned in the world follows each thing's own rule (`bereave`, as every soldier that leaves the
 *   roster: sim/summons/summon.ts `strike`).
 * - **Who watches** (`SimState.watchers`): a row a watcher on the roster, no body and no score — so that everyone's
 *   scoreboard can name them.
 * - **Another side** (`leaveSide`: CS's team change — server/team-change.ts): the soldier, alive, falls where it
 *   stands — nobody's kill, nothing scored —, then its body is its mode's as a leaver's is (`quit`).
 *
 * Nothing of it exists in a match nobody was ever away from: no field, no event, the same bits.
 */
import type { SimContext } from "./context";
import { killSoldier } from "./death";
import { ALERT, ALERT_WHY, setAlert } from "./guards/alert";
import { stepNoticed } from "./guards/noticed";
import { resetLoadout } from "./loadout";
import { leaveSeat } from "./seats/seats";
import { placeAtSpawn } from "./soldiers";
import { guardAtSpawn } from "./spawn-guard";
import { createBotBrain, type Soldier, type WatcherRow } from "./state";
import { bereave, strike } from "./summons/summon";
import { loadoutFor, modeOf, spawnFor } from "./teams/mode-registry";
import { isTeam } from "./teams/teams";
import { NO_TEAM } from "./types";

/** What a body does while its player is away, under the mode in play. */
export const awayRule = (ctx: Pick<SimContext, "state">): "stands" | "bot" | "out" => modeOf(ctx).away ?? "stands";

/** What becomes of a body whose player left for good, under the mode in play. */
export const goneRule = (ctx: Pick<SimContext, "state">): "bot" | "out" => modeOf(ctx).gone ?? "out";

/** A bot has soldier `s` from now on: a fresh mind, and nothing of its player's last command held on it. */
export function botTakes(s: Soldier): void {
  s.isBot = true;
  s.bot = createBotBrain();
  s.lastCommand = null;
  s.missed = 0;
}

/** Soldier `s` is a player's from now on: its mind goes, and what a guard's mind had made of things with it (sim/guards/alert.ts). */
export function playerTakes(ctx: SimContext, s: Soldier): void {
  s.isBot = false;
  s.bot = null;
  // A guard taken over thinks no more: its alert and its notice were its brain's.
  setAlert(ctx, s, ALERT.Calm, s.x, s.y, ALERT_WHY.Clear);
  s.notice = 0;
  stepNoticed(ctx);
}

const say = (ctx: SimContext, s: Readonly<Soldier>, what: "away" | "back" | "left", name = s.name): void => ctx.emit("presence", { soldierId: s.id, name, team: s.team, what });

/** The soldier on the bench with this id, and its place there (-1: none). */
function benched(ctx: SimContext, id: number): number {
  const bench = ctx.state.bench;
  return bench ? bench.findIndex((s) => s.id === id) : -1;
}

/** Take soldier `i` of the bench off it; the bench goes with its last. */
function offBench(ctx: SimContext, i: number): Soldier {
  const bench = ctx.state.bench!;
  const [s] = bench.splice(i, 1);
  if (bench.length === 0) delete ctx.state.bench;
  return s!;
}

/**
 * The player of soldier `id` is away (the `away` action; see the header). False, changing nothing, for nobody, a bot,
 * something summoned, or one that is away already.
 */
export function goAway(ctx: SimContext, id: number): boolean {
  const list = ctx.state.soldiers;
  const i = list.findIndex((s) => s.id === id);
  const s = list[i];
  if (!s || s.isBot || s.summon || s.away) return false;
  const rule = awayRule(ctx);
  s.away = true;
  say(ctx, s, "away");
  if (rule === "bot") botTakes(s);
  else if (rule === "out") {
    // Out of any seat it held, out of the roster and the world: nobody sees it, nothing hits it — as one who left.
    leaveSeat(ctx, s, "gone");
    list.splice(i, 1);
    ctx.world.forgetSoldier(id);
    (ctx.state.bench ??= []).push(s);
    ctx.emit("leave", { soldierId: id });
  }
  return true;
}

/** The player of soldier `id` is back (the `back` action; see the header). False for one that was not away. */
export function comeBack(ctx: SimContext, id: number): boolean {
  const on = benched(ctx, id);
  if (on >= 0) {
    const s = offBench(ctx, on);
    delete s.away;
    putBack(ctx, s);
    say(ctx, s, "back");
    return true;
  }
  const s = ctx.state.soldiers.find((o) => o.id === id);
  if (!s || !s.away) return false;
  delete s.away;
  // (Whatever had it: a bot hands it over as it stands.)
  if (s.isBot) playerTakes(ctx, s);
  say(ctx, s, "back");
  return true;
}

/** A soldier off the bench, back in the match as itself: alive and whole where its mode puts one that joins, in its mode's kit. */
function putBack(ctx: SimContext, s: Soldier): void {
  // (Its side may be gone — another match's teams: it has no place to come back to, and stays out.)
  if (!isTeam(ctx.state, s.team)) return;
  const spot = spawnFor(ctx, s, true) ?? { index: 0, spawn: ctx.map.data.spawns[0]! };
  s.spawnIndex = spot.index;
  placeAtSpawn(s, spot.spawn, ctx.state.rules.armour);
  resetLoadout(ctx.state, s, loadoutFor(ctx, s));
  guardAtSpawn(ctx, s);
  s.lastCommand = null;
  s.missed = 0;
  ctx.state.soldiers.push(s);
  ctx.world.touch(s);
  ctx.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
}

/**
 * The player of soldier `id` has left for good (the `quit` action; see the header). `as`: the name of the bot whose
 * place it had taken. False for nobody, and for a body that is no player's — a bot's own, a summon — unless a bot
 * has it for a player who was away.
 */
export function quit(ctx: SimContext, id: number, as?: string, clearScore = false): boolean {
  const on = benched(ctx, id);
  if (on >= 0) {
    // It never came back: its body left the roster when it was taken out; what it owned follows now.
    const s = offBench(ctx, on);
    say(ctx, s, "left");
    bereave(ctx, id);
    return true;
  }
  const s = ctx.state.soldiers.find((o) => o.id === id);
  if (!s || s.summon || (s.isBot && !s.away)) return false;
  const name = s.name;
  say(ctx, s, "left", name);
  if (goneRule(ctx) === "bot" && as !== undefined) {
    delete s.away;
    if (!s.isBot) botTakes(s);
    s.name = as;
    // When the player switched sides (carrying their own score row to the new side), clear the inherited bot's row.
    if (clearScore) {
      s.kills = 0;
      s.deaths = 0;
      s.assists = 0;
    }
    return true;
  }
  return strike(ctx, id);
}

/** A watcher comes (the `watch` action): a row on the roster. False for a number that is a soldier's (0 or more), or one that watches already. */
export function watch(ctx: SimContext, row: Readonly<WatcherRow>): boolean {
  if (row.id >= 0 || ctx.state.watchers?.some((w) => w.id === row.id)) return false;
  (ctx.state.watchers ??= []).push({ id: row.id, name: row.name, team: isTeam(ctx.state, row.team) ? row.team : NO_TEAM });
  return true;
}

/** A watcher goes (the `unwatch` action). False for one that was not there. */
export function unwatch(ctx: SimContext, id: number): boolean {
  const list = ctx.state.watchers;
  const i = list ? list.findIndex((w) => w.id === id) : -1;
  if (!list || i < 0) return false;
  list.splice(i, 1);
  if (list.length === 0) delete ctx.state.watchers;
  return true;
}

/**
 * The player of soldier `id` leaves its side for another (the `leaveSide` action; see the header): its soldier falls
 * where it stands, along its aim — nobody's kill, no assist, nothing scored (sim/death.ts `switched`) —, and what it
 * carried is let go of as a death lets go of it (the bomb on its back falls there). False for nobody, one down already,
 * or something summoned.
 */
export function leaveSide(ctx: SimContext, id: number): boolean {
  const s = ctx.state.soldiers.find((o) => o.id === id);
  if (!s || !s.alive || s.summon) return false;
  killSoldier(ctx, s, { attackerId: -1, source: "world", damage: 0, angle: s.aim, x: s.x, y: s.y, z: 1, type: "crush", penetration: 0, byId: -1, fromAbove: false }, true);
  return true;
}
