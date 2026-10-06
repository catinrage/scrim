/**
 * Becoming Hollow (Nightfall: sim/nightfall/types.ts):
 *
 * - **The wake** (`wake`, once the first minute is over): one survivor in eight — at least one, never the last — turns
 *   where it stands, picked by the gameplay dice among the living survivors in roster order, stirred by where they
 *   stand and look (`stirOf`); the gun in its hands falls.
 * - **A fall** (`fell`, from the mode's `onKill`): a survivor who falls waits `riseAfter` s and rises Hollow where it
 *   fell; a Hollow that falls waits `hollowBack` s and comes back at the dark edge. Who felled it is kept (the result's
 *   "who turned whom").
 * - **The wait run out** (`bringBack`, every tick): the risen stand up where they fell, the Hollow come out of the
 *   dark (sim/nightfall/spawns.ts).
 * - **One who joins a night under way** (`joined`): Hollow at once, at the dark edge.
 *
 * To turn (`turnHollow`) is a change of side and of body — the Hollow's team, actor and look, its claws for its kit,
 * its flashlight out — then a moment's stagger up (`rising`, held as a stun holds) and the news: `rise` where it stands,
 * `nightfall` "turned" to everyone. A new night (`unturn`) gives the turned their side and body back.
 */
import { ITEMS } from "../content";
import { HOLLOW_KIT, HOLLOW_LIGHT } from "../content/nightfall";
import type { SimContext } from "../context";
import { applyStatus } from "../damage/status";
import { dropOnDeath } from "../death";
import { resetLoadout } from "../loadout";
import { nextRandom } from "../random";
import { respawn } from "../respawn";
import { standDown } from "../round-reset";
import { validSkin } from "../skins";
import { createBotBrain, type Soldier } from "../state";
import { actorOf } from "../teams/actors";
import { teamDef } from "../teams/teams";
import { announce, isHollow, isSurvivor } from "./state";
import { NIGHTFALL_SIDE, TURN_HOW, type NightfallState, type Waiting } from "./types";

/** A player of the night (not something summoned). */
const player = (s: Soldier): boolean => s.summon === null;

/** `s` takes side `team` and its body and look: its team's actor, a skin it has (dealt by its id), and no light if it carries none. */
function takeSide(ctx: SimContext, s: Soldier, team: number): void {
  s.team = team;
  const def = teamDef(ctx.state, team);
  s.actor = def.actor;
  s.skin = validSkin(s.id % Math.max(1, def.skins), def.skins);
  if (s.bot) Object.assign(s.bot, createBotBrain());
}

/** Its flashlight goes out (said, as F would say it). */
function lightOut(ctx: SimContext, s: Soldier): void {
  if (!s.flashlight) return;
  s.flashlight = false;
  ctx.emit("flashlight", { soldierId: s.id, on: false });
}

/** The stagger up, and the news of it: `rise` where it stands, "turned" to everyone, the night's record; its shriek dazes the survivors near. */
function stoodUp(ctx: SimContext, st: NightfallState, s: Soldier, how: string, by: number): void {
  applyStatus(ctx, s, HOLLOW_LIGHT.rise.status, 1, { source: "hollow-claws", by: -1, hold: HOLLOW_LIGHT.rise.hold });
  const { status, reach, amount } = HOLLOW_LIGHT.shriek;
  for (const o of ctx.state.soldiers) {
    if (o.alive && isSurvivor(o) && (o.x - s.x) * (o.x - s.x) + (o.y - s.y) * (o.y - s.y) <= reach * reach) applyStatus(ctx, o, status, amount, { source: "hollow-claws", by: s.id, fromX: s.x, fromY: s.y });
  }
  st.turns.push({ id: s.id, by, at: ctx.state.time, how });
  ctx.emit("rise", { soldierId: s.id, x: s.x, y: s.y, angle: s.aim, how });
  announce(ctx, "turned", { soldierId: s.id, by, note: how });
}

/**
 * Living survivor `s` turns where it stands (the wake): it lets go of what it was doing, the gun in its hands falls,
 * and it is Hollow — at the Hollow's full health, clawed, its light out.
 */
export function turnHollow(ctx: SimContext, st: NightfallState, s: Soldier, how: string, by = -1): void {
  standDown(ctx, s);
  // The gun in its hands falls where it stands (anything that lies alone with it): another survivor may take it up.
  dropOnDeath(ctx, s, s.aim + Math.PI);
  lightOut(ctx, s);
  takeSide(ctx, s, NIGHTFALL_SIDE.Hollow);
  resetLoadout(ctx.state, s, HOLLOW_KIT);
  // Its new body whole: the Hollow's health.
  s.hp = actorOf(s).hp;
  stoodUp(ctx, st, s, how, by);
}

/** The survivors who turn as the Hollow wake: `wakeShare` of the living — at least one, never every one. */
export function wakeCount(st: Readonly<NightfallState>, living: number): number {
  if (living <= 1) return 0;
  return Math.min(living - 1, Math.max(1, Math.floor(living * st.wakeShare + 1e-9)));
}

/**
 * What the evening made of the dice (0..1): the living survivors' places and aims at the wake, hashed. A match's seed
 * is the same from one match on a page to the next (sim/sim.ts DEFAULT_SEED) and nothing draws on the gameplay dice
 * before the wake: on the dice alone the same seat — the player's, first in the roster — would turn every night. What
 * the players did in the first minute is the match's own, and a replay does it again.
 */
export function stirOf(living: readonly Readonly<Pick<Soldier, "x" | "y" | "aim">>[]): number {
  let h = 0x811c9dc5;
  for (const s of living) {
    h = Math.imul(h ^ Math.round(s.x * 32), 0x01000193);
    h = Math.imul(h ^ Math.round(s.y * 32), 0x01000193);
    h = Math.imul(h ^ Math.round(s.aim * 1024), 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}

/** The Hollow wake: the dice, stirred by the evening, pick who turns among the living survivors (roster order), each turning where it stands. */
export function wake(ctx: SimContext, st: NightfallState): number {
  const living = ctx.state.soldiers.filter((s) => s.alive && player(s) && isSurvivor(s));
  const n = wakeCount(st, living.length);
  const stir = stirOf(living);
  for (let i = 0; i < n; i++) {
    const r = nextRandom(ctx.state) + stir;
    const k = Math.min(living.length - 1, Math.floor((r - Math.floor(r)) * living.length));
    const [s] = living.splice(k, 1);
    turnHollow(ctx, st, s!, TURN_HOW.Wake);
  }
  return n;
}

/** Soldier `s` fell (the mode's `onKill`): it waits — a survivor to rise where it fell, a Hollow to come back from the dark. */
export function fell(ctx: SimContext, st: NightfallState, s: Soldier, by: number, angle: number): void {
  if (!player(s)) return;
  const rise = isSurvivor(s) ? 1 : 0;
  const killer = ctx.state.soldiers.find((o) => o.id === by);
  const entry: Waiting = {
    id: s.id,
    at: ctx.state.time + (rise ? st.riseAfter : st.hollowBack),
    rise,
    x: s.x,
    y: s.y,
    angle,
    // Whose blow it was, when a Hollow's: who turned whom.
    by: killer && isHollow(killer) ? killer.id : -1,
  };
  const at = st.waiting.findIndex((w) => w.at > entry.at);
  st.waiting.splice(at < 0 ? st.waiting.length : at, 0, entry);
}

/** The waiting entry of soldier `id` (undefined: it waits for nothing). */
export const waitingOf = (st: Readonly<NightfallState>, id: number): Waiting | undefined => st.waiting.find((w) => w.id === id);

/** Whoever's wait has run out comes back: the risen stand up Hollow where they fell, the Hollow come out of the dark. */
export function bringBack(ctx: SimContext, st: NightfallState): void {
  const now = ctx.state.time;
  // (One taken out of the match meanwhile — its player gone, its seat given — waits for nothing.)
  if (st.waiting.some((w) => !ctx.state.soldiers.some((o) => o.id === w.id))) st.waiting = st.waiting.filter((w) => ctx.state.soldiers.some((o) => o.id === w.id));
  while (st.waiting.length > 0 && st.waiting[0]!.at <= now) {
    const w = st.waiting[0]!;
    const s = ctx.state.soldiers.find((o) => o.id === w.id);
    if (!s || s.alive) {
      st.waiting.shift();
      continue;
    }
    if (w.rise) {
      // Hollow first, then up where it fell (the mode's `spawnAt` reads its entry: sim/nightfall/spawns.ts `placeNear`).
      takeSide(ctx, s, NIGHTFALL_SIDE.Hollow);
      lightOut(ctx, s);
      respawn(ctx, s);
      st.waiting.shift();
      if (s.alive) stoodUp(ctx, st, s, TURN_HOW.Risen, w.by);
    } else {
      respawn(ctx, s);
      st.waiting.shift();
    }
  }
}

/** One who joins a night under way (the mode's `onJoin`): Hollow at once, at the dark edge. */
export function joined(ctx: SimContext, st: NightfallState, s: Soldier): void {
  if (!player(s) || isHollow(s)) return;
  takeSide(ctx, s, NIGHTFALL_SIDE.Hollow);
  lightOut(ctx, s);
  respawn(ctx, s);
  st.turns.push({ id: s.id, by: -1, at: ctx.state.time, how: TURN_HOW.Joined });
  announce(ctx, "turned", { soldierId: s.id, note: TURN_HOW.Joined });
}

/** A survivor's guns carry the night's share of a full reserve (`ammo`): what it has must last. */
export function ration(st: Readonly<NightfallState>, s: Soldier): void {
  if (!isSurvivor(s)) return;
  for (const it of s.items) if (ITEMS.get(it.def).ammo) it.reserve = Math.round(it.reserve * st.ammo);
}

/** A new night: soldier `s`, if it turned in the last, is a survivor again (its body, its look, its light at rest). */
export function unturn(ctx: SimContext, st: Readonly<NightfallState>, s: Soldier): void {
  if (!st.turns.some((t) => t.id === s.id)) return;
  lightOut(ctx, s);
  takeSide(ctx, s, NIGHTFALL_SIDE.Survivors);
}
