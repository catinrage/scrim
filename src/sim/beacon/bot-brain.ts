/**
 * Beacon's bots (BRAINS "beacon": sim/brains.ts — the mode names it for its bots, sim/teams/mode-beacon.ts): the
 * soldier brain (sim/bots.ts) with the light laid over it (sim/bot-plan.ts). They see, fight, search and patrol as
 * every soldier does; out of a fight, their errand is the light:
 *
 * - **where**: the spot the light burns on — or, once the next is announced and the news has sunk in (its
 *   difficulty's `objective.decide`), the next, as soon as the way there asks (the holders last: they score to the end);
 *   in the gap, the next. A light it cannot reach before it moves is given up for the next.
 * - **how**, by its role (bot-types.ts ROLE, dealt by its place in its team): while its team holds the ring, the
 *   holders stand in it and the rest hold its edge in the dark, in cover, watching the light — whoever steps into it is
 *   lit, and shot; while it does not hold it (empty, contested, the enemy's), everyone pushes in. A flanker comes to it
 *   by a way round. Shot standing in the light by an enemy it does not see (Normal and up: `siteSense`), a bot keeps to
 *   the edge a few seconds: they do not all stand in the light to die.
 * - **a sound** sends it to look as it sends any soldier, but not one far from where it holds.
 *
 * Everything goes through the command a player sends; only what its side may know is read (the mode's state is
 * everyone's); its dice are the bots' stream.
 */
import type { Vec2 } from "../../core/math";
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import { lastHeard } from "../bot-memory";
import { firm, loose, type BotPlan, type Errand } from "../bot-plan";
import { investigate } from "../bot-senses";
import type { BotDifficultyDef } from "../bot-difficulty";
import type { SimContext } from "../context";
import { botRange } from "../random";
import type { Soldier } from "../state";
import { goTo, still } from "../strike/bot-acts";
import { TICK_DT } from "../types";
import { edgeFor, insideFor, ringPlans, type RingPlan, type Spot } from "./bot-spots";
import { BEACON_BOTS, createBeaconMind, ROLE, type BeaconMind } from "./bot-types";
import { spotOf } from "./map";
import { beaconOf, beaconOn, moveIn } from "./state";
import { RING, type BeaconState } from "./types";

export { BEACON_BRAIN_ID } from "./bot-types";

/** Within this of its spot (m) it holds there; pushed farther off, it walks back. */
const SLACK = 0.9;
/** A flanker's way round is passed once it is this near it (m). */
const VIA_NEAR = 3;

/** Seconds `s` takes to get to (x, y), reckoned (the straight line, a little longer, at a run). */
const timeTo = (s: Readonly<Soldier>, x: number, y: number): number => (smath.hypot(x - s.x, y - s.y) * BEACON_BOTS.detour) / BEACON_BOTS.run;

/** The bots of `s`'s team, in id order: its place among them is its rank. */
function rankOf(ctx: SimContext, s: Soldier): { rank: number; of: number } {
  const team = s.team;
  let rank = 0;
  let of = 0;
  for (const o of ctx.state.soldiers) {
    if (!o.isBot || o.summon !== null || o.team !== team) continue;
    if (o.id < s.id) rank++;
    of++;
  }
  return { rank, of };
}

/** How many of a team's bots hold the ring itself: two, three where its difficulty plays for the crowd's bonus. */
const holdersFor = (d: BotDifficultyDef): number => BEACON_BOTS.holders + (d.objective.siteSense >= 1 ? 1 : 0);

/** Its mind, made the first time it thinks (its role by its place in its team). */
function mindOf(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef): BeaconMind {
  if (b.beacon) return b.beacon;
  const { rank, of } = rankOf(ctx, s);
  const role = rank < holdersFor(d) ? ROLE.Holder : of >= BEACON_BOTS.flankFrom && rank === of - 1 ? ROLE.Flanker : ROLE.Edge;
  b.beacon = createBeaconMind(role, rank);
  return b.beacon;
}

/** Where its team's spawns lie (their middle; the map's middle where it has none). */
function homeOf(ctx: SimContext, team: number): { x: number; y: number } {
  const group = ctx.state.teams[team]?.spawns ?? -1;
  let x = 0;
  let y = 0;
  let n = 0;
  for (const p of ctx.map.data.spawns) {
    if (p.team !== group) continue;
    x += p.x;
    y += p.y;
    n++;
  }
  return n > 0 ? { x: x / n, y: y / n } : { x: ctx.map.w / 2, y: ctx.map.h / 2 };
}

/** The spot it plays at now (see the header): the light's, the next's, or -1 (none known). */
function targetOf(ctx: SimContext, st: Readonly<BeaconState>, s: Soldier, m: BeaconMind, d: BotDifficultyDef): number {
  if (st.spot < 0) return st.next;
  if (st.next < 0) return st.spot;
  const now = ctx.state.time;
  // The news sinks in a moment after it is said (drawn once a lighting, from the bots' dice).
  if (m.lights !== st.lights) {
    m.lights = st.lights;
    m.heedAt = now + botRange(ctx.state, d.objective.decide[0], d.objective.decide[1]);
  }
  if (now < m.heedAt) return st.spot;
  const left = moveIn(now, st);
  const here = spotOf(ctx.map.data, st.spot)!;
  const next = spotOf(ctx.map.data, st.next)!;
  // A light it will not reach before it moves is given up for the next.
  if (timeTo(s, here.x, here.y) >= left) return st.next;
  const holding = m.role === ROLE.Holder && st.ring === RING.Held && st.holder === s.team;
  const stay = holding ? BEACON_BOTS.holderStay : timeTo(s, next.x, next.y) + BEACON_BOTS.leaveSpare;
  return left <= stay ? st.next : st.spot;
}

/** The flanker's way round to `plan`: a point off the straight way, half way along it (on its side by its rank). */
function flankVia(ctx: SimContext, s: Soldier, m: BeaconMind, plan: RingPlan): void {
  const dx = plan.x - s.x;
  const dy = plan.y - s.y;
  const len = smath.hypot(dx, dy);
  m.viaX = -1;
  m.viaY = -1;
  if (len < BEACON_BOTS.flankOff * 1.5) return;
  const side = m.rank % 2 === 0 ? 1 : -1;
  const x = s.x + dx / 2 - (dy / len) * BEACON_BOTS.flankOff * side;
  const y = s.y + dy / 2 + (dx / len) * BEACON_BOTS.flankOff * side;
  if (x < 1 || y < 1 || x > ctx.map.w - 1 || y > ctx.map.h - 1) return;
  m.viaX = x;
  m.viaY = y;
}

/** Holding `spot`: it walks there, then stands watching the way it faces, its aim sweeping a little either side. */
function hold(ctx: SimContext, s: Soldier, b: BotBrain, m: BeaconMind, d: BotDifficultyDef, spot: Spot): { intent: ReturnType<typeof still>; there: boolean } {
  m.x = spot.x;
  m.y = spot.y;
  m.face = spot.face;
  if (smath.hypot(spot.x - s.x, spot.y - s.y) > SLACK) {
    const go = goTo(ctx, s, b, d, spot.x, spot.y);
    if (go.failed) m.skip++;
    if (!go.arrived) return { intent: go.intent, there: false };
  }
  return { intent: still(spot.face + BEACON_BOTS.sweep * smath.sin(ctx.state.time * BEACON_BOTS.sway + s.id * 1.3)), there: true };
}

/** Its errand out of a fight (see the header), or null: no light to play. */
function errandOf(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef): Errand | null {
  const st = beaconOf(ctx.state);
  if (!st || !beaconOn(st)) return null;
  const m = mindOf(ctx, s, b, d);
  const target = targetOf(ctx, st, s, m, d);
  const plan = target >= 0 ? ringPlans(ctx.map)[target] : undefined;
  if (!plan) return null;
  const moving = m.spot !== target;
  if (moving) {
    m.spot = target;
    m.skip = 0;
    if (m.role === ROLE.Flanker) flankVia(ctx, s, m, plan);
  }
  // A flanker goes by its way round first.
  if (m.viaX >= 0) {
    if (smath.hypot(m.viaX - s.x, m.viaY - s.y) > VIA_NEAR && smath.hypot(plan.x - s.x, plan.y - s.y) > smath.hypot(plan.x - m.viaX, plan.y - m.viaY)) {
      const go = goTo(ctx, s, b, d, m.viaX, m.viaY);
      if (!go.failed && !go.arrived) {
        m.x = m.viaX;
        m.y = m.viaY;
        return firm(go.intent);
      }
    }
    m.viaX = -1;
    m.viaY = -1;
  }
  const lit = target === st.spot;
  const ours = lit && st.ring === RING.Held && st.holder === s.team;
  const shy = ctx.state.time < m.shyUntil;
  // Into the ring: a holder; everyone while the ring is not its team's; and one in it already while its team has no
  // more there than its holders — it keeps the light till they come. Not one that keeps out of the light a while.
  const there = lit && smath.hypot(plan.x - s.x, plan.y - s.y) <= plan.ring;
  const keeps = there && (st.inRing[s.team] ?? 0) <= holdersFor(d);
  const inside = (m.role === ROLE.Holder || !ours || keeps) && !(shy && lit);
  const home = homeOf(ctx, s.team);
  const edge = edgeFor(plan, home.x, home.y, m.rank + m.skip);
  const spot = inside || !edge ? insideFor(plan, m.rank + m.skip) : edge;
  const held = hold(ctx, s, b, m, d, spot);
  // Firm while it races to a light, pushes into one that is not its own, or holds one its team holds from inside.
  return !held.there || !ours || inside ? firm(held.intent) : loose(held.intent);
}

/**
 * Standing in the light, it was shot by an enemy it does not see (Normal and up): it keeps to the edge a while. (A
 * blow is its own to know: what struck it, from which way.)
 */
function heedBlows(ctx: SimContext, s: Soldier, m: BeaconMind, target: Soldier | null, d: BotDifficultyDef): void {
  if (d.objective.siteSense <= 0 || target) return;
  const hit = s.lastHit;
  if (!hit || hit.source === "world" || hit.tick !== ctx.state.tick - 1) return;
  const st = beaconOf(ctx.state);
  const at = st && st.spot >= 0 ? spotOf(ctx.map.data, st.spot) : undefined;
  if (!at || smath.hypot(at.x - s.x, at.y - s.y) > BEACON_BOTS.edgeNear) return;
  m.shyUntil = ctx.state.time + BEACON_BOTS.shy * Math.min(1, d.objective.siteSense) + TICK_DT;
}

/**
 * In a fight near a ring that is not its team's — the enemy holds it, or it is contested — with its foe at the ring: it
 * walks in as it fires (the push: a ring is contested from inside it). Not one that keeps out of the light a while.
 */
function pushOf(ctx: SimContext, s: Soldier, b: BotBrain, target: Soldier, d: BotDifficultyDef): Vec2 | null {
  const st = beaconOf(ctx.state);
  const m = b.beacon;
  if (!st || !beaconOn(st) || st.spot < 0 || !m || m.spot !== st.spot) return null;
  if ((st.ring === RING.Held && st.holder === s.team) || ctx.state.time < m.shyUntil) return null;
  const plan = ringPlans(ctx.map)[st.spot];
  if (!plan) return null;
  const far = smath.hypot(plan.x - s.x, plan.y - s.y);
  if (far > plan.ring + BEACON_BOTS.pushFrom || far < plan.ring - 1) return null;
  if (smath.hypot(target.x - plan.x, target.y - plan.y) > plan.ring + BEACON_BOTS.edgeOut) return null;
  const spot = insideFor(plan, m.rank);
  const go = goTo(ctx, s, b, d, spot.x, spot.y);
  return go.arrived || go.failed ? null : go.intent.move;
}

/** Beacon's plan over the soldier brain (see the header). */
export const BEACON_PLAN: BotPlan = {
  first(ctx, s, b, target, d) {
    const st = beaconOf(ctx.state);
    if (!st || !beaconOn(st)) return null;
    heedBlows(ctx, s, mindOf(ctx, s, b, d), target, d);
    return null;
  },
  errand: (ctx, s, b, d) => errandOf(ctx, s, b, d),
  push: (ctx, s, b, target, d) => pushOf(ctx, s, b, target, d),
};

/** A sound has gone into its memory (sim/brains.ts `heard`): it goes to look — not far from where it holds. */
export function beaconHeard(ctx: SimContext, _s: Soldier, b: BotBrain): void {
  if (b.mode === "engage") return;
  const m = b.beacon;
  const h = lastHeard(b.memory);
  if (m && h && m.x >= 0 && beaconOf(ctx.state) && smath.hypot(h.x - m.x, h.y - m.y) > BEACON_BOTS.leash) return;
  investigate(b);
}
