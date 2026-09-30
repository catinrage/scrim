/**
 * Team sight (the radar's spotting, as in CS: an enemy shows while your team
 * sees it). Once a tick, after the world's phases — everyone has moved, every
 * cloud has aged — each team learns which enemies (sim/teams/teams.ts
 * `hostile`) it sees now; a team hostile to itself (a free-for-all) shares
 * nothing, its members see for themselves (the radar's local eye):
 *
 * - **by eye**: any living member who has the enemy on its screen (the
 *   rules' view round it, leaned along its aim: `inBotView`, what a player
 *   standing there has in view; a whiteout shrinks it, to nothing at the
 *   bots' blind limit: `sightScale`), within the weather's visibility
 *   (`withinVisibility`) and eye to eye (`soldiersSee`, each at its stance's
 *   eye height: walls, tall blocks and dense smoke hide it; low cover does
 *   not; smoke hides nothing from a member whose eyes see heat — thermal
 *   goggles on, sim/thermal-sight.ts);
 * - **by a device**: an enemy wearing a `spotted` status that a member dosed
 *   (a drone, a flare: later), for as long as it lasts.
 *
 * On a dark night (the sandbox's moonlight: `rules.gloom`) an enemy past the
 * dark-sight range is seen by eye only while it is lit (sim/dark-sight.ts
 * `seenInDark`; `stepLight` judges who is lit first, once a tick).
 *
 * The team remembers where and when it last saw each enemy it has seen in
 * that enemy's present life (`state.sightings`, sorted by team, then id); a
 * respawn is a new body nobody has seen. Each change is announced
 * (`sighting`). The radar shows an enemy while its team sees it, then a mark
 * where it was last seen; bots and a server (what to send whom) can read the
 * same records.
 *
 * Nothing else changes: no randomness is drawn, no other state is written.
 * Cost: at most one line of sight per pair of enemies a tick, and only when
 * one of them has the other on screen and its team does not see it already.
 */
import { sightScale } from "./bot-blind";
import { botView, inBotView, type BotView } from "./bot-senses";
import { bodyThrough, spotX, spotY } from "./portals/sight";
import { links } from "./portals/transit";
import type { SimContext } from "./context";
import { seenInDark, stepLight } from "./dark-sight";
import { blindness } from "./damage/status";
import { clearLine, smokeClear, soldiersSee } from "./los";
import { eyeHeight } from "./stance";
import { seesHeat, smokeFor } from "./thermal-sight";
import type { Sighting, SimState, Soldier } from "./state";
import { hostile, REL, sharesSight, teamRelation } from "./teams/teams";
import { withinVisibility } from "./weather";

/** The status a drone or a flare doses on what it spots (content/statuses.ts): its dosing member's team sees the bearer. */
export const SPOTTED = "spotted";

/** Index of the record of (team, id) in the sorted list, or −(insertion point) − 1 when there is none. */
function find(list: readonly Sighting[], team: number, id: number): number {
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = list[mid]!;
    const c = r.team !== team ? r.team - team : r.id - id;
    if (c === 0) return mid;
    if (c < 0) lo = mid + 1;
    else hi = mid - 1;
  }
  return -lo - 1;
}

/** What `team` knows of soldier `id`: undefined when it has not seen it in its present life. */
export function sightingOf(state: Readonly<SimState>, team: number, id: number): Readonly<Sighting> | undefined {
  const i = find(state.sightings, team, id);
  return i >= 0 ? state.sightings[i] : undefined;
}

/** `team` sees soldier `id` this tick. */
export const teamSees = (state: Readonly<SimState>, team: number, id: number): boolean => sightingOf(state, team, id)?.seen ?? false;

/**
 * Soldier `a` has `b` in view: on its screen (shrunk by a whiteout), within
 * the weather's visibility, made out in the dark (sim/dark-sight.ts). The
 * line of sight is the caller's (one per pair).
 */
export function inView(state: Readonly<SimState>, a: Readonly<Soldier>, b: Readonly<Soldier>): boolean {
  const scale = sightScale(blindness(a));
  if (scale <= 0) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return inBotView(a, state.rules, b.x, b.y, scale) && withinVisibility(state.rules, dx, dy) && seenInDark(state.rules, a, b, dx, dy);
}

/** The tick's team sight: who sees whom, the `spotted` statuses, then the records' changes announced. */
export function stepTeamSight(ctx: SimContext): void {
  const st = ctx.state;
  const now = st.time;
  // Who shows in the dark this tick (nothing to judge unless the night is dark): sim/dark-sight.ts.
  stepLight(ctx);
  forgetStale(st);
  const list = st.soldiers;
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    if (!a.alive) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      if (!b.alive) continue;
      // Each side looks for its enemies, if its team shares what it sees (a free-for-all's members see for themselves).
      const aLooks = hostile(st, a, b) && sharesSight(st, a.team) && !markedNow(st, a.team, b.id, now) && inView(st, a, b);
      const bLooks = hostile(st, b, a) && sharesSight(st, b.team) && !markedNow(st, b.team, a.id, now) && inView(st, b, a);
      if (!aLooks && !bLooks) continue;
      const smokes = ctx.world.sightBlockers();
      // Eyes that see heat (thermal goggles: sim/thermal-sight.ts) look through the smoke, walls still stop them.
      const aHeat = aLooks && smokes.length > 0 && seesHeat(a);
      const bHeat = bLooks && smokes.length > 0 && seesHeat(b);
      if (aHeat || bHeat) {
        if (!clearLine(ctx.map, a.x, a.y, eyeHeight(a), b.x, b.y, eyeHeight(b))) continue;
        const clear = smokeClear(smokes, a.x, a.y, b.x, b.y);
        if (aLooks && (aHeat || clear)) mark(st, a.team, b, a.id, now);
        if (bLooks && (bHeat || clear)) mark(st, b.team, a, b.id, now);
        continue;
      }
      // Eye to eye is mutual: one line serves both ways.
      if (!soldiersSee(ctx.map, smokes, a.x, a.y, b.x, b.y, eyeHeight(a), eyeHeight(b))) continue;
      if (aLooks) mark(st, a.team, b, a.id, now);
      if (bLooks) mark(st, b.team, a, b.id, now);
    }
  }
  seenThroughPortals(ctx, now);
  spottedByDevices(st, now);
  announce(ctx, now);
}

const screen: BotView = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 };

/**
 * Through a linked pair of portals (the portal gun, sim/portals/sight.ts): a living member with the entry's window
 * on its screen, within the weather's visibility, sees an enemy inside the exit's window eye to eye through it.
 * Nothing to do without a linked pair.
 */
function seenThroughPortals(ctx: SimContext, now: number): void {
  const pairs = links(ctx.world);
  if (pairs.length === 0) return;
  const st = ctx.state;
  for (const a of st.soldiers) {
    if (!a.alive || !sharesSight(st, a.team)) continue;
    const scale = sightScale(blindness(a));
    if (scale <= 0) continue;
    botView(a, st.rules, screen);
    for (const b of st.soldiers) {
      if (!b.alive || !hostile(st, a, b) || markedNow(st, a.team, b.id, now)) continue;
      const l = bodyThrough(ctx.map, smokeFor(ctx, a), pairs, a.x, a.y, eyeHeight(a), b.x, b.y, eyeHeight(b), screen, scale);
      if (!l) continue;
      const dx = spotX(l.from) - a.x;
      const dy = spotY(l.from) - a.y;
      if (withinVisibility(st.rules, dx, dy) && seenInDark(st.rules, a, b, dx, dy)) mark(st, a.team, b, a.id, now);
    }
  }
}

/** The record of (team, id) was written this tick. */
function markedNow(st: SimState, team: number, id: number, now: number): boolean {
  const i = find(st.sightings, team, id);
  return i >= 0 && st.sightings[i]!.at === now;
}

/** `team` sees `enemy` now, `by` that member (the first to this tick keeps the credit). */
function mark(st: SimState, team: number, enemy: Readonly<Soldier>, by: number, now: number): void {
  const list = st.sightings;
  const i = find(list, team, enemy.id);
  if (i < 0) {
    list.splice(-i - 1, 0, { team, id: enemy.id, seen: false, x: enemy.x, y: enemy.y, at: now, by, life: enemy.deaths });
    return;
  }
  const r = list[i]!;
  if (r.at === now) return;
  r.x = enemy.x;
  r.y = enemy.y;
  r.at = now;
  r.by = by;
  r.life = enemy.deaths;
}

/** A living soldier wearing `spotted` from an enemy is seen by the enemy's team (its dose's `by`), if that team shares its sight. */
function spottedByDevices(st: SimState, now: number): void {
  for (const s of st.soldiers) {
    if (!s.alive || s.status.length === 0) continue;
    for (const inst of s.status) {
      if (inst.id !== SPOTTED || !(inst.amount > 0)) continue;
      const spotter = soldierById(st, inst.by);
      if (spotter && hostile(st, spotter, s) && sharesSight(st, spotter.team)) mark(st, spotter.team, s, spotter.id, now);
    }
  }
}

/**
 * Records no longer worth keeping, dropped silently: the enemy left the game,
 * is no longer the team's enemy (or the team no longer shares its sight), or
 * came back from the dead (a new life: `life` differs).
 * An enemy lying dead keeps its record (unseen) until it respawns.
 */
function forgetStale(st: SimState): void {
  const list = st.sightings;
  let k = 0;
  for (let i = 0; i < list.length; i++) {
    const r = list[i]!;
    const s = soldierById(st, r.id);
    if (!s || !sharesSight(st, r.team) || teamRelation(st, r.team, s.team) !== REL.Enemy || (s.alive && s.deaths !== r.life)) continue;
    list[k++] = r;
  }
  list.length = k;
}

/** Each record's `seen` becomes whether it was marked this tick; a change is announced (records in order). */
function announce(ctx: SimContext, now: number): void {
  for (const r of ctx.state.sightings) {
    const seen = r.at === now;
    if (seen === r.seen) continue;
    r.seen = seen;
    ctx.emit("sighting", { team: r.team, soldierId: r.id, seen, by: r.by, x: r.x, y: r.y });
  }
}

/** The soldier with this id (the roster is short; no allocation). */
function soldierById(st: SimState, id: number): Soldier | undefined {
  for (const s of st.soldiers) if (s.id === id) return s;
  return undefined;
}
