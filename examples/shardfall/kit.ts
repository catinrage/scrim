/**
 * A hero's kit at work: casting (charges, cooldowns, the ultimate's points), what items and buffs make of a player's
 * tuning, shields, weapons lent for an ultimate's while, and the four ability keys. Each hero's casts are its own
 * (heroes-*.ts): a cast answers whether it went off, and only then is it spent.
 */
import { after, audio, input, match, timer, type Json, type Player } from "scrim";
import { heroById, shopItemById, type HeroDef, type ShopEffect } from "./catalogue";
import { cheat, heroOf, kitOf, live, memOf, now, saveKit, saveMem, type Kit } from "./state";

/** What a cast is given: its hero, and its holder's ability power and durations (× 1 and up, from items). */
export interface Cast {
  readonly hero: HeroDef;
  readonly power: number;
  readonly duration: number;
}
export type CastFn = (p: Player, c: Cast) => boolean;
const casts = new Map<string, readonly [CastFn, CastFn, CastFn, CastFn]>();
export const defineKit = (hero: string, fns: readonly [CastFn, CastFn, CastFn, CastFn]): void => void casts.set(hero, fns);

/**
 * A hero's innate: what it does when its holder lands a blow (`hit`: gun or ability) or a kill, every quarter second
 * (`tick`), and to a blow it deals or takes (`dealt`, `taken`: a multiplier; in a hook, so it reads and never writes).
 */
export interface Innate {
  hit?(p: Player, target: Player, damage: number, source: string): void;
  kill?(p: Player, victim: Player): void;
  tick?(p: Player): void;
  taken?(p: Player, damageType: string): number;
  /** Statuses that do not take on its holder. */
  immune?: readonly string[];
  /** A new round begins. */
  round?(p: Player): void;
}
const innates = new Map<string, Innate>();
export const defineInnate = (hero: string, i: Innate): void => void innates.set(hero, i);
export const innateOf = (p: Player): Innate | undefined => innates.get(kitOf(p).hero);

type PulseFn = (i: number, arg: Json) => void;
const pulses = new Map<string, PulseFn>();
timer("sf:pulse", (raw) => {
  const [round, key, i, times, dt, arg] = raw as [number, string, number, number, number, Json];
  if (match.round !== round || !live()) return;
  pulses.get(key)?.(i, arg);
  if (i + 1 < times) after(dt, "sf:pulse", [round, key, i + 1, times, dt, arg]);
});
/** Register a named pulse callback (survives snapshot/load and replay seek). */
export const definePulse = (key: string, fn: PulseFn): void => void pulses.set(key, fn);
/** Call registered pulse `key` `times` times, `every` s apart, the first now (ending with its round). */
export function pulse(key: string, times: number, every: number, arg: Json = null): void {
  if (times <= 0 || !live()) return;
  const round = match.round;
  pulses.get(key)?.(0, arg);
  if (times > 1) after(every, "sf:pulse", [round, key, 1, times, every, arg]);
}

/** The sum of an effect over a kit's items (multipliers multiply). */
export function itemSum(k: Kit, field: keyof ShopEffect): number {
  let n = 0;
  for (const id of k.items) { const v = shopItemById(id)?.effect[field]; if (typeof v === "number") n += v; }
  return n;
}
export function itemProduct(k: Kit, field: keyof ShopEffect): number {
  let n = 1;
  for (const id of k.items) { const v = shopItemById(id)?.effect[field]; if (typeof v === "number") n *= v; }
  return n;
}
export const hasEffect = (k: Kit, field: keyof ShopEffect): boolean => k.items.some((id) => shopItemById(id)?.effect[field] !== undefined);
export const castOf = (p: Player): Cast | null => {
  const k = kitOf(p), hero = heroById(k.hero);
  return hero ? { hero, power: 1 + itemSum(k, "power"), duration: 1 + itemSum(k, "duration") } : null;
};
/** The share of a cooldown that is left after its holder's haste (never below 40%). */
export const haste = (k: Kit): number => Math.max(0.4, 1 - itemSum(k, "haste"));
export const ultCost = (k: Kit): number => {
  const hero = heroById(k.hero);
  return Math.max(4, (hero?.abilities[3].cooldown ?? 8) - (hasEffect(k, "overflow") ? 1 : 0));
};

/**
 * Cast slot `slot` (0 Q, 1 E, 2 F, 3 X) of `p`'s hero, if it may: a live round, alive, a charge (or the points) in hand
 * (`free`: the operator's — none spent).
 */
export function cast(p: Player, slot: number, free = false): void {
  const k = kitOf(p), fns = casts.get(k.hero), c = castOf(p);
  if (!live() || !p.alive || !fns || !c) return;
  // Free (the operator's), or the demo without cooldowns: the cast spends nothing.
  if (free || cheat(p, "nocd")) { fns[slot]?.(p, c); return; }
  if (slot < 3 ? k.charges[slot]! <= 0 : k.ult < k.cost) {
    audio.play("dryfire", { x: p.x, y: p.y, to: p.id, volume: 0.5 });
    return;
  }
  if (!fns[slot]!(p, c)) return;
  const k2 = kitOf(p);
  if (slot < 3) {
    k2.charges[slot]!--;
    if (k2.ready[slot] === 0) k2.ready[slot] = now() + c.hero.abilities[slot]!.cooldown * haste(k2);
  } else k2.ult = Math.max(0, k2.ult - k2.cost);
  if (hasEffect(k2, "unbroken")) statusless(p);
  saveKit(p, k2);
}

/** Charges come back: each slot's next one when its time comes. Run every quarter second. */
export function recharge(p: Player): void {
  const k = kitOf(p), hero = heroById(k.hero);
  if (!hero) return;
  let changed = false;
  for (let i = 0; i < 3; i++) {
    const most = hero.abilities[i]!.charges ?? 1;
    if (k.ready[i]! > 0 && now() >= k.ready[i]!) {
      k.charges[i] = Math.min(most, k.charges[i]! + 1);
      k.ready[i] = k.charges[i]! < most ? now() + hero.abilities[i]!.cooldown * haste(k) : 0;
      changed = true;
    }
  }
  if (changed) saveKit(p, k);
}
/** Give back one charge of slot `slot` now (Vex's Afterimage). */
export function refund(p: Player, slot: number): void {
  const k = kitOf(p), most = heroOf(p)?.abilities[slot]?.charges ?? 1;
  if (k.charges[slot]! >= most) return;
  k.charges[slot]!++;
  if (k.charges[slot]! >= most) k.ready[slot] = 0;
  saveKit(p, k);
}
/** A new round: every ability ready (a charged one with one charge, all of them with Overflow), the ultimate's cost. */
export function rearm(p: Player): void {
  const k = kitOf(p), hero = heroById(k.hero);
  if (!hero) return;
  const full = hasEffect(k, "overflow");
  for (let i = 0; i < 3; i++) {
    const most = hero.abilities[i]!.charges ?? 1;
    k.charges[i] = full ? most : 1;
    k.ready[i] = k.charges[i]! < most ? now() + hero.abilities[i]!.cooldown * haste(k) : 0;
  }
  k.cost = ultCost(k);
  saveKit(p, k);
}
export function addUlt(p: Player, points: number): void {
  const k = kitOf(p);
  if (!k.hero) return;
  k.ult = Math.min(k.cost + 2, k.ult + points);
  saveKit(p, k);
}

// ------------------------------------------------------------------ tuning: items and buffs

/** `p`'s tuning from its hero, its items and its buffs now. */
export function retune(p: Player): void {
  const k = kitOf(p), hero = heroById(k.hero), m = memOf(p);
  if (!hero) return;
  let speed = itemProduct(k, "speed"), fireRate = itemProduct(k, "fireRate"), reload = itemProduct(k, "reload");
  for (const b of Object.values(m.buffs)) { speed *= b.speed ?? 1; fireRate *= b.fireRate ?? 1; reload *= b.reload ?? 1; }
  p.tune({ hpMax: hero.hp + itemSum(k, "health"), speed, fireRate, reload, accuracy: itemProduct(k, "accuracy"), taken: itemProduct(k, "taken") });
}
/** A buff on `p` for `seconds`: its speed, fire rate and reload × these. */
export function buff(p: Player, name: string, seconds: number, b: { speed?: number; fireRate?: number; reload?: number }): void {
  const m = memOf(p);
  m.buffs[name] = { until: now() + seconds, ...b };
  saveMem(p, m);
  retune(p);
}
/** Buffs and lent weapons that have run out. Run every quarter second. */
export function expire(p: Player): void {
  const m = memOf(p);
  let changed = false;
  for (const [name, b] of Object.entries(m.buffs)) if (now() >= b.until) { delete m.buffs[name]; changed = true; }
  if (changed) {
    saveMem(p, m);
    retune(p);
  }
  if (m.lent && now() >= m.lent.until) unlend(p);
}
/** Put weapon `item` in `p`'s hands for `seconds` (an ultimate's): taken back after, its gun raised again. */
export function lend(p: Player, item: string, seconds: number): boolean {
  if (memOf(p).lent) unlend(p);
  if (!p.give(item)) return false;
  const m = memOf(p);
  m.lent = { item, until: now() + seconds };
  saveMem(p, m);
  return true;
}
export function unlend(p: Player): void {
  const m = memOf(p);
  if (!m.lent) return;
  const item = m.lent.item;
  while (p.has(item)) p.take(item);
  m.lent = undefined;
  saveMem(p, m);
  const gun = p.items().find((i) => i.item.startsWith("mod-"));
  if (gun && p.alive) p.equip(gun.uid);
}

/** What Unbroken shrugs off, and cleanses on each cast. */
export const BINDS = ["stunned", "dazed", "chilled", "frozen", "snared", "numb", "concussed"];
export function statusless(p: Player): void {
  for (const s of BINDS) p.clearStatus(s);
}

/** A shield on `p`: `points` more (its most: 150). */
export function shield(p: Player, points: number): void {
  const k = kitOf(p);
  k.shield = Math.min(150, Math.max(0, k.shield + points));
  saveKit(p, k);
}

// ------------------------------------------------------------------ the keys

const KEYS = [["ability_q", "Ability: Q", "KeyQ"], ["ability_e", "Ability: E", "KeyE"], ["ability_f", "Ability: F", "KeyF"], ["ultimate", "Ultimate", "KeyX"]] as const;
export function registerKeys(): void {
  KEYS.forEach(([name, label, key], slot) => input.registerAction(name, { label, defaultKey: key, cooldown: 0.2, claim: true, listed: false }, (who) => cast(who, slot)));
}

type LaterFn = (arg: Json) => void;
const laters = new Map<string, LaterFn>();
timer("sf:later", (raw) => {
  const [round, key, arg] = raw as [number, string, Json];
  if (match.round !== round || !live()) return;
  laters.get(key)?.(arg);
});
/** Register a named delayed callback (survives snapshot/load and replay seek). */
export const defineLater = (key: string, fn: LaterFn): void => void laters.set(key, fn);
/** Call registered callback `key` with `arg` in `seconds`, unless the round has ended by then. */
export function later(seconds: number, key: string, arg: Json = null): void {
  after(seconds, "sf:later", [match.round, key, arg]);
}
