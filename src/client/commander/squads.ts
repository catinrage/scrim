/**
 * Squads as the commander sees them from high up (base war): the units of one squad gathered into one mark — where
 * they are on average, how many, how hurt, what they mostly are, which way they go — and the fights as pulses: where
 * shots and hits came thick in the last moments, so a fight reads from the whole map's height. The client's alone,
 * made afresh each frame from what the port read.
 */
import type { CmdUnit, UnitRole } from "./port";

export interface SquadMark {
  readonly squad: number;
  readonly team: number;
  readonly lane: number;
  x: number;
  y: number;
  /** How many, their mean health (0..1), and how far the farthest is from the middle (m). */
  count: number;
  health: number;
  spread: number;
  /** What most of them are (the icon), and the way they face on average (rad). */
  role: UnitRole;
  heading: number;
}

const ROLES: readonly UnitRole[] = ["infantry", "vehicle", "air", "support"];

/** Gather `units` by squad (a squad split across the map by more than `split` m is two marks; crowding squads one: `huddle`). */
export function squadsOf(units: readonly CmdUnit[], split = 14): SquadMark[] {
  const by = new Map<number, CmdUnit[]>();
  for (const u of units) {
    let list = by.get(u.squad);
    if (!list) by.set(u.squad, (list = []));
    list.push(u);
  }
  const out: SquadMark[] = [];
  for (const [squad, list] of by) {
    // (The units of a squad that has strayed: gathered about the first, and the rest about the next one left out.)
    let rest = list;
    while (rest.length > 0) {
      const a = rest[0]!;
      const near = rest.filter((u) => Math.hypot(u.x - a.x, u.y - a.y) <= split);
      rest = rest.filter((u) => Math.hypot(u.x - a.x, u.y - a.y) > split);
      out.push(markOf(squad, near));
    }
  }
  out.sort((a, b) => a.squad - b.squad || a.x - b.x);
  return huddle(out);
}

/** The widest a huddle grows (m). */
const HUDDLE_MOST = 9;

/**
 * One side's squads that crowd together (their rings `gap` m apart or less) are one mark (the playtest: squads
 * gathered at a rally drew dozens of rings over each other): where they are on average, all of them counted, the
 * farthest of them its spread, what most of them are. Merged until no two of a side overlap.
 */
export function huddle(marks: SquadMark[], gap = 2): SquadMark[] {
  const out = marks.slice();
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i]!;
        const b = out[j]!;
        // (By side, as the overlay colours them: one side's squads join, never two sides'.)
        const side = a.team;
        if (b.team !== side) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > a.spread + b.spread + gap) continue;
        // (A column down a lane stays a few rings, not one round the whole of it; squads stood on each other always join.)
        const j2 = joined(a, b);
        if (j2.spread > HUDDLE_MOST && d > gap) continue;
        out[i] = j2;
        out.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return out;
}

function joined(a: SquadMark, b: SquadMark): SquadMark {
  const n = a.count + b.count;
  const x = (a.x * a.count + b.x * b.count) / n;
  const y = (a.y * a.count + b.y * b.count) / n;
  const spread = Math.max(Math.hypot(a.x - x, a.y - y) + a.spread, Math.hypot(b.x - x, b.y - y) + b.spread);
  const big = a.count >= b.count ? a : b;
  const heading = Math.atan2(Math.sin(a.heading) * a.count + Math.sin(b.heading) * b.count, Math.cos(a.heading) * a.count + Math.cos(b.heading) * b.count);
  return { squad: Math.min(a.squad, b.squad), team: a.team, lane: big.lane, x, y, count: n, health: (a.health * a.count + b.health * b.count) / n, spread, role: big.role, heading };
}

function markOf(squad: number, list: readonly CmdUnit[]): SquadMark {
  let x = 0;
  let y = 0;
  let hp = 0;
  let cx = 0;
  let cy = 0;
  const roles = [0, 0, 0, 0];
  for (const u of list) {
    x += u.x;
    y += u.y;
    hp += u.health;
    cx += Math.cos(u.angle);
    cy += Math.sin(u.angle);
    roles[ROLES.indexOf(u.role)]!++;
  }
  const n = list.length;
  x /= n;
  y /= n;
  let spread = 0;
  for (const u of list) spread = Math.max(spread, Math.hypot(u.x - x, u.y - y));
  let best = 0;
  for (let i = 1; i < roles.length; i++) if (roles[i]! > roles[best]!) best = i;
  const first = list[0]!;
  return { squad, team: first.team, lane: first.lane, x, y, count: n, health: hp / n, spread, role: ROLES[best]!, heading: Math.atan2(cy, cx) };
}

/** A fight seen from high up: a spot, how hot it is (0..1, cooling), whose side it mostly is. */
export interface Pulse {
  x: number;
  y: number;
  heat: number;
  /** When it last flared (s, the view's clock): its ring's phase. */
  at: number;
}

/** The fights: each shot or hit warms the pulse it lands in (or starts one), and they cool. */
export class Pulses {
  readonly list: Pulse[] = [];
  /** How near a hit joins a pulse (m), what each adds, how fast they cool (a second), how many are kept. */
  static readonly RULE = { join: 9, add: 0.12, cool: 0.55, most: 48 } as const;

  /** Something happened at (x, y) at time `t`: a shot (`weight` 1) or a death (more). */
  add(x: number, y: number, t: number, weight = 1): void {
    const R = Pulses.RULE;
    let near: Pulse | null = null;
    let best: number = R.join;
    for (const p of this.list) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < best) {
        best = d;
        near = p;
      }
    }
    if (near) {
      // (A pulse drifts toward where its fight is now.)
      near.x += (x - near.x) * 0.08;
      near.y += (y - near.y) * 0.08;
      near.heat = Math.min(1, near.heat + R.add * weight);
      if (t - near.at > 1.1) near.at = t;
      return;
    }
    if (this.list.length >= R.most) {
      let coolest = 0;
      for (let i = 1; i < this.list.length; i++) if (this.list[i]!.heat < this.list[coolest]!.heat) coolest = i;
      this.list.splice(coolest, 1);
    }
    this.list.push({ x, y, heat: Math.min(1, R.add * weight * 2), at: t });
  }

  /** `dt` s on: every pulse cools, the cold ones go. */
  update(dt: number): void {
    const k = Math.exp(-Pulses.RULE.cool * Math.max(0, dt));
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]!;
      p.heat *= k;
      if (p.heat < 0.03) this.list.splice(i, 1);
    }
  }

  clear(): void {
    this.list.length = 0;
  }
}

/** The point `share` (0..1) of the way along a flat path [x0, y0, x1, y1 …], by length. */
export function alongPath(path: readonly number[], share: number, out: { x: number; y: number; angle: number }): { x: number; y: number; angle: number } {
  const n = path.length >> 1;
  if (n === 0) {
    out.x = out.y = out.angle = 0;
    return out;
  }
  if (n === 1) {
    out.x = path[0]!;
    out.y = path[1]!;
    out.angle = 0;
    return out;
  }
  let total = 0;
  for (let i = 1; i < n; i++) total += Math.hypot(path[i * 2]! - path[i * 2 - 2]!, path[i * 2 + 1]! - path[i * 2 - 1]!);
  let left = Math.min(1, Math.max(0, share)) * total;
  for (let i = 1; i < n; i++) {
    const ax = path[i * 2 - 2]!;
    const ay = path[i * 2 - 1]!;
    const bx = path[i * 2]!;
    const by = path[i * 2 + 1]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (left <= len || i === n - 1) {
      const t = len > 0 ? Math.min(1, left / len) : 0;
      out.x = ax + (bx - ax) * t;
      out.y = ay + (by - ay) * t;
      out.angle = Math.atan2(by - ay, bx - ax);
      return out;
    }
    left -= len;
  }
  return out;
}

/** The share (0..1) of the way along `path` of its point nearest (x, y), and how far that is (m). */
export function nearestShare(path: readonly number[], x: number, y: number): { share: number; dist: number } {
  const n = path.length >> 1;
  if (n < 2) return { share: 0, dist: n === 1 ? Math.hypot(path[0]! - x, path[1]! - y) : Infinity };
  let total = 0;
  let best = Infinity;
  let at = 0;
  for (let i = 1; i < n; i++) {
    const ax = path[i * 2 - 2]!;
    const ay = path[i * 2 - 1]!;
    const dx = path[i * 2]! - ax;
    const dy = path[i * 2 + 1]! - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
    const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
    const len = Math.sqrt(len2);
    if (d < best) {
      best = d;
      at = total + len * t;
    }
    total += len;
  }
  return { share: total > 0 ? at / total : 0, dist: best };
}
