import type { SimContext } from "../context";
import { scoreValue } from "../hooks/control-values";
/**
 * Teams (foundation F6, P6a; docs/design/foundation.md §3.9). A soldier's
 * `team` is an index into `state.teams`, the teams in play: each names its
 * definition (TEAMS, content/teams.ts), the map's spawn group it uses (the
 * number its spawn markers carry, and a placement's `params.team`) and its
 * score. How any two sides stand toward each other is the relation matrix
 * `state.relations` (n × n, row a, column b): allied, hostile or neutral. A
 * team allied with itself is a team; a team hostile to itself is a
 * free-for-all — every member for itself.
 *
 * Every rule that asks "friend or foe?" asks here, never `a.team === b.team`
 * (tests/teams-lint.test.ts): rounds and blades pass friends unless friendly
 * fire is on (sim/items/targets.ts), so do blasts, the thrower aside
 * (sim/projectiles/blast.ts); bots fight, hear and look back at enemies only
 * (sim/bot-senses.ts); a kill scores against an enemy only (sim/death.ts); a
 * team allied with itself shares what its members see (sim/team-sight.ts).
 *
 * A sim is made with its teams (`SimOptions.teams`, `relations`: by default
 * the sandbox's raiders and task force, each allied with itself and hostile
 * to the other, as before teams were data) and a reset keeps them. The game
 * modes (P6b) will set them up.
 */
import { TEAMS } from "../content";
import type { SimState, TeamState } from "../state";
import { NO_TEAM, type TeamId } from "../types";
import { REL, type Relation, type Side, type TeamDef } from "./types";

export { REL, type Relation, type Side, type TeamDef } from "./types";

/** What teams and relations are read from: a sim's state (the sim's rules and the client's views alike). */
export type TeamsView = Readonly<Pick<SimState, "teams" | "relations">>;

/** How team `a` stands toward team `b` (no team, or one not in play: neutral). */
export function teamRelation(t: TeamsView, a: TeamId, b: TeamId): Relation {
  const n = t.teams.length;
  if (a < 0 || b < 0 || a >= n || b >= n) return REL.Neutral;
  return (t.relations[a * n + b] ?? REL.Neutral) as Relation;
}

/** How side `a` stands toward side `b`: itself (the same soldier), else its team's relation to the other's. */
export function relation(t: TeamsView, a: Readonly<Side>, b: Readonly<Side>): Relation {
  return a.id === b.id && a.id >= 0 ? REL.Self : teamRelation(t, a.team, b.team);
}

/** `b` is `a` itself or an ally: what friendly fire spares, what the fog of war always shows. */
export const friendly = (t: TeamsView, a: Readonly<Side>, b: Readonly<Side>): boolean => relation(t, a, b) <= REL.Ally;

/** `b` is `a`'s enemy: whom bots fight and hear, whose death scores. */
export const hostile = (t: TeamsView, a: Readonly<Side>, b: Readonly<Side>): boolean => relation(t, a, b) === REL.Enemy;

/** Team `team` shares what its members see (allied with itself); a free-for-all's members see for themselves. */
export const sharesSight = (t: TeamsView, team: TeamId): boolean => teamRelation(t, team, team) === REL.Ally;

// ------------------------------------------------------------------ setup

/** The relations of `n` teams each allied with itself and hostile to the rest: the sandbox's, a team deathmatch's. */
export function versus(n: number): Relation[] {
  const out: Relation[] = [];
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) out.push(a === b ? REL.Ally : REL.Enemy);
  return out;
}

/** The relations of `n` teams with everyone hostile, each team to itself too: a free-for-all. */
export function freeForAll(n: number): Relation[] {
  return new Array<Relation>(n * n).fill(REL.Enemy);
}

/** The teams in play for definitions `defs` (TEAMS ids, in index order): each on its definition's spawn group, no score yet. */
export function teamStates(defs: readonly string[]): TeamState[] {
  if (defs.length === 0) throw new Error("A sim needs at least one team");
  return defs.map((id) => ({ def: TEAMS.get(id).id, spawns: TEAMS.get(id).spawns, score: 0 }));
}

/** `rel` as the relations of `n` teams: n × n of Ally, Enemy or Neutral (Self is never stored). Throws a clear error. */
export function checkRelations(n: number, rel: readonly number[]): Relation[] {
  if (rel.length !== n * n) throw new Error(`The relations of ${n} teams are ${n * n} numbers (row by row), not ${rel.length}`);
  const known: readonly number[] = [REL.Ally, REL.Enemy, REL.Neutral];
  rel.forEach((r, i) => {
    if (!known.includes(r)) throw new Error(`Relation ${r} (team ${Math.floor(i / n)} toward team ${i % n}) is not Ally (0), Enemy (1) or Neutral (2)`);
  });
  return [...rel] as Relation[];
}

// ---------------------------------------------------------------- queries

/** `team` is a team in play (an integer index into `state.teams`). */
export const isTeam = (t: TeamsView, team: number): boolean => Number.isInteger(team) && team >= 0 && team < t.teams.length;

/** The definition of team `team` in play (throws for a team not in play). */
export function teamDef(t: TeamsView, team: TeamId): TeamDef {
  const s = t.teams[team];
  if (!s) throw new Error(`No team ${team} in play (${t.teams.map((x, i) => `${i} ${x.def}`).join(", ")})`);
  return TEAMS.get(s.def);
}

/** How many looks team `team`'s soldiers wear (`Soldier.skin`: 0 .. skins − 1). */
export const skinsOf = (t: TeamsView, team: TeamId): number => teamDef(t, team).skins;

/** The map's spawn group team `team` spawns at (its spawn markers' number; NO_TEAM when it is not in play). */
export const spawnGroupOf = (t: TeamsView, team: TeamId): number => t.teams[team]?.spawns ?? NO_TEAM;

/** The team in play whose spawn group is `group` (the first, if several share it), or NO_TEAM. */
export function teamOfGroup(t: TeamsView, group: number): TeamId {
  return group < 0 ? NO_TEAM : t.teams.findIndex((s) => s.spawns === group);
}

/** Team `team` scores `points` (a team not in play scores nothing). */
export function score(t: { readonly teams: TeamState[] }, team: TeamId, points = 1, ctx?: SimContext): void {
  const s = t.teams[team];
  if (s) s.score = ctx ? scoreValue(ctx, team, -1, "score", s.score, s.score + points) : s.score + points;
}
