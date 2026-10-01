/**
 * Bots and mines (ROADMAP Phase 5; simple rules, all of it read from the
 * items' and the mines' data — no item or mine is named here):
 *
 * - **Laying one** (`plantStep`): out of a fight, on patrol, a bot carrying a
 *   deployable whose hints say "mine" (ItemDef.bot.role) that has fewer of it
 *   out than it may, standing in a choke point — a passage no wider than
 *   BOT_MINES.choke across the way it walks, open ahead — with no mine of its
 *   own side's near, stops, turns along the passage and plants one on the floor
 *   ahead (Fire held through the channel: sim/items/deploy.ts), then walks on.
 *   It looks again every BOT_MINES.every s, and waits BOT_MINES.after s
 *   after planting one.
 * - **One in the way** (`mineInWay`): a mine of its enemies' that its team
 *   knows of (sim/deployables/spotting.ts), ahead of it and near its way — a
 *   mine it would walk onto, a tripwire's beam it would cross —, it clears
 *   when a round can (a tripwire's box: not a land mine, whose body rounds
 *   pass): it stops and shoots it (aimed at it: `Intent.aimZ`,
 *   sim/shot-line.ts), with a gun and a clear line from its eyes; else it
 *   steers wide (`avoidMines`: pushed away from every one its team knows
 *   within reach).
 *
 * Deterministic and random-free; a bot with no mine and no known mine about
 * thinks exactly as before.
 */
import type { Vec2 } from "../core/math";
import * as smath from "../core/smath";
import type { Intent } from "./bots";
import { BUTTON } from "./command";
import { ITEMS, MINES } from "./content";
import type { SimContext } from "./context";
import { MINE, type MineEntity } from "./deployables/mine";
import { knows } from "./deployables/spotting";
import { crosses } from "./deployables/triggers";
import { TILES_ONLY, traceLine } from "./hitscan";
import { deployRefusal, deploySpot } from "./items/deploy";
import { heldDef, stocked, wieldedDef, type ItemInstance } from "./items/inventory";
import type { DeployAction } from "./items/types";
import { clearLine } from "./los";
import { eyeHeight } from "./stance";
import type { BotBrain, Soldier } from "./state";
import { friendly, hostile } from "./teams/teams";
import { TICK_DT } from "./types";

export const BOT_MINES = {
  /** A passage this narrow (m, wall to wall across the way) or less is a choke point. */
  choke: 3.6,
  /** Open ahead this far (m) along the passage. */
  ahead: 2.5,
  /** Where it plants: this far ahead (m), on the floor. */
  placeAt: 1.2,
  /** No mine of its side's this close (m) to where it would plant. */
  spacing: 8,
  /** Seconds between two looks for a choke point; after planting one. */
  every: 1,
  after: 25,
  /** A planting not done within this many seconds is given up. */
  timeout: 4,
  /** A known mine this far ahead (m) is looked at; this close past its trigger's reach to its way, it is in the way. */
  look: 8,
  margin: 0.8,
  /** Seconds from its team learning of a mine to a bot acting on it. */
  react: 0.4,
  /** How far (m) round a known mine a bot is pushed away from it, and how hard. */
  push: 2.4,
  pushHard: 1.2,
} as const;

const STILL: Vec2 = { x: 0, y: 0 };

/** Its hands are its own: no enemy in sight, not engaging one, on patrol, no pin out. */
const calm = (s: Soldier, b: BotBrain, target: Soldier | null): boolean => target === null && b.mode === "patrol" && s.grenadeHold === 0;

/** The deploy action of an item a bot lays as a mine (its hints' role "mine"), or null. */
function mineAction(it: ItemInstance): DeployAction | null {
  const def = ITEMS.get(it.def);
  return def.bot?.role === "mine" && def.fire?.kind === "deploy" ? def.fire : null;
}

/** Where `s` is heading (rad): along its motion, or its aim standing still. */
const headingOf = (s: Soldier): number => (smath.hypot(s.vx, s.vy) > 0.5 ? smath.atan2(s.vy, s.vx) : s.aim);

/** How far (m) from (x, y) a level line at knee height along (ux, uy) runs before a wall, at most `max`. */
function open(ctx: SimContext, x: number, y: number, ux: number, uy: number, max: number): number {
  const hit = traceLine(ctx.map, x, y, 0.5, ux, uy, 0, max, TILES_ONLY);
  return hit ? hit.t : max;
}

/** Is (x, y), walking along `h`, in a choke point: walls close either side, the way on open ahead? */
export function chokeAt(ctx: SimContext, x: number, y: number, h: number): boolean {
  const ux = smath.cos(h);
  const uy = smath.sin(h);
  const across = open(ctx, x, y, -uy, ux, BOT_MINES.choke) + open(ctx, x, y, uy, -ux, BOT_MINES.choke);
  return across <= BOT_MINES.choke && open(ctx, x, y, ux, uy, BOT_MINES.ahead) >= BOT_MINES.ahead;
}

/** A mine of `s`'s side within `r` of (x, y)? */
function sideMineNear(ctx: SimContext, s: Soldier, x: number, y: number, r: number): boolean {
  for (const m of ctx.world.all(MINE)) if (friendly(ctx.state, s, { id: m.owner, team: m.team }) && smath.hypot(m.x - x, m.y - y) < r) return true;
  return false;
}

/** The bot's hands laying a mine this tick (null: none to lay, or not here). */
export function plantStep(ctx: SimContext, s: Soldier, b: BotBrain, target: Soldier | null): Intent | null {
  if (b.plantUid >= 0) return planting(ctx, s, b, target);
  // A bot with no mine to lay thinks exactly as before (its clock untouched).
  const it = s.items.find((i) => mineAction(i) !== null && stocked(i, ctx.state.rules));
  if (!it) return null;
  if (b.plantWait > 0) b.plantWait = Math.max(0, b.plantWait - TICK_DT);
  if (b.plantWait > 0 || !calm(s, b, target)) return null;
  b.plantWait = BOT_MINES.every;
  const action = mineAction(it)!;
  const out = owned(ctx, s, action);
  if (action.maxOwned !== undefined && out >= action.maxOwned) return null;
  const h = headingOf(s);
  if (!chokeAt(ctx, s.x, s.y, h)) return null;
  const px = s.x + smath.cos(h) * BOT_MINES.placeAt;
  const py = s.y + smath.sin(h) * BOT_MINES.placeAt;
  if (sideMineNear(ctx, s, px, py, BOT_MINES.spacing)) return null;
  const at = deploySpot(ctx, { ...s, aim: h }, action);
  // Where it may go: not too close to another mine (anyone's: the mine's spacing).
  if (!at || deployRefusal(ctx, s, action, at) !== null) return null;
  b.plantUid = it.uid;
  b.plantOwned = out;
  b.plantAim = h;
  b.plantTimer = BOT_MINES.timeout;
  return hands(s, it.uid, h, false);
}

/** A planting under way: the mine raised, Fire pressed and held through the channel, until it is down (or given up). */
function planting(ctx: SimContext, s: Soldier, b: BotBrain, target: Soldier | null): Intent | null {
  const it = s.items.find((i) => i.uid === b.plantUid);
  const action = it ? mineAction(it) : null;
  b.plantTimer -= TICK_DT;
  // Down (one more of it out), given up, or a fight: done.
  if (!it || !action || target || b.plantTimer <= 0 || owned(ctx, s, action) > b.plantOwned) {
    b.plantUid = -1;
    b.plantWait = BOT_MINES.after;
    return null;
  }
  return hands(s, it.uid, b.plantAim, s.busy?.what === "deploy");
}

/** How many of what `action` places `s` has out. */
function owned(ctx: SimContext, s: Soldier, action: DeployAction): number {
  let n = 0;
  for (const m of ctx.world.all(MINE)) if (m.owner === s.id && m.def === action.def) n++;
  return n;
}

/** Raise item `uid`, face `aim`, press Fire once it is up and hold it (`holding`: the channel runs). Standing still. */
function hands(s: Soldier, uid: number, aim: number, holding: boolean): Intent {
  const up = s.hand === uid && s.drawTimer <= 0;
  const press = holding || (up && (s.buttons & BUTTON.Fire) === 0) ? BUTTON.Fire : 0;
  return { move: STILL, aim, aimDist: BOT_MINES.placeAt, fire: false, exact: aim, tolerance: 0, buttons: press, item: uid };
}

/** A known enemy mine near `s`'s way ahead (moving along `mx, my`), the nearest; null when none. */
function inWay(ctx: SimContext, s: Soldier, mx: number, my: number): MineEntity | null {
  const len = smath.hypot(mx, my);
  if (len < 1e-6) return null;
  const ux = mx / len;
  const uy = my / len;
  let best: MineEntity | null = null;
  let bestD = Infinity;
  for (const m of ctx.world.all(MINE)) {
    if (!noticed(ctx, s, m)) continue;
    const d = smath.hypot(m.x - s.x, m.y - s.y);
    if (d > BOT_MINES.look || d >= bestD || m.fuse >= 0) continue;
    const t = MINES.get(m.def).trigger;
    const ahead = { x: s.x + ux * BOT_MINES.look, y: s.y + uy * BOT_MINES.look };
    // A tripwire's beam it would cross; a mine it would walk onto (or near enough to set off).
    const near = t.kind === "beam" ? segmentsMeet(s.x, s.y, ahead.x, ahead.y, m.x, m.y, m.x + m.nx * m.beam, m.y + m.ny * m.beam) : crosses(s.x, s.y, ahead.x, ahead.y, m.x, m.y, reachOf(t) + s.radius + BOT_MINES.margin);
    if (!near) continue;
    best = m;
    bestD = d;
  }
  return best;
}

/** An enemy mine `s`'s team knows of, long enough for it to react (a mine spotted at its feet comes too late). */
const noticed = (ctx: SimContext, s: Soldier, m: MineEntity): boolean =>
  knows(m, s.team) && ctx.state.time - m.seenAt >= BOT_MINES.react && hostile(ctx.state, s, { id: m.owner, team: m.team });

/** How near a body must come to set a mine off (m): a proximity fuze's radius; a pressure plate's own size. */
const reachOf = (t: { kind: string; radius?: number }): number => (t.kind === "proximity" ? (t.radius ?? 0) : 0.3);

/** Do the segments a–b and c–d cross? */
function segmentsMeet(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * A known enemy mine in the way of `intent`'s move that a round can strike (a tripwire's box; rounds pass a land mine
 * by): the bot stops and shoots it, aimed at it — with a gun in hand and a clear line from its eyes to it (null: none
 * in the way, or it cannot: it steers round instead, `avoidMines`).
 */
export function mineInWay(ctx: SimContext, s: Soldier, intent: Intent | null, target: Soldier | null): Intent | null {
  if (!intent || target || s.busy) return null;
  const m = inWay(ctx, s, intent.move.x, intent.move.y);
  if (!m || wieldedDef(s).fire?.kind !== "hitscan") return null;
  const b = MINES.get(m.def).body;
  if (b.roundsPass) return null;
  const z = m.z + (b.z0 + b.z1) / 2;
  if (!clearLine(ctx.map, s.x, s.y, eyeHeight(s), m.x, m.y, z)) return null;
  const aim = smath.atan2(m.y - s.y, m.x - s.x);
  const dist = smath.hypot(m.x - s.x, m.y - s.y);
  return { move: STILL, aim, aimDist: dist, aimZ: z, fire: true, exact: aim, tolerance: smath.atan2(b.r, dist) * 0.8, buttons: 0 };
}

/** The move `(mx, my)` pushed away from every enemy mine `s`'s team knows within BOT_MINES.push (unit length kept). */
export function avoidMines(ctx: SimContext, s: Soldier, mx: number, my: number): Vec2 {
  if (mx === 0 && my === 0) return STILL;
  let px = 0;
  let py = 0;
  for (const m of ctx.world.all(MINE)) {
    if (!noticed(ctx, s, m)) continue;
    const dx = s.x - m.x;
    const dy = s.y - m.y;
    const d = smath.hypot(dx, dy);
    if (d >= BOT_MINES.push || d < 1e-6) continue;
    const k = (BOT_MINES.pushHard * (BOT_MINES.push - d)) / BOT_MINES.push;
    px += (dx / d) * k;
    py += (dy / d) * k;
  }
  if (px === 0 && py === 0) return { x: mx, y: my };
  const x = mx + px;
  const y = my + py;
  const len = smath.hypot(x, y);
  return len > 1e-9 ? { x: x / len, y: y / len } : { x: mx, y: my };
}
