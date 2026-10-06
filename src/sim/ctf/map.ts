/**
 * What Capture the Flag asks of a map (the vocabulary is sim/map-regions.ts): two teams' spawns, and a base for each
 * — a `flag` region whose `params.team` names the spawn group whose flag stands there: the flag's stand is the
 * region's point, its ground the base a carrier brings the enemy's flag to. Which team in play is which group is the
 * state's (`teams[i].spawns`: sim/teams/teams.ts), never the map's.
 *
 * `ctfMapProblems` says what a map lacks to be played on (an empty list: nothing): the test of every map that offers
 * the mode holds it to that.
 */
import * as smath from "../../core/smath";
import { regionProblems, regionsOf, type Region } from "../map-regions";
import { PROP_INFO, SOLID, type MapData } from "../map-types";
import { teamOfGroup, spawnGroupOf, type TeamsView } from "../teams/teams";

/** How many play a side at the most the menu opens with (five against five): what a map has spawns for, at the least. */
export const CTF_SIDE_SIZE = 5;

/** The spawn groups of the two teams (a team plays at its group's spawns and base: the sandbox's raiders 0, task force 1). */
const GROUPS = [0, 1] as const;

/** A flag's stand keeps this clear of a prop's middle (m): the pole stands free. */
const STAND_CLEAR = 0.7;

/** The map's flag bases, in its order. */
export const basesOf = (map: MapData): readonly Region[] => regionsOf(map, "flag");

/** The base of spawn group `group` (null: the map has none for it). */
export const baseOfGroup = (map: MapData, group: number): Region | null => basesOf(map).find((r) => r.group === group) ?? null;

/** The base of team `team` in play (its spawn group's), or null. */
export const baseOfTeam = (map: MapData, teams: TeamsView, team: number): Region | null => baseOfGroup(map, spawnGroupOf(teams, team));

/** The team whose base `r` is (-1: no team in play spawns at its group). */
export const teamOfBase = (teams: TeamsView, r: Readonly<Region>): number => teamOfGroup(teams, r.group);

/** Is the tile under (x, y) open floor? */
const openAt = (map: MapData, x: number, y: number): boolean => {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  return tx >= 0 && ty >= 0 && tx < map.w && ty < map.h && map.solid[ty * map.w + tx] === SOLID.Floor;
};

/** The tiles open floor reaches from (x, y), four ways round (a flood: what a body can walk to, doors aside). */
function floodFrom(map: MapData, x: number, y: number): Uint8Array {
  const seen = new Uint8Array(map.w * map.h);
  if (!openAt(map, x, y)) return seen;
  const start = Math.floor(y) * map.w + Math.floor(x);
  const stack = [start];
  seen[start] = 1;
  while (stack.length > 0) {
    const i = stack.pop()!;
    const tx = i % map.w;
    const ty = (i - tx) / map.w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = tx + dx;
      const ny = ty + dy;
      const j = ny * map.w + nx;
      if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h || seen[j] === 1 || map.solid[j] !== SOLID.Floor) continue;
      seen[j] = 1;
      stack.push(j);
    }
  }
  return seen;
}

/**
 * What the map lacks to be played on, in words (an empty list: nothing): spawns for `perSide` a side, one base for each
 * of the two spawn groups, each stand on open floor clear of the props, the two bases apart and joined by open floor,
 * and regions that are sound (`regionProblems`).
 */
export function ctfMapProblems(map: MapData, perSide: number = CTF_SIDE_SIZE): string[] {
  const out = regionProblems(map);
  const bases = basesOf(map);
  for (const r of bases) if (r.group < 0) out.push(`the flag base at (${r.x}, ${r.y}) names no spawn group (params.team)`);
  for (const group of GROUPS) {
    const spawns = map.spawns.filter((s) => s.team === group);
    if (spawns.length < perSide) out.push(`spawn group ${group} has ${spawns.length} spawns: ${perSide} are needed`);
    const own = bases.filter((r) => r.group === group);
    if (own.length !== 1) out.push(`spawn group ${group} has ${own.length} flag bases: one is needed`);
    const base = own[0];
    if (!base) continue;
    if (!openAt(map, base.x, base.y)) out.push(`group ${group}'s flag stand at (${base.x}, ${base.y}) is not on open floor`);
    for (const p of map.props) {
      const block = PROP_INFO[p.kind].block * p.scale;
      if (block > 0 && smath.hypot(p.x - base.x, p.y - base.y) < block + STAND_CLEAR) out.push(`group ${group}'s flag stand at (${base.x}, ${base.y}) stands in a ${p.kind}`);
    }
  }
  const a = baseOfGroup(map, 0);
  const b = baseOfGroup(map, 1);
  if (a && b) {
    const reach = (r: Region): number => (r.radius > 0 ? r.radius : smath.hypot(r.halfLength, r.halfWidth));
    if (smath.hypot(a.x - b.x, a.y - b.y) <= reach(a) + reach(b)) out.push("the two flag bases overlap");
    const walk = floodFrom(map, a.x, a.y);
    if (openAt(map, b.x, b.y) && walk[Math.floor(b.y) * map.w + Math.floor(b.x)] !== 1) out.push("no open floor joins the two flag stands");
  }
  return out;
}
