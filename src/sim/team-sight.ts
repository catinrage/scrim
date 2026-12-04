/**
 * Team sight (the radar's spotting, as in CS: an enemy shows while your team
 * sees it). Once a tick, after the world's phases — everyone has moved, every
 * cloud has aged — each team learns which enemies (sim/teams/teams.ts
 * `hostile`) it sees now; a team hostile to itself (a free-for-all) shares
 * nothing, its members see for themselves (the radar's local eye):
 *
 * - **by eye**: any living member who SEES the enemy — the perception
 *   service's rule (sim/perception/sight.ts: the enemy on its screen, what a
 *   player standing there has in view, shrunk by a whiteout; within the
 *   weather's visibility; made out in the dark; eye to eye, each at its
 *   stance's eye height: walls, tall blocks and dense smoke hide it, low cover
 *   does not, and smoke hides nothing from eyes that see heat; or through a
 *   linked pair of portals);
 * - **by a device**: an enemy wearing a `spotted` status that a member dosed
 *   (a drone, a flare: later), for as long as it lasts.
 *
 * On a dark night (the sandbox's moonlight: `rules.gloom`) an enemy past the
 * dark-sight range is seen by eye only while it is lit (sim/dark-sight.ts:
 * `stepLight` judges who is lit first, once a tick).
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
 * one of them has the other on screen and its team does not see it already
 * (the whole look is one of the service's: sim/perception/look.ts).
 */
import * as smath from "../core/smath";
import { links } from "./portals/transit";
import type { SimContext } from "./context";
import { DARK_SIGHT, stepLight } from "./dark-sight";
import { stepVeils } from "./veil";
import { offRadar, stepCloaks } from "./armour/conceal";
import { visible } from "./hooks/control-visibility";
import { closeLook, eyeOf, openLook, type Eye } from "./perception/look";
import { makesOut, seesThrough, sightClear } from "./perception/sight";
import type { Sighting, SimState, Soldier } from "./state";
import { hostile, REL, sharesSight, teamRelation } from "./teams/teams";
import type { KnownSoldier } from "./known";
import { LAYER } from "./world/entity";

// `a` has `b` in view (its screen, the weather, the dark; the line is the caller's): the perception service's.
export { inView } from "./perception/sight";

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
export function sightingOf(state: Readonly<Pick<SimState, "sightings">>, team: number, id: number): Readonly<Sighting> | undefined {
  const i = find(state.sightings, team, id);
  return i >= 0 ? state.sightings[i] : undefined;
}

/** `team` sees soldier `id` this tick. */
export const teamSees = (state: Readonly<Pick<SimState, "sightings">>, team: number, id: number): boolean => sightingOf(state, team, id)?.seen ?? false;

/** The tick's team sight: who sees whom, the `spotted` statuses, then the records' changes announced. */
export function stepTeamSight(ctx: SimContext): void {
  // One look (sim/perception/look.ts): nothing moves while the teams look, so each soldier's eyes are made once and
  // each pair's line is traced once (a flashlight's beam traces its own, from its lamp: sim/dark-sight.ts).
  openLook(ctx);
  try {
    look(ctx);
  } finally {
    closeLook(ctx);
  }
}

/** Each living soldier's eyes this look, in roster order (reused; null: not asked yet). */
const eyes: (Eye | null)[] = [];
/** Above this roster size, team sight queries the spatial hash instead of an O(N²) pairwise scan. */
const SPATIAL_MIN = 12;
const sightNear: number[] = [];

function look(ctx: SimContext): void {
  const st = ctx.state;
  const now = st.time;
  const list = st.soldiers;
  const rules = st.rules;
  // Who shows in the dark this tick (nothing to judge unless the night is dark): sim/dark-sight.ts.
  stepLight(ctx);
  // Whose veil gathers or breaks, by the light just judged (sim/veil.ts): the sight below obeys it. And whose body
  // armour hides it now (sim/armour/conceal.ts): its cloak, as a veil's reach.
  stepVeils(ctx);
  stepCloaks(ctx);
  for (let i = 0; i < list.length; i++) ctx.world.touch(list[i]!);
  forgetStale(ctx);
  const hookOn = ctx.hooks.visibilityCheck.size > 0;
  if (list.length <= SPATIAL_MIN) {
    eyes.length = 0;
    for (let i = 0; i < list.length; i++) eyes.push(null);
    for (let i = 0; i < list.length; i++) {
      const a = list[i]!;
      if (!a.alive) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]!;
        if (!b.alive) continue;
        // Each side looks for its enemies, if its team shares what it sees (a free-for-all's members see for themselves).
        if (!b.hidden && hostile(st, a, b) && sharesSight(st, a.team) && !markedNow(st, a.team, b.id, now)) {
          const eyeA = (eyes[i] ??= eyeOf(ctx, a));
          if (eyeA.scale > 0) {
            const baseA = makesOut(rules, eyeA, a, b) && sightClear(ctx, eyeA, a, b);
            if (hookOn ? visible(ctx, a.id, b.id, baseA) : baseA) mark(st, a.team, b, a.id, now);
          }
        }
        if (!a.hidden && hostile(st, b, a) && sharesSight(st, b.team) && !markedNow(st, b.team, a.id, now)) {
          const eyeB = (eyes[j] ??= eyeOf(ctx, b));
          if (eyeB.scale > 0) {
            const baseB = makesOut(rules, eyeB, b, a) && sightClear(ctx, eyeB, b, a);
            if (hookOn ? visible(ctx, b.id, a.id, baseB) : baseB) mark(st, b.team, a, b.id, now);
          }
        }
      }
    }
  } else {
    for (let i = 0; i < list.length; i++) {
      const a = list[i]!;
      if (!a.alive || !sharesSight(st, a.team)) continue;
      const eye = eyeOf(ctx, a);
      if (eye.scale <= 0) continue;
      const screenR = smath.hypot(eye.reachX, eye.reachY);
      const reach = hookOn ? Math.max(DARK_SIGHT.far, screenR) : screenR;
      const ids = ctx.world.near(eye.x, eye.y, reach, LAYER.Body, sightNear);
      for (let k = 0; k < ids.length; k++) {
        const b = ctx.world.soldier(ids[k]!);
        if (!b || !b.alive || b.hidden || !hostile(st, a, b) || markedNow(st, a.team, b.id, now)) continue;
        const base = makesOut(rules, eye, a, b) && sightClear(ctx, eye, a, b);
        if (hookOn ? visible(ctx, a.id, b.id, base) : base) mark(st, a.team, b, a.id, now);
      }
    }
  }
  seenThroughPortals(ctx, now);
  spottedByDevices(ctx, now);
  announce(ctx, now);
}

/**
 * Through a linked pair of portals (the portal gun, sim/portals/sight.ts): a living member with the entry's window
 * on its screen, within the weather's visibility, sees an enemy inside the exit's window eye to eye through it.
 * Nothing to do without a linked pair.
 */
function seenThroughPortals(ctx: SimContext, now: number): void {
  if (links(ctx.world).length === 0) return;
  const st = ctx.state;
  for (const a of st.soldiers) {
    if (!a.alive || !sharesSight(st, a.team)) continue;
    const eye = eyeOf(ctx, a);
    if (eye.scale <= 0) continue;
    for (const b of st.soldiers) {
      if (!b.alive || b.hidden || !hostile(st, a, b) || markedNow(st, a.team, b.id, now)) continue;
      if (seesThrough(ctx, eye, a, b) && visible(ctx, a.id, b.id, true)) mark(st, a.team, b, a.id, now);
    }
  }
}

/** The record of (team, id) was written this tick. */
function markedNow(st: SimState, team: number, id: number, now: number): boolean {
  const i = find(st.sightings, team, id);
  return i >= 0 && st.sightings[i]!.at === now;
}

/** `team` sees `enemy` now, `by` that member (the first to this tick keeps the credit) — unless it is never on a radar (a stealth suit's: sim/armour/conceal.ts). */
function mark(st: SimState, team: number, enemy: Readonly<KnownSoldier>, by: number, now: number): void {
  if (offRadar(enemy)) return;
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
function spottedByDevices(ctx: SimContext, now: number): void {
  const st = ctx.state;
  for (const s of st.soldiers) {
    if (!s.alive || s.hidden || s.status.length === 0) continue;
    for (const inst of s.status) {
      if (inst.id !== SPOTTED || !(inst.amount > 0)) continue;
      const spotter = soldierById(ctx, inst.by);
      if (spotter && hostile(st, spotter, s) && sharesSight(st, spotter.team)) mark(st, spotter.team, s, spotter.id, now);
    }
  }
}

/**
 * Records no longer worth keeping, dropped silently: the enemy left the game,
 * is no longer the team's enemy (or the team no longer shares its sight),
 * came back from the dead (a new life: `life` differs), or is never on a
 * radar now (a stealth suit: sim/armour/conceal.ts).
 * An enemy lying dead keeps its record (unseen) until it respawns.
 */
function forgetStale(ctx: SimContext): void {
  const st = ctx.state;
  const list = st.sightings;
  let k = 0;
  for (let i = 0; i < list.length; i++) {
    const r = list[i]!;
    const s = soldierById(ctx, r.id);
    if (!s || !sharesSight(st, r.team) || teamRelation(st, r.team, s.team) !== REL.Enemy || (s.alive && s.deaths !== r.life) || offRadar(s)) continue;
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

/** The soldier with this id (O(1) from the world's soldier index). */
function soldierById(ctx: SimContext, id: number): Soldier | undefined {
  return ctx.world.soldier(id);
}
