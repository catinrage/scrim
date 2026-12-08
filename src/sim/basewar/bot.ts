/**
 * The level 1 bot commander (base war; the design's "builds slowly, rarely counters, and leaves its lanes on
 * Attack"): every `botEvery` s, each bot player of a side spends what it has, through the same orders a player gives
 * (orders.ts) — so it plays by the same rules and the same money:
 *
 * - toward its HQ's next age, once its side has four buildings standing a age (half its turns: it saves up for it
 *   bit by bit, as an age takes what is given);
 * - else a tier up for one of its side's spawners, now and then, when it has the money;
 * - else a tier 1 spawner it can pay for, on a spot of its side's build ground, its squads down a lane at random.
 *
 * Its dice are the bots' stream (sim/random.ts): one more draw never moves an outcome of the game's.
 */
import { BUILDINGS } from "../content";
import type { SimContext } from "../context";
import { BUILDING } from "../build/building";
import { inRegion, regionsOf, type Region } from "../map-regions";
import { botRandom } from "../random";
import type { Soldier } from "../state";
import { modeOf } from "../teams/mode-registry";
import { spawnGroupOf } from "../teams/teams";
import { gone } from "../world/entity";
import { lanePaths } from "./map";
import { ageFor, giveOrder, spawnerOf } from "./orders";
import { playersOf } from "./economy";
import type { BaseWarState } from "./types";

/** How many spots of its ground a bot tries for a building before it gives up this time. */
const TRIES = 12;
/** A side with this many buildings standing buys its HQ's next age. */
const AGE_AT = 4;
/** The chance a bot that can pay for a tier up takes one rather than a new building. */
const UPGRADE_ODDS = 0.35;
/** Of its turns once it has buildings enough, how many go toward the next age. */
const SAVE_ODDS = 0.5;

/** Each bot commander's thought, every `botEvery` s. */
export function stepBots(ctx: SimContext, st: BaseWarState): void {
  if (ctx.state.time + 1e-9 < st.nextBot) return;
  st.nextBot += st.botEvery;
  st.sides.forEach((_, team) => {
    for (const s of playersOf(ctx, team)) if (s.isBot) think(ctx, st, s);
  });
}

function think(ctx: SimContext, st: BaseWarState, s: Soldier): void {
  const side = st.sides[s.team]!;
  if (side.ageCost > 0 && side.standing.length >= AGE_AT * side.age && botRandom(ctx.state) < SAVE_ODDS) {
    giveOrder(ctx, st, s, "age", []);
    return;
  }
  if (botRandom(ctx.state) < UPGRADE_ODDS && upgradeOne(ctx, st, s)) return;
  buildOne(ctx, st, s);
}

/** A tier up for a spawner of its side it can pay for, if there is one: whether it took it. */
function upgradeOne(ctx: SimContext, st: BaseWarState, s: Soldier): boolean {
  const team = s.team;
  for (const e of ctx.world.all(BUILDING)) {
    if (gone(e) || e.team !== team || e.progress < 1) continue;
    const branches = spawnerOf(BUILDINGS.get(e.def))?.branches;
    if (!branches) continue;
    const branch = botRandom(ctx.state) < 0.5 ? 0 : 1;
    const to = BUILDINGS.get(branches[branch]);
    if (ageFor(to) > st.sides[s.team]!.age || s.money < to.price) continue;
    return giveOrder(ctx, st, s, "upgrade", [e.id, branch]) === "";
  }
  return false;
}

/** A tier 1 spawner it can pay for, on its side's ground. */
function buildOne(ctx: SimContext, st: BaseWarState, s: Soldier): void {
  const palette = modeOf(ctx).buildings ?? [];
  const side = st.sides[s.team]!;
  const can = palette.map((id) => BUILDINGS.get(id)).filter((d) => spawnerOf(d)?.tier === 1 && ageFor(d) <= side.age && d.price <= s.money);
  if (can.length === 0) return;
  const def = can[Math.floor(botRandom(ctx.state) * can.length)]!;
  const ground = regionsOf(ctx.map.data, "base").filter((r) => r.group === spawnGroupOf(ctx.state, s.team));
  if (ground.length === 0) return;
  const hq = ctx.world.get(side.hq);
  const lanes = lanePaths(ctx.map.data).length;
  for (let i = 0; i < TRIES; i++) {
    const at = pointIn(ground[Math.floor(botRandom(ctx.state) * ground.length)]!, botRandom(ctx.state), botRandom(ctx.state));
    // Facing the enemy: its front (where squads come out) away from its own HQ.
    const angle = hq ? (hq.x < ctx.map.data.w / 2 ? 0 : Math.PI) : 0;
    const lane = lanes > 0 ? Math.floor(botRandom(ctx.state) * lanes) : -1;
    if (giveOrder(ctx, st, s, "build", [def.id, at.x, at.y, angle, lane]) === "") return;
  }
}

/** A point of region `r` by two draws in [0, 1). */
function pointIn(r: Region, u: number, v: number): { x: number; y: number } {
  if (r.radius > 0) {
    const x = r.x + (u * 2 - 1) * r.radius;
    const y = r.y + (v * 2 - 1) * r.radius;
    return inRegion(r, x, y) ? { x, y } : { x: r.x, y: r.y };
  }
  const a = (u * 2 - 1) * r.halfLength;
  const b = (v * 2 - 1) * r.halfWidth;
  return { x: r.x + a * r.ux - b * r.uy, y: r.y + a * r.uy + b * r.ux };
}
