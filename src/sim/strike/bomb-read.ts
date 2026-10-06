/**
 * What may be asked of the bomb by a server and a client alike (docs/plan M6.4; the bomb is bomb.ts): whose it is to
 * plant and to defuse, how long a defuse takes this soldier, how fast it beeps — questions of the state as a client
 * may know it (sim/context.ts `SimRead`), so the HUD's hint says what the server would do.
 */
import { BOMBS } from "../content";
import type { SimRead } from "../context";
import { carried } from "../doors/door";
import type { Known, OwnSoldier } from "../known";
import { statusAmount } from "../damage/status";
import { STANDBY } from "./reset";
import { siteAt, STRIKE_SIDE } from "./map";
import { roundLive, sideOf, strikeOf } from "./state";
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
  return st !== null && roundLive(st);
}

/** Could attacker `s`, carrying bomb `e`, plant it where it stands: a live round, a site under it? */
export function plantable(ctx: SimRead, s: Readonly<OwnSoldier>, e: Readonly<Known<BombEntity>>): boolean {
  return e.state === BOMB_STATE.Carried && e.carrier === s.id && s.alive && attacks(ctx, s) && roundOn(ctx) && siteAt(ctx.map.data, s.x, s.y) !== null;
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
