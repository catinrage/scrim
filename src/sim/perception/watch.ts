/**
 * How the dead watch (the match rules `spectate` — CS2's `mp_forcecamera`, its numbers — and `freeCamera`:
 * sim/match-rules/defs.ts): whom a player who is down may follow, whether it may leave the players for a free camera,
 * and, from what its client asks (`WatchAsk`, never trusted), how it watches now (`Watching`). One rule for both ends:
 * a server's interest filter asks it with the seat's last word (sim/interest/filter.ts), the client's fog and camera
 * with its own (client/systems/spectate.ts), over the same rows — the roster as the player may know it — so what is
 * sent and what is drawn agree.
 *
 * - **Everyone** (0): any living player, either side, in roster order. **Team only** (1): its living team mates (in a
 *   free-for-all nobody: a DM's dead have only their own fallen view, and their free camera — if the match gives one —
 *   sees what they knew). **None** (2): nobody and no free camera: it sees from where it fell.
 * - **Following** soldier F, it looks through F's eyes alone (sim/perception/player.ts): F's fog, F's screen, F's
 *   whiteout and F's ear, and no more.
 * - **A free camera** (`freeCamera`, never under None): under Team only, its side's eyes and ears — its own fallen
 *   body's and every living friend's; under Everyone, nothing hidden (the fog lifted), the owners' secrets still their
 *   own (sim/interest/state-for.ts).
 * - Asked for nobody, or for one who is down or gone: the next after it in roster order, else the first.
 * - **A competitive game** fixes both (`GameModeDef.fixedWatch`: Strike's dead watch their side, with no free camera):
 *   its own rules count, whatever a match's were changed to — and the registry offers neither rule there (D22).
 * - **A spectator** — no soldier and no side: CS's spectator team, where the match allows them (`allowSpectators`) —
 *   is nobody's rival, and this does not judge it: Everyone with a free camera, in every mode — everything sent.
 *   Where a mode's watchers know a side's alone (`watchers` "side": Strike, Heist) one who watches with a side and has
 *   no soldier (a late joiner, a server's watcher) watches as that side's dead do — but never its rivals: under
 *   Everyone it is held to Team only (`sideRule`).
 *
 * Pure questions: nothing written but the answer handed in.
 */
import { DEFAULT_RULES, type SimRules } from "../state";
import { modes } from "../teams/mode-registry";
import { friendly, type TeamsView } from "../teams/teams";
import { SPECTATE, type SpectateRule } from "./spectate-values";

export { SPECTATE, type SpectateRule } from "./spectate-values";

/** What a client asks of its player's view while it is down: whom to follow (-1: nobody named), or the free camera. */
export interface WatchAsk {
  readonly follow: number;
  readonly free: boolean;
}

/** Nothing asked: the first it may follow. */
export const NO_ASK: WatchAsk = Object.freeze({ follow: -1, free: false });

/** How a player watches now: soldier `follow` (-1: nobody), or a free camera (`free`); neither: from where it fell. */
export interface Watching {
  follow: number;
  free: boolean;
}

export const newWatching = (): Watching => ({ follow: -1, free: false });

/** A row of the roster as the rule reads it (a soldier, or a roster's row). */
interface Row {
  readonly id: number;
  readonly team: number;
  readonly alive: boolean;
  readonly summon?: unknown;
}

/** What the rule reads of a state: its rules and mode, the sides, and the players (the roster sent with it, else its soldiers). */
export interface WatchState extends TeamsView {
  readonly rules: Readonly<Pick<SimRules, "spectate" | "freeCamera">>;
  readonly mode: { readonly id: string };
  readonly soldiers: readonly Row[];
  readonly roster?: readonly Row[];
}

/** Who watches: a soldier and its side. */
type Me = Readonly<{ id: number; team: number }>;

/** The rules the dead of `st`'s match watch by: its own where its mode fixes them, else the match's. */
function watchRules(st: Pick<WatchState, "rules" | "mode">): Readonly<Pick<SimRules, "spectate" | "freeCamera">> {
  const mode = modes()[st.mode.id];
  return mode?.fixedWatch ? { ...DEFAULT_RULES, ...mode.rules } : st.rules;
}

/** Whom the dead of `st`'s match may watch (SPECTATE): a value out of range is None (fail closed). */
export function spectateOf(st: Pick<WatchState, "rules" | "mode">): SpectateRule {
  const v = watchRules(st).spectate;
  return v === SPECTATE.Everyone || v === SPECTATE.Team ? v : SPECTATE.None;
}

/** May the dead of `st`'s match take a free camera: the rule says so, and they may watch anyone at all? */
export const freeCameraOf = (st: Pick<WatchState, "rules" | "mode">): boolean => spectateOf(st) !== SPECTATE.None && watchRules(st).freeCamera === true;

/**
 * Is `row` alive, as `me` may know it: where the mode hides who is dead (`hidesDead`), a soldier that is no friend of
 * its shows alive (sim/interest/roster.ts) — on a server as in the roster it sends, so both ends follow the same.
 */
function aliveTo(st: WatchState, me: Me, row: Row, hides: boolean): boolean {
  return row.alive || (hides && !friendly(st, me, row));
}

/** Whom one who watches with a side and has no soldier may follow (see the header): the side's dead's rule, Everyone held to Team. */
export function sideRule(st: Pick<WatchState, "rules" | "mode">): SpectateRule {
  const rule = spectateOf(st);
  return rule === SPECTATE.Everyone ? SPECTATE.Team : rule;
}

/**
 * The players `me`, down, may follow under the match's rule (`rule`: another — one who watches with a side), in roster
 * order (none while the rule is None), into `out`.
 */
export function watchable(st: WatchState, me: Me, out: number[] = [], rule: SpectateRule = spectateOf(st)): number[] {
  out.length = 0;
  if (rule === SPECTATE.None) return out;
  const hides = modes()[st.mode.id]?.hidesDead === true;
  for (const row of st.roster ?? st.soldiers) {
    if (row.id === me.id || row.summon || !aliveTo(st, me, row, hides)) continue;
    if (rule === SPECTATE.Team && !friendly(st, me, row)) continue;
    out.push(row.id);
  }
  return out;
}

/** Whom to watch: `watched` while it is among `ids`; a step on (`step` 1) or back (-1) from it; where it is not, the next after it in roster order, else the first. -1: nobody. */
export function nextWatched(ids: readonly number[], watched: number, step: number): number {
  const n = ids.length;
  if (n === 0) return -1;
  const at = ids.indexOf(watched);
  if (at < 0) {
    // (Ids ascend with the roster: the one after it is the first with a larger id.)
    const after = watched < 0 ? -1 : ids.findIndex((id) => id > watched);
    return ids[after < 0 ? 0 : after]!;
  }
  return ids[(((at + step) % n) + n) % n]!;
}

const scratch: number[] = [];

/**
 * How `me`, down, watches under the match's rule when its client asks `ask` (see the header), into `out`: the free
 * camera where it is asked for and allowed; else the one asked for, the next after it, or the first it may follow;
 * else nobody (from where it fell).
 */
export function resolveWatch(st: WatchState, me: Me, ask: Readonly<WatchAsk>, out: Watching = newWatching(), rule: SpectateRule = spectateOf(st)): Watching {
  out.free = ask.free === true && freeCameraOf(st);
  out.follow = out.free ? -1 : nextWatched(watchable(st, me, scratch, rule), Number.isInteger(ask.follow) ? ask.follow : -1, 0);
  return out;
}

/** `raw` as a `WatchAsk`, or null: not one (a message off the wire). */
export function cleanAsk(raw: unknown): WatchAsk | null {
  if (raw === null || typeof raw !== "object") return null;
  const { follow, free } = raw as { follow?: unknown; free?: unknown };
  if (typeof follow !== "number" || !Number.isSafeInteger(follow) || follow < -1 || typeof free !== "boolean") return null;
  return { follow, free };
}
