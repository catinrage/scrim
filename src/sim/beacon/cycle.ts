/**
 * The beacon's clock: where the light burns, and how it moves (sim/beacon/types.ts). As a match begins a lantern is put
 * out dark on every spot of the map and the first spot is announced; it lights `gap` s later. Then, on each spot:
 *
 *     lit ── moveEvery − warn ──▶ the next spot announced ("warn") ── warn ──▶ out ── gap ──▶ lit on the next …
 *
 * The next spot is the dice's (the gameplay stream: it decides the match), never the one the light leaves, weighed by
 * how fair it is — the way to it from either side's spawns alike — and by how far it moves the fight (BEACON_PICK,
 * sim/beacon/map.ts `spotWays`). It is drawn when it is announced, not before: nothing in the state knows it sooner.
 *
 * Everything here is plain state and sim time: a match replays exactly, and a snapshot taken mid-move plays on the same.
 */
import * as smath from "../../core/smath";
import { BEACON_DEFS, BEACON_PICK } from "../content/beacon";
import type { SimContext } from "../context";
import { nextRandom } from "../random";
import { lanternOn, lanterns, placeLantern, setLantern } from "./beacon";
import { beaconSpots, spotOf, unfairness } from "./map";
import { say } from "./state";
import { LANTERN, type BeaconState } from "./types";

/** The lantern a match puts out (BEACONS: the first). */
const LANTERN_DEF = BEACON_DEFS[0]!.id;

/** A lantern out dark on every spot of the map that has none (as a match begins). */
export function putOutLanterns(ctx: SimContext): void {
  for (const spot of beaconSpots(ctx.map.data)) if (!lanternOn(ctx, spot.index)) placeLantern(ctx, LANTERN_DEF, spot);
}

/** How likely spot `i` is to be next after `from` (-1: the first light): its fairness, and how far it moves the fight. */
function weightOf(ctx: SimContext, i: number, from: number): number {
  const unfair = unfairness(ctx.map, i);
  if (!Number.isFinite(unfair)) return 0;
  const f = unfair / BEACON_PICK.fair;
  const fair = 1 / (1 + f * f);
  const a = spotOf(ctx.map.data, from);
  const b = spotOf(ctx.map.data, i)!;
  const near = a ? Math.min(1, Math.max(BEACON_PICK.nearFloor, smath.hypot(b.x - a.x, b.y - a.y) / BEACON_PICK.near)) : 1;
  return fair * near;
}

/** The spot the light goes to from `from` (-1: the first), by the dice (see the header); -1: the map has none. */
export function chooseSpot(ctx: SimContext, from: number): number {
  const n = beaconSpots(ctx.map.data).length;
  if (n === 0) return -1;
  if (n === 1) return 0;
  const weights: number[] = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const w = i === from ? 0 : weightOf(ctx, i, from);
    weights.push(w);
    sum += w;
  }
  const roll = nextRandom(ctx.state);
  // (No way to weigh any: all but the one it leaves alike.)
  if (sum <= 0) {
    const k = Math.min(n - 2, Math.floor(roll * (n - 1)));
    return from >= 0 && k >= from ? k + 1 : k;
  }
  let at = roll * sum;
  for (let i = 0; i < n; i++) {
    at -= weights[i]!;
    if (weights[i]! > 0 && at < 0) return i;
  }
  // (The roll at the very top: the last spot that weighs anything.)
  for (let i = n - 1; i >= 0; i--) if (weights[i]! > 0) return i;
  return 0;
}

/** Announce `spot` as the next to light (its lantern warms), and say so. */
function announce(ctx: SimContext, st: BeaconState, spot: number, value: number): void {
  st.next = spot;
  const lantern = lanternOn(ctx, spot);
  if (lantern) setLantern(ctx, lantern, LANTERN.Next);
  const at = spotOf(ctx.map.data, spot);
  say(ctx, st, "warn", { next: spot, value, x: at?.x ?? -1, y: at?.y ?? -1 });
}

/** The match's first light: its spot chosen and announced, to light `gap` s from now (nothing on a map with no spots). */
export function firstLight(ctx: SimContext, st: BeaconState): void {
  const spot = chooseSpot(ctx, -1);
  if (spot < 0) return;
  st.nextAt = ctx.state.time + st.gap;
  announce(ctx, st, spot, st.gap);
}

/** The light comes on at the announced spot. */
function light(ctx: SimContext, st: BeaconState): void {
  const now = ctx.state.time;
  const spot = st.next;
  st.spot = spot;
  st.next = -1;
  st.nextAt = -1;
  st.litAt = now;
  st.movesAt = now + st.moveEvery;
  st.lights++;
  const lantern = lanternOn(ctx, spot);
  if (lantern) setLantern(ctx, lantern, LANTERN.Lit);
  const at = spotOf(ctx.map.data, spot);
  say(ctx, st, "lit", { value: st.moveEvery, x: at?.x ?? -1, y: at?.y ?? -1 });
}

/** The light goes out where it burns: the gap begins, the next spot (announced, or chosen now) lights `gap` s on. */
function goOut(ctx: SimContext, st: BeaconState): void {
  const now = ctx.state.time;
  const spot = st.spot;
  if (st.next < 0) announce(ctx, st, chooseSpot(ctx, spot), st.gap);
  const lantern = lanternOn(ctx, spot);
  if (lantern) setLantern(ctx, lantern, LANTERN.Dark);
  st.last = spot;
  st.spot = -1;
  st.litAt = -1;
  st.movesAt = -1;
  st.nextAt = now + st.gap;
  const at = spotOf(ctx.map.data, spot);
  say(ctx, st, "out", { spot, value: st.gap, x: at?.x ?? -1, y: at?.y ?? -1 });
}

/** One tick of the light's clock (see the header): the warning, the going out, the lighting. */
export function stepLight(ctx: SimContext, st: BeaconState): void {
  const now = ctx.state.time;
  if (st.spot >= 0) {
    if (st.next < 0 && st.warn > 0 && now >= st.movesAt - st.warn) announce(ctx, st, chooseSpot(ctx, st.spot), Math.max(0, st.movesAt - now));
    if (now >= st.movesAt) goOut(ctx, st);
    return;
  }
  if (st.next >= 0 && st.nextAt >= 0 && now >= st.nextAt) light(ctx, st);
}

/** Every lantern dark (the match is over, or a new one begins). */
export function darkenAll(ctx: SimContext): void {
  for (const e of lanterns(ctx)) setLantern(ctx, e, LANTERN.Dark);
}
