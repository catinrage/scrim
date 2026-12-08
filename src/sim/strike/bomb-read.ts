/**
 * What may be asked of the bomb by a server and a client alike (docs/plan M6.4; the bomb is bomb.ts): who carries it,
 * whose it is to plant — and why not here — and to defuse, how long a defuse takes this soldier, how fast it beeps —
 * questions of the state as a client may know it (sim/context.ts `SimRead`), so the HUD says what the server would do.
 */
import { BOMBS } from "../content";
import type { SimRead } from "../context";
import { carried } from "../doors/door";
import type { Known, OwnSoldier } from "../known";
import { statusAmount } from "../damage/status";
import { STANDBY } from "./reset";
import { siteAt, STRIKE_SIDE } from "./map";
import { roundLive, sideOf, strikeOf } from "./state";
import { TICK_DT } from "../types";
import { modeOf } from "../teams/mode-registry";
import { matchOf, playing } from "../teams/match";
import { roundOn as roundsLive, roundsOf } from "../rounds/state";
import { BOMB_STATE, type BombDef, type BombEntity } from "./bomb-types";

/** A bomb's definition. */
export const bombDef = (e: Readonly<Pick<BombEntity, "def">>): BombDef => BOMBS.get(e.def);

/** The side soldier `s` plays: the attackers carry, plant and take up the bomb. */
export const attacks = (ctx: SimRead, s: Readonly<Pick<OwnSoldier, "team">>): boolean => sideOf(ctx.state, s.team) === STRIKE_SIDE.Attackers;

/** The side soldier `s` plays: the defenders defuse it. */
export const defends = (ctx: SimRead, s: Readonly<Pick<OwnSoldier, "team">>): boolean => sideOf(ctx.state, s.team) === STRIKE_SIDE.Defenders;

/** Is a round live (the bomb is planted, ticks and is defused only then)? */
export function roundOn(ctx: SimRead): boolean {
  const st = strikeOf(ctx.state);
  if (st !== null) return roundLive(st);
  if (modeOf(ctx).bombs !== true || ctx.state.teams.length !== 2) return false;
  // A game of rounds (Elimination: its live round), or a match (Team Deathmatch: while it is played).
  const rounds = roundsOf(ctx.state);
  if (rounds !== null) return roundsLive(rounds);
  const match = matchOf(ctx.state);
  return match !== null && playing(match);
}

/** The bomb an item is carried as (its definition: `BombDef.item`), or undefined: the item is no bomb. */
export const bombOfItem = (item: string): BombDef | undefined => BOMBS.all.find((b) => b.item === item);

/** The bomb soldier `s` carries (its item), if it carries one — what everyone who knows its body sees on its back. */
export function bombCarried<I extends { readonly def: string }>(s: { readonly items: readonly I[] }): I | undefined {
  for (const it of s.items) if (bombOfItem(it.def)) return it;
  return undefined;
}

/** Why the bomb may not be put down: not an attacker, no live round, no site under the planter or the spot. */
export const PLANT_REFUSED = { Side: "not-attacker", Round: "round", Site: "no-site" } as const;

/**
 * Why `s` may not plant the bomb at `at` (the deploy's spot: a step ahead of it): its side, the round, a site under
 * both — or null: it may.
 */
export function plantRefusal(ctx: SimRead, s: Readonly<Pick<OwnSoldier, "team" | "x" | "y">>, at: { readonly x: number; readonly y: number }): string | null {
  if (!attacks(ctx, s)) return PLANT_REFUSED.Side;
  if (!roundOn(ctx)) return PLANT_REFUSED.Round;
  const map = ctx.map.data;
  return siteAt(map, s.x, s.y) && siteAt(map, at.x, at.y) ? null : PLANT_REFUSED.Site;
}

/** Could defender `s` defuse planted bomb `e`: alive, not standing by, a live round? */
export function defusable(ctx: SimRead, s: Readonly<OwnSoldier>, e: Readonly<Known<BombEntity>>): boolean {
  return e.state === BOMB_STATE.Planted && s.alive && defends(ctx, s) && statusAmount(s, STANDBY) <= 0 && roundOn(ctx);
}

/** s defusing `e` takes soldier `s`: the kit's time if it carries one (an item tagged as the definition asks), else bare hands'. */
export function defuseTime(s: Readonly<Pick<OwnSoldier, "items">>, e: Readonly<Pick<BombEntity, "def">>): number {
  const { defuse } = bombDef(e);
  return carried(s, defuse.tool) ? defuse.kit : defuse.time;
}

/**
 * Seconds between two beeps with `left` s of the fuse to run: the definition's table, the gap moving linearly between
 * its rows (the first row's above it, the last's below it).
 */
export function beepGap(def: Pick<BombDef, "beeps">, left: number): number {
  const rows = def.beeps;
  const first = rows[0];
  if (!first) return 0;
  if (left >= first[0]) return first[1];
  for (let i = 1; i < rows.length; i++) {
    const [to, gap] = rows[i]!;
    if (left > to) {
      const [from, before] = rows[i - 1]!;
      return gap + ((before - gap) * (left - to)) / (from - to);
    }
  }
  return rows[rows.length - 1]![1];
}

/**
 * The sim time of the last beep at or before `now` of a bomb planted at `plantedAt` whose fuse runs out at `until` (-1:
 * it has not beeped yet) — the sim's own schedule (bomb-fuse.ts): the first beep as it is planted, each next on the
 * first tick at or after the last one's time and the table's gap. What a client blinks the bomb's light by, and rings
 * the floor with, as the beeps come.
 */
export function lastBeep(def: Pick<BombDef, "beeps">, plantedAt: number, until: number, now: number): number {
  if (now < plantedAt) return -1;
  let t = plantedAt;
  for (let i = 0; i < MOST_BEEPS; i++) {
    const gap = beepGap(def, until - t);
    if (!(gap > 0)) return t;
    const next = Math.ceil((t + gap - 1e-9) / TICK_DT) * TICK_DT;
    if (next > now) return t;
    t = next;
  }
  return t;
}

/** No fuse beeps more often than this over its life: the schedule's walk is bounded by it. */
const MOST_BEEPS = 4096;
