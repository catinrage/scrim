/**
 * Bots and launchers (Phase 5: the RPG-7, the M32; `BotHints.minRange` and
 * `splash`): what a bot takes a launcher up for, and when it may fire one.
 *
 * - **For its blast** (`splashChoice`): over its other weapons, when at least
 *   `splash.group` enemies it sees stand within `splash.radius` m of the one
 *   it fights (an enemy it does not see is not counted), or that one hides
 *   behind cover its bullets would only strike (a low wall between their
 *   chests) — within the launcher's fire range, never closer than its
 *   `minRange`.
 * - **Never point-blank**: a launcher is neither chosen (sim/bot-arms.ts
 *   `weaponChoice`) nor fired closer than its `minRange` — its own blast.
 * - **Minding the backblast** (`launchClear`): a tube with a backblast is not
 *   fired with a wall close behind it (the gas would come back at the bot:
 *   sim/items/backblast.ts) nor with a friend in its cone; with a wall behind,
 *   the bot steps forward, off it, first.
 *
 * Deterministic and random-free; nothing here touches today's weapons (no
 * hints of these kinds, no backblast).
 */
import * as smath from "../core/smath";
import type { Armoury } from "./bot-arms";
import { hintsOf } from "./bot-arms";
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import { TILES_ONLY, traceLine } from "./hitscan";
import { coneShare, reflectedShare } from "./items/backblast";
import type { BotHints, ItemDef } from "./items/types";
import { canSee } from "./perception/sight";
import { reaches } from "./shot-line";
import { chestHeight } from "./stance";
import type { Soldier } from "./state";
import { friendly } from "./teams/teams";

/** A wall behind the tube throwing back more than this share of its blast holds a bot's fire. */
const WALL_SHARE = 0.05;

/** Why a bot holds a launcher's fire: nothing ("clear"), a wall close behind the tube, a friend in its backblast. */
export type LaunchBlock = "clear" | "wall" | "friend";

/** May soldier `s` fire `def` now, aiming as it does? Its backblast's wall and friends (anything else: "clear"). */
export function launchClear(ctx: SimContext, s: Soldier, def: ItemDef): LaunchBlock {
  const fire = def.fire;
  if (fire?.kind !== "projectile" || !fire.backblast) return "clear";
  const bb = fire.backblast;
  const blow = s.aim + Math.PI;
  const ux = smath.cos(blow);
  const uy = smath.sin(blow);
  const z = chestHeight(s);
  // The tube's end behind it (short of a wall it would be inside), as the backblast finds it.
  const back = bb.back ?? 0;
  const hit = back > 0 ? traceLine(ctx.map, s.x, s.y, z, ux, uy, 0, back, TILES_ONLY) : null;
  const d = hit ? Math.max(0, hit.t - 0.02) : back;
  const ex = s.x + ux * d;
  const ey = s.y + uy * d;
  if (bb.reflect && reflectedShare(ctx, ex, ey, z, blow, bb.arc, bb.reflect.reach) > WALL_SHARE) return "wall";
  for (const o of ctx.state.soldiers) {
    if (!o.alive || o.id === s.id || !friendly(ctx.state, s, o)) continue;
    if (coneShare(ex, ey, ux, uy, bb.arc, bb.length, o.x, o.y, o.radius) > 0) return "friend";
  }
  return "clear";
}

/**
 * Enemies of `s` it SEES standing within `radius` m of `t`, the one it fights (itself counted: it is in its sight).
 * One it cannot see — behind a wall, in smoke, off its screen — is no part of the group (B3): the perception
 * service's rule (sim/perception/sight.ts), each pair judged once a look.
 */
function groupAround(ctx: SimContext, s: Soldier, t: Soldier, radius: number): number {
  let n = 0;
  for (const o of ctx.state.soldiers) {
    if (!o.alive || friendly(ctx.state, s, o) || smath.hypot(o.x - t.x, o.y - t.y) > radius) continue;
    if (o.id === t.id || canSee(ctx, s, o)) n++;
  }
  return n;
}

/** Its bullets would only strike the low cover between them: `t` is covered from `s`'s chest. */
const covered = (ctx: SimContext, s: Soldier, t: Soldier): boolean => !reaches(ctx.map, s.x, s.y, chestHeight(s), t.x, t.y, t.radius, chestHeight(t));

/** Close enough and not too close for `hints` at `dist` m. */
export const withinReach = (hints: BotHints, dist: number): boolean => dist >= (hints.minRange ?? 0) && dist <= hints.fireRange;

/**
 * The launcher `s` wants in hand against `t` (null: no foe in sight), `dist` m off (its uid; -1: none). One already up
 * stays up while it can be used there — or with no foe in sight, a moment's search — so a bot does not flap between it
 * and its rifle as a group spreads or a foe ducks; else the first of its guns whose hints say what its blast is for
 * (`splash`), within its reach, when `t` stands in a group or behind cover.
 */
export function splashChoice(ctx: SimContext, s: Soldier, arms: Armoury, t: Soldier | null, dist: number): number {
  const up = arms.guns.find((g) => g.uid === s.hand);
  const upHints = up ? hintsOf(ITEMS.get(up.def)) : null;
  if (up && upHints?.splash && (!t || withinReach(upHints, dist))) return up.uid;
  if (!t) return -1;
  for (const it of arms.guns) {
    const hints = hintsOf(ITEMS.get(it.def));
    const splash = hints.splash;
    if (!splash || !withinReach(hints, dist)) continue;
    if (groupAround(ctx, s, t, splash.radius) >= splash.group || covered(ctx, s, t)) return it.uid;
  }
  return -1;
}
