/**
 * What every part of Shardfall shares: the phase and its clock, each player's kit (its hero, cooldowns, ultimate,
 * shield, shards and items — the part its HUD reads, shown to its owner), what the script alone keeps of a player
 * (buffs, the last blow, its hits), and the small helpers of space and show the heroes are written with.
 */
import { audio, effects, match, math, player, players, store, tick, world, type EffectId, type Json, type Player, type SoundId, type Vec } from "scrim";
import { heroById, type HeroDef } from "./catalogue";

export const now = (): number => tick() / 64;
/** "select" (the first round's hero pick), "prepare" (shop and plan), "live", "over" (between rounds). */
export type Phase = "select" | "prepare" | "live" | "over";
export const phase = (): Phase => String(store.get("phase") ?? "prepare") as Phase;
export const live = (): boolean => phase() === "live";
export const roster = (): Player[] => players.all().filter((p) => !p.isSummon);

// ------------------------------------------------------------------ the demo (its mode: sim/teams/mode-shardfall.ts)

/** This match is Shardfall's demo: any hero any time, bots on call, the round never over (demo.ts). */
export const demo = match.mode === "shardfall-demo";
/** The demo's switches, as its panel sets them. */
export interface DemoFlags { nocd: boolean; gold: boolean; god: boolean; idle: boolean }
export const demoFlags = (): DemoFlags => ({ nocd: false, gold: false, god: false, idle: false, ...(store.get("demo") as Partial<DemoFlags> | undefined) });
/** A switch of the demo that holds for `p` (the people in it: bots play by the rules). */
export const cheat = (p: Player, flag: keyof DemoFlags): boolean => demo && !p.isBot && demoFlags()[flag];

// ------------------------------------------------------------------ a player's kit (data "kit", its owner's)

export interface Kit {
  hero: string;
  /** Q, E, F: when the next charge comes back (match seconds; 0: it has them all), and the charges it holds. */
  ready: number[];
  charges: number[];
  ult: number;
  cost: number;
  shield: number;
  gold: number;
  items: string[];
}

const blank = (): Kit => ({ hero: "", ready: [0, 0, 0], charges: [0, 0, 0], ult: 0, cost: 8, shield: 0, gold: 0, items: [] });
/** Kits by player, as the script last wrote them (written back to the player's data when they change). */
const kits = new Map<number, Kit>();
const dirty = new Set<number>();

export function kitOf(p: Player): Kit {
  let k = kits.get(p.id);
  if (!k) {
    const saved = p.data.get("kit") as unknown as Kit | undefined;
    k = saved && typeof saved === "object" ? { ...blank(), ...saved } : blank();
    kits.set(p.id, k);
  }
  return k;
}
/** Mark `p`'s kit changed: written to its data at the next `flush` (a hook may not write, a timer may). */
export const touch = (p: Player | number): void => void dirty.add(typeof p === "number" ? p : p.id);
export function flush(): void {
  for (const id of dirty) {
    const p = player(id), k = kits.get(id);
    if (!p || !k) continue;
    p.data.set("kit", k as unknown as Json);
    if (p.data.get("hero") !== k.hero) p.data.set("hero", k.hero);
  }
  dirty.clear();
}
export const heroOf = (p: Player): HeroDef | undefined => heroById(kitOf(p).hero);
export const forget = (): void => { kits.clear(); dirty.clear(); mem.clear(); };

// ------------------------------------------------------------------ what the script alone keeps of a player

export interface Mem {
  /** Timed multipliers on its tuning, by name, each with when it ends (match seconds). */
  buffs: Record<string, { until: number; speed?: number; fireRate?: number; reload?: number }>;
  /** When it last dealt or took a blow (out of combat after 4 s), and stood still since. */
  combat: number;
  still: number;
  lastX: number;
  lastY: number;
  /** Hits it landed, by target (every 4th arcs: Volta's Static, Tesla Rounds). */
  hits: Record<string, number>;
  /** Where it fell this round (Lumen's Dawn). */
  fell?: Vec & { at: number };
  /** A weapon lent for a while (an ultimate's) and when it is taken back. */
  lent?: { item: string; until: number };
  /** Vex's veil, until; standing in fire (Ignis), until. */
  veil: number;
  fire: number;
}
const mem = new Map<number, Mem>();
export function memOf(p: Player | number): Mem {
  const id = typeof p === "number" ? p : p.id;
  let m = mem.get(id);
  if (!m) mem.set(id, (m = { buffs: {}, combat: -99, still: 0, lastX: 0, lastY: 0, hits: {}, veil: 0, fire: 0 }));
  return m;
}

// ------------------------------------------------------------------ space

export const dist = (a: Vec, b: Vec): number => math.hypot(a.x - b.x, a.y - b.y);
/** Foes by the match's relations (a team mode: two sides). */
export const enemies = (p: Player, of: Player): boolean => !p.is(of) && match.enemies(p.team, of.team);
/** On one side: neither foe nor the same player. */
export const mates = (p: Player, of: Player): boolean => !p.is(of) && !match.enemies(p.team, of.team);
/** The living enemies of `p` within `r` m of (x, y), nearest first. */
export const foesNear = (p: Player, x: number, y: number, r: number): Player[] => players.near(x, y, r, { alive: true }).filter((q) => !q.isSummon && enemies(p, q));
export const friendsNear = (p: Player, x: number, y: number, r: number): Player[] => players.near(x, y, r, { alive: true }).filter((q) => !q.isSummon && (q.is(p) || mates(p, q)));
export const sight = (a: Vec, b: Vec): boolean => world.lineOfSight(a.x, a.y, b.x, b.y);
/** Is `q` within `range` m of `p` and `half` radians of its aim? */
export function inCone(p: Player, q: Vec, range: number, half: number): boolean {
  const dx = q.x - p.x, dy = q.y - p.y, d = math.hypot(dx, dy);
  if (d > range) return false;
  if (d < 0.5) return true;
  let a = math.atan2(dy, dx) - p.aim;
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return Math.abs(a) <= half;
}
/** The farthest open point along `p`'s aim, at most `most` m out (short of a wall): where a blink lands. */
export function reach(p: Player, most: number, angle = p.aim): Vec {
  const c = math.cos(angle), s = math.sin(angle);
  const hit = world.raycast({ x: p.x, y: p.y, z: 1 }, { x: p.x + c * most, y: p.y + s * most, z: 1 });
  let d = hit ? Math.max(0, hit.distance - p.radius - 0.15) : most;
  while (d > 0.3 && !world.isWalkable(p.x + c * d, p.y + s * d)) d -= 0.3;
  return d > 0.3 ? { x: p.x + c * d, y: p.y + s * d } : { x: p.x, y: p.y };
}
/** Where `p` aims, no farther than `most` m and short of the first wall: where a targeted ability lands. */
export function target(p: Player, most: number): Vec {
  return reach(p, Math.min(most, Math.max(1, p.aimDist)));
}

// ------------------------------------------------------------------ show

/** An effect at (x, y) in a hero's colour (`color` "#rrggbb"), seen by everyone (or `team`). */
export function fx(id: EffectId, at: Vec, color?: string, o: { scale?: number; to?: Vec; team?: number; z?: number } = {}): void {
  effects.emit(id, { x: at.x, y: at.y, ...(color ? { color } : {}), ...(o.scale === undefined ? {} : { scale: o.scale }),
    ...(o.to ? { tx: o.to.x, ty: o.to.y } : {}), ...(o.team === undefined ? {} : { team: o.team }), ...(o.z === undefined ? {} : { z: o.z }) });
}
export const sfx = (id: SoundId, at: Vec, volume = 1): void => void audio.play(id, { x: at.x, y: at.y, volume });
