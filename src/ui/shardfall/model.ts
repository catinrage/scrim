/**
 * What Shardfall's HUD shows (examples/shardfall: its script shows `sf` to everyone, each player's `hero` to everyone
 * and its `kit` to its owner — sim/scripts/shown.ts), as plain models: the ability bar, the shard, the hero pick and
 * the shop. Pure functions of the state a client is sent; the views (hud.ts, select.ts, shop.ts) print them.
 */
import { HEROES, ROLES, SHOP_COLORS, SHOP_ITEMS, SHOP_SLOTS, heroById, type HeroDef, type HeroRole, type ShopColor } from "../../sim/content/shardfall";
import type { KnownState } from "../../sim/known";
import { rosterOf } from "../../sim/interest/roster";

type Bags = NonNullable<KnownState["scripts"]>["bags"];
type View = { readonly scripts?: { readonly bags: Bags }; readonly soldiers: KnownState["soldiers"]; readonly time: number; readonly roster?: KnownState["roster"] };

/** The game's public word (examples/shardfall/rounds.ts `publish`). */
export interface SfPublic {
  readonly phase: "select" | "prepare" | "live" | "over";
  readonly ends: number;
  readonly round: number;
  readonly result: string;
  readonly shard: { readonly s: "wait" | "warn" | "down" | "taken"; readonly at: number; readonly c0: number; readonly c1: number; readonly who: number; readonly x: number; readonly y: number } | null;
  /** The demo's switches (its mode only: examples/shardfall/demo.ts). */
  readonly demo?: DemoFlags;
}
export interface DemoFlags { readonly nocd: boolean; readonly gold: boolean; readonly god: boolean; readonly idle: boolean }
/** A player's own kit (examples/shardfall/state.ts `Kit`). */
export interface SfKit {
  readonly hero: string;
  readonly ready: readonly number[];
  readonly charges: readonly number[];
  readonly ult: number;
  readonly cost: number;
  readonly shield: number;
  readonly gold: number;
  readonly items: readonly string[];
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nums = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number");

/** The bag of the script that shows `sf` (Shardfall's), or null: none plays. */
function bagOf(v: View): Bags[string] | null {
  for (const bag of Object.values(v.scripts?.bags ?? {})) if (record(bag.data.sf)) return bag;
  return null;
}
export function sfOf(v: View): SfPublic | null {
  const d = bagOf(v)?.data.sf;
  if (!record(d) || typeof d.phase !== "string" || typeof d.ends !== "number" || typeof d.round !== "number") return null;
  return d as unknown as SfPublic;
}
export function kitOf(v: View, id: number): SfKit | null {
  const k = bagOf(v)?.soldiers[String(id)]?.kit;
  if (!record(k) || typeof k.hero !== "string" || !nums(k.ready, 3) || !nums(k.charges, 3) || typeof k.gold !== "number" || !Array.isArray(k.items)) return null;
  return k as unknown as SfKit;
}
/** Each player's hero, by id (what everyone is shown). */
export function heroesOf(v: View): Map<number, string> {
  const out = new Map<number, string>();
  for (const [id, data] of Object.entries(bagOf(v)?.soldiers ?? {})) if (typeof data.hero === "string" && data.hero) out.set(Number(id), data.hero);
  return out;
}

// ------------------------------------------------------------------ the ability bar

export interface AbilityTile {
  readonly key: string;
  readonly name: string;
  readonly icon: string;
  readonly detail: string;
  /** Casts in hand and its most (a charged ability's pips); seconds until the next, and of its whole cooldown. */
  readonly charges: number;
  readonly most: number;
  readonly left: number;
  readonly total: number;
  /** The ultimate: points and cost (its pips). */
  readonly ult?: { readonly points: number; readonly cost: number };
  readonly ready: boolean;
}
export interface BarModel {
  readonly hero: HeroDef;
  readonly tiles: readonly AbilityTile[];
  readonly shield: number;
  readonly gold: number;
  /** It may cast now (a live round). */
  readonly live: boolean;
}
const KEYS = ["Q", "E", "F", "X"];

export function barModel(v: View, id: number): BarModel | null {
  const sf = sfOf(v), k = kitOf(v, id), hero = k && heroById(k.hero);
  if (!sf || !k || !hero) return null;
  const tiles = hero.abilities.map((a, i): AbilityTile => {
    if (i === 3) return { key: KEYS[i]!, name: a.name, icon: a.icon, detail: a.detail, charges: k.ult >= k.cost ? 1 : 0, most: 1, left: 0, total: 0, ult: { points: Math.min(k.ult, k.cost), cost: k.cost }, ready: k.ult >= k.cost };
    const most = a.charges ?? 1, left = k.ready[i]! > 0 ? Math.max(0, k.ready[i]! - v.time) : 0;
    return { key: KEYS[i]!, name: a.name, icon: a.icon, detail: a.detail, charges: k.charges[i]!, most, left, total: a.cooldown, ready: k.charges[i]! > 0 };
  });
  return { hero, tiles, shield: Math.round(k.shield), gold: k.gold, live: sf.phase === "live" };
}

// ------------------------------------------------------------------ the shard

export interface ShardModel {
  /** What the line says, and how it reads. */
  readonly text: string;
  readonly tone: "calm" | "warn" | "ours" | "theirs" | "contested";
  /** Each side's charge (0..1): ours first. */
  readonly ours: number;
  readonly theirs: number;
  /** Seconds to its fall (while it is to come). */
  readonly falls: number | null;
}
export function shardModel(v: View, myTeam: number): ShardModel | null {
  const sf = sfOf(v), s = sf?.shard;
  if (!sf || !s || sf.phase !== "live") return null;
  const ours = myTeam === 1 ? s.c1 : s.c0, theirs = myTeam === 1 ? s.c0 : s.c1;
  if (s.s === "wait" || s.s === "warn") {
    const falls = Math.max(0, s.at - v.time);
    // The demo's shard waits for its call.
    if (falls > 3600) return null;
    return { text: s.s === "warn" ? "The shard is falling" : "The shard falls in", tone: s.s === "warn" ? "warn" : "calm", ours, theirs, falls };
  }
  const tone = s.who === 2 ? "contested" : s.who === myTeam ? "ours" : s.who >= 0 ? "theirs" : "calm";
  const text = tone === "contested" ? "Contested" : tone === "ours" ? "Charging" : tone === "theirs" ? "They are charging" : s.s === "taken" ? "Charged" : "The shard is down";
  return { text, tone, ours, theirs, falls: null };
}

// ------------------------------------------------------------------ the hero pick

export interface HeroCard {
  readonly hero: HeroDef;
  /** Mine; a teammate's (their name); free. */
  readonly state: "mine" | "taken" | "free";
  readonly by: string;
}
export interface SelectModel {
  readonly roles: readonly { readonly id: HeroRole; readonly name: string; readonly detail: string; readonly cards: readonly HeroCard[] }[];
  /** My team: each player's name and hero (none yet: ""). */
  readonly team: readonly { readonly name: string; readonly hero: string; readonly me: boolean }[];
  readonly mine: HeroDef | null;
  readonly left: number;
  /** The pick may be ended now (a game of one person, who has picked: `!skip`). */
  readonly skip: boolean;
}
export function selectModel(v: View, id: number, team: number, names: ReadonlyMap<number, string>): SelectModel | null {
  const sf = sfOf(v);
  if (!sf || sf.phase !== "select") return null;
  const heroes = heroesOf(v);
  const mates = [...names.keys()].filter((sid) => v.soldiers.find((s) => s.id === sid)?.team === team || sid === id);
  const takenBy = new Map<string, string>();
  for (const sid of mates) if (sid !== id && heroes.get(sid)) takenBy.set(heroes.get(sid)!, names.get(sid) ?? "");
  const mine = heroById(heroes.get(id) ?? "") ?? null;
  return {
    roles: ROLES.map((r) => ({ ...r, cards: HEROES.filter((h) => h.role === r.id).map((h): HeroCard => ({ hero: h, state: mine?.id === h.id ? "mine" : takenBy.has(h.id) ? "taken" : "free", by: takenBy.get(h.id) ?? "" })) })),
    team: mates.map((sid) => ({ name: names.get(sid) ?? "", hero: heroes.get(sid) ?? "", me: sid === id })),
    mine,
    left: Math.max(0, sf.ends - v.time),
    skip: sf.demo === undefined && mine !== null && rosterOf(v).every((r) => r.isBot || r.id === id),
  };
}

// ------------------------------------------------------------------ the shop

export interface ShopRow {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
  readonly icon: string;
  readonly tier: number;
  readonly price: number;
  /** Owned; it may be bought; why not (too dear, no slot). */
  readonly owned: boolean;
  readonly can: boolean;
  readonly why: string;
}
export interface ShopModel {
  readonly columns: readonly { readonly id: ShopColor; readonly name: string; readonly color: string; readonly detail: string; readonly rows: readonly ShopRow[] }[];
  readonly gold: number;
  readonly slots: readonly (string | null)[];
  /** The shop is open (a round being prepared). */
  readonly open: boolean;
  readonly left: number;
}
export function shopModel(v: View, id: number): ShopModel | null {
  const sf = sfOf(v), k = kitOf(v, id);
  if (!sf || !k || !k.hero) return null;
  const open = sf.demo !== undefined || sf.phase === "select" || sf.phase === "prepare";
  const full = k.items.length >= SHOP_SLOTS;
  return {
    columns: SHOP_COLORS.map((c) => ({ ...c, rows: SHOP_ITEMS.filter((i) => i.color === c.id).map((i): ShopRow => {
      const owned = k.items.includes(i.id);
      const why = owned ? "Owned" : full ? "No free slot" : k.gold < i.price ? "Not enough" : "";
      return { id: i.id, name: i.name, detail: i.detail, icon: i.icon, tier: i.tier, price: i.price, owned, can: open && why === "", why };
    }) })),
    gold: k.gold,
    slots: Array.from({ length: SHOP_SLOTS }, (_, n) => k.items[n] ?? null),
    open,
    left: Math.max(0, sf.ends - v.time),
  };
}
