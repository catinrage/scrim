/**
 * Whose body a player knows, and what of it (docs/plan principle 6; M7): the soldiers' half of the interest filter.
 *
 * A player knows a soldier's body (`bodyGroups`: which field groups of it, 0 for none) when it is:
 * - **its own**: everything but the server's;
 * - **a friend's** (sim/teams/teams.ts `friendly`): its presence and what its side shares;
 * - **seen** — by the player's own eyes (sim/perception/player.ts), or, where its team shares what its members see,
 *   by its team (sim/team-sight.ts: the radar's sightings): its presence;
 * - **heard**: one that makes a sound all along (`bodyHum`: a barrel spinning, an engine idling, fuel pouring, hands
 *   at work, a body burning) within the player's hearing — its presence, so that it can sound; the client's own fog
 *   keeps it undrawn.
 * Anyone else is a row of the roster (sim/interest/roster.ts) and nothing more.
 *
 * A known soldier is sent whole (`bodyCopy`): every field of a `Soldier` there, those of its groups as they are and
 * the rest as a soldier at rest has them — never the truth —, so nothing on a client reads a hole.
 */
import { ITEMS } from "../content";
import type { SimRead } from "../context";
import { CARRIED_FIELDS, GROUPS, ITEM_GROUPS, shows, SOLDIER_GROUPS, type FieldGroup } from "../field-groups";
import { held, newItem, type ItemInstance } from "../items/inventory";
import { hearsAt } from "../perception/hearing";
import { viewSeesSoldier, type PlayerView } from "../perception/player";
import { clonePlain } from "../snapshot";
import { createSoldier, type Soldier } from "../state";
import { sightingOf } from "../team-sight";
import { friendly } from "../teams/teams";
import type { Ear } from "./knowledge";

const ONLOOKER = GROUPS.public | GROUPS.presence;
const SIDE = ONLOOKER | GROUPS.team;
const OWN = SIDE | GROUPS.owner;
/** Beside the groups `bodyGroups` answers: the body is known by ear alone (no field group's bit). */
export const BY_EAR = 1 << 16;

/** How far the sounds a body makes all along carry (m): the audio's own reaches (src/audio/*-loops.ts, status-sounds, work-sounds). */
export const BODY_HUM = { spin: 130, stream: 80, work: 34, status: 28 } as const;
/** A stream's sound holds this long after its last pulse (s). */
const POURING = 0.25;

/** How far the sound soldier `s` makes all along carries now (m, in the open; 0: it makes none). */
export function bodyHum(s: Readonly<Soldier>): number {
  if (!s.alive) return 0;
  let reach = 0;
  const it = held(s);
  const def = it ? ITEMS.find(it.def) : undefined;
  if (it && def) {
    // A barrel that spins, an engine that idles on its fuel.
    if (def.spin && (it.spin > 0 || (def.spin.fuel === true && it.mag > 0))) reach = BODY_HUM.spin;
    if (def.fire?.kind === "stream" && s.sinceShot < POURING) reach = Math.max(reach, BODY_HUM.stream);
  }
  if (s.busy) reach = Math.max(reach, BODY_HUM.work);
  for (const inst of s.status) {
    if (inst.amount > 0) {
      reach = Math.max(reach, BODY_HUM.status);
      break;
    }
  }
  return reach;
}

/**
 * The field groups the view gets of soldier `s` (0: it does not know its body), with BY_EAR when it knows it by ear
 * alone. `ear`: where the player hears from (null: nowhere).
 */
export function bodyGroups(ctx: SimRead, view: Readonly<PlayerView>, ear: Readonly<Ear> | null, s: Readonly<Soldier>): number {
  if (view.id < 0) return OWN;
  if (s.id === view.id) return OWN;
  const st = ctx.state;
  if (friendly(st, view, s)) return SIDE;
  if (view.all) return ONLOOKER;
  if (view.shares && sightingOf(st, view.team, s.id)?.seen === true) return ONLOOKER;
  if (viewSeesSoldier(ctx, view, s)) return ONLOOKER;
  if (ear && !s.hidden) {
    const reach = bodyHum(s);
    if (reach > 0 && hearsAt(ctx, ear.x, ear.y, { x: s.x, y: s.y, reach }, ear.share) > 0) return ONLOOKER | BY_EAR;
  }
  return 0;
}

/** A soldier's field as a copy makes it: its group's bit, what a soldier at rest has in it, whether that is a list. */
interface Field {
  readonly key: string;
  readonly bit: number;
  readonly rest: unknown;
  readonly list: boolean;
}

let fields: Field[] | null = null;
/** Every field of a soldier, in the order a soldier is made with them: what `bodyCopy` writes, one by one. */
function soldierFields(): Field[] {
  if (fields) return fields;
  const rest = createSoldier(0, { name: "", team: 0, x: 0, y: 0 }, { nextItemUid: 1 }, []) as unknown as Record<string, unknown>;
  const groups = SOLDIER_GROUPS as Readonly<Record<string, FieldGroup>>;
  fields = Object.keys(rest).map((key) => ({ key, bit: GROUPS[groups[key] ?? "server"], rest: rest[key], list: Array.isArray(rest[key]) }));
  return fields;
}

const fresh = new Map<string, ItemInstance>();
/** An item of `def` as it is made, or null for a definition this build does not have. */
function freshItem(def: string): ItemInstance | null {
  let it = fresh.get(def);
  if (!it) {
    if (!ITEMS.has(def)) return null;
    it = newItem({ nextItemUid: 0 }, def);
    fresh.set(def, it);
  }
  return it;
}

const ITEM_BITS = Object.entries(ITEM_GROUPS).map(([key, group]) => ({ key, bit: GROUPS[group] }));

/**
 * Item `it` of soldier `s` as `groups` may know it, whole: to its owner as it is (but the server's own); to anyone
 * else what it is, how it is set if it shows (in hand, worn), and the rest as an item of its kind is made.
 */
function itemCopy(s: Readonly<Soldier>, it: Readonly<ItemInstance>, groups: number): ItemInstance {
  const src = it as unknown as Record<string, unknown>;
  const own = (groups & GROUPS.owner) !== 0;
  const base = own ? null : (freshItem(it.def) as unknown as Record<string, unknown> | null);
  const shown = own || shows(s, it);
  const out: Record<string, unknown> = {};
  for (const f of ITEM_BITS) {
    const key = f.key;
    if (!(key in src) && !(base && key in base)) continue;
    const told = (groups & f.bit) !== 0 && (shown || CARRIED_FIELDS.includes(key as keyof ItemInstance));
    if (told) out[key] = src[key];
    else if (base && key in base) out[key] = base[key];
  }
  return out as unknown as ItemInstance;
}

/**
 * Soldier `s` as `groups` may know it, whole: the fields of those groups as they are, every other field as a soldier
 * at rest has it. A copy that shares nothing with the state.
 */
export function bodyCopy(s: Readonly<Soldier>, groups: number): Soldier {
  const src = s as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const f of soldierFields()) {
    if ((groups & f.bit) === 0) out[f.key] = f.list ? (f.rest as unknown[]).slice() : f.rest;
    else if (f.key === "items") out.items = s.items.map((it) => itemCopy(s, it, groups));
    else {
      const v = src[f.key];
      out[f.key] = v !== null && typeof v === "object" ? clonePlain(v) : v;
    }
  }
  return out as unknown as Soldier;
}
