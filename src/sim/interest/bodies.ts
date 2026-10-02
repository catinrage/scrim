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
import { GROUPS, projectSoldier } from "../field-groups";
import { held, newItem, type ItemInstance } from "../items/inventory";
import { hearsAt } from "../perception/hearing";
import { viewSeesSoldier, type PlayerView } from "../perception/player";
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

let atRest: Record<string, unknown> | null = null;
let lists: string[] = [];
/** A soldier at rest, carrying nothing: what the fields a player may not know are sent as (`lists`: its fields that are lists). */
function rest(): Record<string, unknown> {
  if (!atRest) {
    atRest = createSoldier(0, { name: "", team: 0, x: 0, y: 0 }, { nextItemUid: 1 }, []) as unknown as Record<string, unknown>;
    lists = Object.keys(atRest).filter((k) => Array.isArray(atRest![k]));
  }
  return atRest;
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

/** `part` of an item, whole: what it leaves out as an item of its kind is made. */
function wholeItem(part: Partial<ItemInstance>): ItemInstance {
  const base = typeof part.def === "string" ? freshItem(part.def) : null;
  return base ? { ...base, ...part } : (part as ItemInstance);
}

/**
 * Soldier `s` as `groups` may know it, whole: the fields of those groups as they are, every other field as a soldier
 * at rest has it. A copy that shares nothing with the state.
 */
export function bodyCopy(s: Readonly<Soldier>, groups: number): Soldier {
  const part = projectSoldier(s, groups) as Record<string, unknown>;
  const base = rest();
  const out = { ...base };
  // (The lists a soldier at rest has are its own: a copy gets its own.)
  for (const k of lists) out[k] = (base[k] as unknown[]).slice();
  for (const k in part) out[k] = part[k];
  if ((groups & GROUPS.owner) === 0 && Array.isArray(part.items)) out.items = (part.items as Partial<ItemInstance>[]).map(wholeItem);
  return out as unknown as Soldier;
}
