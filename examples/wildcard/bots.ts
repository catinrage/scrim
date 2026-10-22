/** Keep ordinary combat AI. Supply local routes between isolated stages and a real pin/release rhythm for throw-only games. */
import { match, math, player, rules, tick, world, type Json, type Player, type Vec } from "scrim";
import type { Card } from "./catalogue";
interface Steer { x: number; y: number; aim: number; dist: number; throws: boolean; route?: Vec[]; }
const FIRE = 1;
/** Path searches per director call. Each is charged its node limit against the callback's 8192 native work, so 16 bots
 * searching at once stopped the whole script; the rest follow the route they were last given. */
const SEARCHES = 4, NODES = 1400, WAYPOINTS = 8;

export function botDirector(card: Card, alive: Player[], cx: number, cy: number, safeRadius?: number): void {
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
    if (seen && !card.throwOnly && !retreat) { p.data.set("steer", undefined); continue; }
    const target = seen ?? enemies[0];
    const dx = (target?.x ?? cx) - p.x, dy = (target?.y ?? cy) - p.y;
    const d = Math.max(.01, math.hypot(dx, dy));
    let mx = 0, my = 0, route: Vec[] | undefined;
    if (!retreat && seen && card.throwOnly && d >= 6 && d <= 13) {
      const side = (Math.floor(tick() / 128) + p.id) % 2 ? 1 : -1;
      mx = -dy / d * side; my = dx / d * side;
      if (!world.isWalkable(p.x + mx, p.y + my)) { mx = -mx; my = -my; }
      if (!world.isWalkable(p.x + mx, p.y + my)) { mx = 0; my = 0; }
    } else if (!retreat && seen && card.throwOnly && d < 6 && world.isWalkable(p.x - dx / d, p.y - dy / d)) {
      mx = -dx / d; my = -dy / d;
    } else {
      const old = (p.data.get("steer") as unknown as Steer | undefined)?.route;
      if (rank < 2 && searches > 0) {
        searches--;
        route = world.findPath(p.position, retreat ? { x: cx, y: cy } : target?.position ?? { x: cx, y: cy }, NODES)?.slice(0, WAYPOINTS);
      } else route = old;
      // Waypoints already reached are dropped; the next one onward is where it walks.
      while (route?.length && math.hypot(route[0]!.x - p.x, route[0]!.y - p.y) <= .65) route = route.slice(1);
      const next = route?.[0];
      if (next) { const n = Math.max(.01, math.hypot(next.x - p.x, next.y - p.y)); mx = (next.x - p.x) / n; my = (next.y - p.y) / n; }
    }
    const steer: Steer = { x: mx, y: my, aim: math.atan2(dy, dx), dist: Math.min(18, d), throws: card.throwOnly === true && seen !== undefined && d > 4 && d < 19, ...(route?.length ? { route } : {}) };
    p.data.set("steer", steer as unknown as Json);
  }
}
const distance = (a: Player, b: Player) => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

export function botControl(e: { soldierId: number; buttons: number }, fighting: boolean) {
  if (!fighting) return null;
  const p = player(e.soldierId), s = p?.data.get("steer") as unknown as Steer | undefined;
  if (!p || !s) return;
  const holding = s.throws && (tick() + p.id * 17) % 144 < 28;
  return { moveX: s.x, moveY: s.y, aimAngle: s.aim, aimDist: s.dist,
    ...(s.throws ? { buttons: holding ? FIRE : 0 } : {}) };
}
