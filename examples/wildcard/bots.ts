/**
 * Keep ordinary combat AI. Supply local routes between isolated stages, a real pin/release rhythm for throw-only games,
 * and whatever a game's own rules ask of a bot (games.ts `intent`): a hill to stand on, a Kingpin to hunt, a bomb
 * to run from or to hand on.
 */
import { match, math, player, rules, tick, world, type Json, type Player, type Vec } from "scrim";
import type { Card } from "./catalogue";
interface Steer { x: number; y: number; aim: number; dist: number; throws: boolean; fire?: boolean; walks?: boolean; route?: Vec[]; }
/**
 * What a game wants of one bot. `goal`: where it heads while it sees nobody (default: the nearest enemy); `flee`: a
 * point it runs from; `face`: where it looks; `fire`: it swings or fires now; `fight: false`: it keeps to this even
 * with an enemy in sight (the ordinary AI fights whoever it sees otherwise); `push`: it fights whoever it sees with the
 * ordinary AI's aim and trigger, but walks on to `goal` as it does.
 */
export interface Intent { readonly goal?: Vec; readonly flee?: Vec; readonly face?: Vec; readonly fire?: boolean; readonly fight?: boolean; readonly push?: boolean }
export type Planner = (p: Player, enemies: readonly Player[]) => Intent | undefined;
const FIRE = 1;
/** Path searches per director call. Each is charged its node limit against the callback's 8192 native work, so 16 bots
 * searching at once stopped the whole script; the rest follow the route they were last given. */
const SEARCHES = 4, NODES = 1400, WAYPOINTS = 8;

export function botDirector(card: Card, alive: Player[], cx: number, cy: number, safeRadius?: number, plan?: Planner): void {
  if (rules.get("botsAi") !== true) return;
  const bots = alive.filter(p => p.isBot), turn = Math.floor(tick() / 16);
  // Bots without a route search first, then the ones whose turn it is (round-robin, so every bot is refreshed in time).
  const due = (p: Player, i: number) => !(p.data.get("steer") as unknown as Steer | undefined)?.route?.length ? 0 : (i + turn * SEARCHES) % bots.length < SEARCHES ? 1 : 2;
  const order = bots.map((p, i) => ({ p, rank: due(p, i) })).sort((a, b) => a.rank - b.rank || a.p.id - b.p.id);
  let searches = SEARCHES;
  for (const { p, rank } of order) {
    const enemies = alive.filter(q => match.enemies(q.team, p.team)).sort((a, b) => distance(p, a) - distance(p, b));
    const seen = enemies.find(q => p.sees(q));
    const retreat = safeRadius !== undefined && math.hypot(p.x - cx, p.y - cy) > Math.max(1, safeRadius - 1.5);
    const intent = plan?.(p, enemies) ?? {};
    const walks = seen !== undefined && !card.throwOnly && !retreat && intent.fight !== false;
    if (walks && !intent.push) { p.data.set("steer", undefined); continue; }
    const target = seen ?? enemies[0];
    const goal = retreat ? { x: cx, y: cy } : intent.goal ?? target?.position ?? { x: cx, y: cy };
    const face = intent.face ?? target?.position ?? goal;
    const dx = face.x - p.x, dy = face.y - p.y;
    const d = Math.max(.01, math.hypot(dx, dy));
    let mx = 0, my = 0, route: Vec[] | undefined;
    if (!retreat && seen && card.throwOnly && d >= 6 && d <= 13) {
      const side = (Math.floor(tick() / 128) + p.id) % 2 ? 1 : -1;
      mx = -dy / d * side; my = dx / d * side;
      if (!world.isWalkable(p.x + mx, p.y + my)) { mx = -mx; my = -my; }
      if (!world.isWalkable(p.x + mx, p.y + my)) { mx = 0; my = 0; }
    } else if (!retreat && seen && card.throwOnly && d < 6 && world.isWalkable(p.x - dx / d, p.y - dy / d)) {
      mx = -dx / d; my = -dy / d;
    } else if (!retreat && intent.flee) {
      [mx, my] = away(p, intent.flee);
    } else if (!retreat && !intent.goal && intent.fight === false) {
      // Nothing to chase and nothing to run from: it stands.
    } else if (math.hypot(goal.x - p.x, goal.y - p.y) < .5) {
      // There.
    } else if (math.hypot(goal.x - p.x, goal.y - p.y) < 4 && world.lineOfSight(p.x, p.y, goal.x, goal.y)) {
      const n = math.hypot(goal.x - p.x, goal.y - p.y); mx = (goal.x - p.x) / n; my = (goal.y - p.y) / n;
    } else {
      const old = (p.data.get("steer") as unknown as Steer | undefined)?.route;
      if (rank < 2 && searches > 0) {
        searches--;
        route = world.findPath(p.position, goal, NODES)?.slice(0, WAYPOINTS);
      } else route = old;
      // Waypoints already reached are dropped, and so are those it has walked past (it is as near the one after as
      // they are: it is steered a quarter-second at a time, so it overshoots); the next one onward is where it walks.
      const passed = (r: Vec[]) => r.length >= 2 && math.hypot(r[1]!.x - p.x, r[1]!.y - p.y) <= math.hypot(r[1]!.x - r[0]!.x, r[1]!.y - r[0]!.y) + .1;
      while (route?.length && (math.hypot(route[0]!.x - p.x, route[0]!.y - p.y) <= .65 || passed(route))) route = route.slice(1);
      const next = route?.[0];
      if (next) { const n = Math.max(.01, math.hypot(next.x - p.x, next.y - p.y)); mx = (next.x - p.x) / n; my = (next.y - p.y) / n; }
    }
    const steer: Steer = { x: mx, y: my, aim: math.atan2(dy, dx), dist: Math.min(18, d), throws: card.throwOnly === true && seen !== undefined && d > 4 && d < 19,
      ...(intent.fire ? { fire: true } : {}), ...(walks ? { walks } : {}), ...(route?.length ? { route } : {}) };
    p.data.set("steer", steer as unknown as Json);
  }
}
const distance = (a: Player, b: Player) => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
/** A step away from `from`, turning off the straight line (up to square) when a wall is in the way. */
function away(p: Player, from: Vec): [number, number] {
  const base = math.atan2(p.y - from.y, p.x - from.x);
  for (const turn of [0, .6, -.6, 1.2, -1.2, 1.57, -1.57]) {
    const x = math.cos(base + turn), y = math.sin(base + turn);
    if (world.isWalkable(p.x + x * .9, p.y + y * .9)) return [x, y];
  }
  return [0, 0];
}

export function botControl(e: { soldierId: number; buttons: number }, fighting: boolean) {
  if (!fighting) return null;
  const p = player(e.soldierId), s = p?.data.get("steer") as unknown as Steer | undefined;
  if (!p || !s) return;
  // Pushing on while it fights: its feet are the director's, its aim and trigger the AI's.
  if (s.walks) return { moveX: s.x, moveY: s.y };
  const holding = s.throws && (tick() + p.id * 17) % 144 < 28;
  // A swing is a press: pulse the button so each one lands.
  const swing = s.fire === true && (tick() + p.id) % 12 < 6;
  return { moveX: s.x, moveY: s.y, aimAngle: s.aim, aimDist: s.dist,
    ...(s.throws ? { buttons: holding ? FIRE : 0 } : s.fire !== undefined ? { buttons: swing ? FIRE : 0 } : {}) };
}
