/**
 * Base war's commanders have no body (the design: "you are the commander"): a player of base war is on the bench —
 * down, never back on its own (the mode's `respawnDelay` is null), off the field (`Soldier.offField`: drawn nowhere)
 * — from the moment it joins, and again each new match. Its body is in the world only while it possesses a unit
 * (possess.ts): it stands up in the unit's place, and goes back to the bench when it lets go or dies.
 *
 * A side with no player is never left without a commander: a bot one takes it (`fillSides`), so a match against the
 * bot commander needs no bots set.
 */
import type { SimContext } from "../context";
import { joinSoldier } from "../join";
import { placeAtSpawn } from "../soldiers";
import type { Soldier } from "../state";
import { teamDef } from "../teams/teams";
import { unseat } from "../warp";
import { playersOf } from "./economy";

/** Soldier `s` goes to the bench: down where it is, out of any seat, never back on its own, drawn nowhere. */
export function bench(ctx: SimContext, s: Soldier): void {
  if (s.alive) unseat(ctx, s);
  s.alive = false;
  s.hp = 0;
  s.respawnTimer = -1;
  s.spawnGuard = 0;
  s.vx = 0;
  s.vy = 0;
  s.offField = true;
}

/** Soldier `s` comes off the bench, alive and whole at (x, y) facing `angle` (what it carries is the caller's). */
export function unbench(ctx: SimContext, s: Soldier, x: number, y: number, angle: number): void {
  placeAtSpawn(s, { x, y, angle, team: s.team }, ctx.state.rules.armour);
}

/**
 * Each side with no player gets a bot commander (the roster's first name for its team). The context a mode is handed
 * is the sim itself, which knows its seed — what a bot's skin is dealt by (sim/join.ts) —; one that does not adds none.
 */
export function fillSides(ctx: SimContext, sides: number): void {
  const seeded = ctx as SimContext & { readonly seed?: number };
  if (seeded.seed === undefined) return;
  for (let team = 0; team < sides; team++) {
    if (playersOf(ctx, team).length > 0) continue;
    const name = teamDef(ctx.state, team).roster.names[0] ?? "Commander";
    joinSoldier(seeded as SimContext & { readonly seed: number }, { name, team, isBot: true });
  }
}
