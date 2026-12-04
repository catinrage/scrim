/**
 * Whose body a player knows, and what of it (docs/plan principle 6; M7): the soldiers' half of the interest filter.
 *
 * A player knows a soldier's body (`bodyGroups`: which field groups of it, 0 for none) when it is:
 * - **its own**: everything but the server's;
 * - **a friend's** (sim/teams/teams.ts `friendly`): its presence and what its side shares;
 * - **seen** — by the player's own eyes (sim/perception/player.ts), or, where its team shares what its members see,
 *   by its team (sim/team-sight.ts: the radar's sightings): its presence;
 * - **heard**: one that makes a sound all along (`bodyHum`: a barrel spinning, an engine idling, fuel pouring, hands
 *   at work, a body burning or coughing) within the player's earshot (sim/interest/ear.ts) — so that it can sound;
 *   the client's own fog keeps it undrawn;
 * - known by **its light** (`lightShows`): one whose flashlight's beam falls on the player's screen, or who carries
 *   a light (a spirit's glow) that does — so that the light can be drawn. The client has always let a hidden body's
 *   light spill — an enemy's beam sweeping a wall is seen before the enemy is —, and the fog of war only dims the
 *   ground the eye does not see: a torch's pool behind a wall shows through it, dimly, today. So a light is judged by
 *   the screen (`LIGHT.through`), not by the eye's line: what a player sees stays as it is.
 * Anyone else is a row of the roster (sim/interest/roster.ts) and nothing more.
 *
 * A known soldier is sent whole (`bodyCopy`): every field of a `Soldier` there, those of its groups as they are and
 * the rest as a soldier at rest has them — never the truth —, so nothing on a client reads a hole. A body the player's
 * own eyes do not see (M8b hardening: `knownCopy`) is sent with what that knowledge gives, and no more — its public
 * fields, and:
 * - **by team sight** (the radar's: CS shares spotted enemies on it): where it is and which way it faces;
 * - **by its light**: the light — where it stands, which way its beam points, how low its lamp is, that it is on, the
 *   lamp it throws it from (by its kind), the statuses that glow —,
 *   not the body: no health, nothing in its hands;
 * - **by ear**: an approximate place (`EAR_GRID`) and what it is heard making — the work in its hands, the statuses
 *   that sound, the barrel that spins in them —: no aim, no health, nothing else it holds.
 * Known more than one way, it is sent what each gives, at the best place any gives.
 */
import * as smath from "../../core/smath";
import { ITEMS, STATUSES } from "../content";
import type { SimWhole } from "../context";
import { lampBeam, lampBeam0, shiningLamp } from "../lamp";
import { CARRIED_FIELDS, GROUPS, ITEM_GROUPS, shows, SOLDIER_GROUPS, type FieldGroup } from "../field-groups";
import { held, newItem, type ItemInstance } from "../items/inventory";
import { clearLine } from "../los";
import { nobodys, viewHolds, viewSeesPoint, viewSeesSoldier, type PlayerView } from "../perception/player";
import { clonePlain } from "../snapshot";
import { createSoldier, type Soldier } from "../state";
import { sightingOf } from "../team-sight";
import { friendly } from "../teams/teams";
import { hums, type Ear } from "./ear";

const ONLOOKER = GROUPS.public | GROUPS.presence;
const SIDE = ONLOOKER | GROUPS.team;
const OWN = SIDE | GROUPS.owner;
/** Beside the groups `bodyGroups` answers: how the body is known when the player's own eyes do not see it (no field group's bit). */
export const BY_EAR = 1 << 16;
export const BY_LIGHT = 1 << 17;
// appended (M8b hardening)
export const BY_TEAM = 1 << 18;
/**
 * The player's own eyes saw the body within the last LATELY_TICKS — as long as a body takes to fade out of a client's
 * picture (client/systems/soldiers.ts SEEN_RATE) —: it is sent as it was while seen, so that it fades out as it stood
 * (its hands, its stance, its place: sim/interest/state-for.ts `lately`), and what happens on it is not seen.
 */
export const LATELY = 1 << 19;
export const LATELY_TICKS = 20;
/** Known, and not by the player's own eyes now: what happens on such a body is not seen with it, and — but LATELY — it is sent trimmed (`knownCopy`). */
export const UNSEEN = BY_EAR | BY_LIGHT | BY_TEAM | LATELY;
/** The grid a body known by ear alone is placed on (m): where it is heard from, not where it stands. */
export const EAR_GRID = 2;

/**
 * How far the sounds a body makes all along carry (m): the audio's own reaches (src/audio/*-loops.ts, work-sounds).
 * A status that sounds on its bearer says how far itself (`StatusDef.heard`).
 */
export const BODY_HUM = { spin: 130, stream: 80, work: 34 } as const;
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
  for (const inst of s.status) if (inst.amount > 0) reach = Math.max(reach, STATUSES.find(inst.id)?.heard ?? 0);
  return reach;
}

/**
 * How a flashlight's beam is judged (sim/lamp.ts: from the lamp on its shoulder, its reach and its cone): along its
 * axis and either side of it — out to where its soft edge still lights a body (0.45 rad) —, a point of the floor every
 * `step` m out to its reach or the first wall — and, at the wall, the face it lights.
 */
const BEAM = { rays: [0, -0.25, 0.25, -0.45, 0.45], step: 2, floor: 0.1, face: 1 } as const;
/** The beam judged (reused). */
const beam = lampBeam0();
/**
 * How a light is known (a body's here, a thing's in sim/interest/kinds.ts). `through` is false so a light only reveals
 * a hidden bearer/source when its beam or glow actually reaches a floor or wall face visible to the viewer's eyes —
 * never through unbroken solid walls.
 */
export const LIGHT = { through: false } as const;

/** The view has the point (x, y), `z` up, lit before it: on its screen (`LIGHT.through`), or in its eyes' line. */
export const litBefore = (ctx: SimWhole, view: Readonly<PlayerView>, x: number, y: number, z: number): boolean => (LIGHT.through ? viewHolds(view, x, y) : viewSeesPoint(ctx, view, x, y, z));
/** A light carried over a head is judged on the floor round its bearer: this many points at its rim and half way. */
const GLOW = { points: 6, rings: [0.5, 0.95] } as const;

/** The light soldier `s` carries by its statuses (m; 0: none): `StatusDef.light`. */
function statusLight(s: Readonly<Soldier>): number {
  let r = 0;
  for (const inst of s.status) if (inst.amount > 0) r = Math.max(r, STATUSES.find(inst.id)?.light ?? 0);
  return r;
}

/**
 * The view has living soldier `s`'s light before it: where its flashlight's beam falls, on the floor or on a wall, or
 * the light it carries round it. (Its own lines are traced for the beam — a beam stops at the first wall —, not for
 * a glow.)
 */
export function lightShows(ctx: SimWhole, view: Readonly<PlayerView>, s: Readonly<Soldier>): boolean {
  if (!s.alive || s.hidden || view.blind) return false;
  const glow = statusLight(s);
  if (glow > 0 && viewHolds(view, s.x, s.y, glow)) {
    if (LIGHT.through) return true;
    for (const share of GLOW.rings) {
      for (let i = 0; i < GLOW.points; i++) {
        const a = (i / GLOW.points) * Math.PI * 2 + share;
        const px = s.x + smath.cos(a) * glow * share;
        const py = s.y + smath.sin(a) * glow * share;
        if (clearLine(ctx.map, s.x, s.y, 1, px, py, BEAM.floor) && viewSeesPoint(ctx, view, px, py, BEAM.floor)) return true;
      }
    }
  }
  const lamp = shiningLamp(s);
  if (!lamp) return false;
  lampBeam(s, lamp, beam, ctx.map);
  const range = beam.range;
  if (!viewHolds(view, beam.x, beam.y, range)) return false;
  // (Where it stands is lit too: the torch's own spill at its feet.)
  if (LIGHT.through && viewHolds(view, s.x, s.y)) return true;
  for (const off of BEAM.rays) {
    const ux = smath.cos(s.aim + off);
    const uy = smath.sin(s.aim + off);
    for (let d = BEAM.step; d <= range; d += BEAM.step) {
      const px = beam.x + ux * d;
      const py = beam.y + uy * d;
      if (!clearLine(ctx.map, beam.x, beam.y, beam.z, px, py, BEAM.floor)) {
        // The beam ends here: what it lights is the face of what stopped it, seen from the beam's side.
        const back = d - BEAM.step * 0.5;
        const hx = beam.x + ux * back;
        const hy = beam.y + uy * back;
        if (clearLine(ctx.map, beam.x, beam.y, beam.z, hx, hy, BEAM.face) && litBefore(ctx, view, hx, hy, BEAM.face)) return true;
        break;
      }
      if (litBefore(ctx, view, px, py, BEAM.floor)) return true;
    }
  }
  return false;
}

/**
 * The field groups the view gets of soldier `s` (0: it does not know its body), with BY_EAR when it knows it by ear
 * alone and BY_LIGHT when by its light alone. `ear`: where the player hears from (null: nowhere).
 */
export function bodyGroups(ctx: SimWhole, view: Readonly<PlayerView>, ear: Readonly<Ear> | null, s: Readonly<Soldier>): number {
  // (Nobody's view — a spectator's — holds everything but the server's own; one who watches with a side knows a friend's as a friend does.)
  if (nobodys(view)) return OWN;
  if (s.id === view.id) return OWN;
  const st = ctx.state;
  if (friendly(st, view, s)) return SIDE;
  if (view.all) return ONLOOKER;
  if (viewSeesSoldier(ctx, view, s)) return ONLOOKER;
  // Not by its own eyes: every way it is known, each giving what it gives (`knownCopy`).
  let how = 0;
  if (view.shares && sightingOf(st, view.team, s.id)?.seen === true) how |= BY_TEAM;
  if (ear && !s.hidden && hums(ear, s.x, s.y, bodyHum(s))) how |= BY_EAR;
  if (lightShows(ctx, view, s)) how |= BY_LIGHT;
  return how === 0 ? 0 : ONLOOKER | how;
}

/** How a soldier is copied for one set of groups: everything at rest, then the fields of those groups written over it. */
interface Plan {
  /** A soldier at rest (its lists frozen: every copy's hidden lists are these). */
  readonly rest: Readonly<Record<string, unknown>>;
  /** The fields of the groups that are never objects (a number, a string, a boolean at rest): taken as they are. */
  readonly flat: readonly string[];
  /** Those that may be (a list, or null at rest): copied. */
  readonly deep: readonly string[];
  /** Its items are among them. */
  readonly items: boolean;
}

let atRest: Readonly<Record<string, unknown>> | null = null;
/** A soldier at rest: what every field a player may not know is sent as. Its lists are frozen (they are shared by every copy). */
function restSoldier(): Readonly<Record<string, unknown>> {
  if (atRest) return atRest;
  const rest = createSoldier(0, { name: "", team: 0, x: 0, y: 0 }, { nextItemUid: 1 }, []) as unknown as Record<string, unknown>;
  for (const key in rest) if (Array.isArray(rest[key])) Object.freeze(rest[key]);
  return (atRest = Object.freeze(rest));
}

const plans = new Map<number, Plan>();
const TOLD = GROUPS.public | GROUPS.presence | GROUPS.team | GROUPS.owner | GROUPS.server;

/** The plan for `groups` (made once for each set asked for). */
function planOf(groups: number): Plan {
  let plan = plans.get(groups);
  if (plan) return plan;
  const rest = restSoldier();
  const table = SOLDIER_GROUPS as Readonly<Record<string, FieldGroup>>;
  const flat: string[] = [];
  const deep: string[] = [];
  let items = false;
  for (const key in rest) {
    if ((groups & GROUPS[table[key] ?? "server"]) === 0) continue;
    if (key === "items") items = true;
    else if (rest[key] !== null && typeof rest[key] !== "object") flat.push(key);
    else deep.push(key);
  }
  plan = { rest, flat, deep, items };
  plans.set(groups, plan);
  return plan;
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

/** An item's fields by who may know them: its owner's (all but the server's own), and what shows of it in hand or worn. */
const ITEM_KEYS = {
  own: Object.keys(ITEM_GROUPS).filter((key) => ITEM_GROUPS[key as keyof typeof ITEM_GROUPS] !== "server"),
  shown: Object.keys(ITEM_GROUPS).filter((key) => (GROUPS[ITEM_GROUPS[key as keyof typeof ITEM_GROUPS]] & (GROUPS.public | GROUPS.presence)) !== 0),
  carried: CARRIED_FIELDS as readonly string[],
} as const;

/**
 * Item `it` of soldier `s` as `groups` may know it, whole: to its owner as it is (but the server's own); to anyone
 * else what it is, how it is set if it shows (in hand, worn), and the rest as an item of its kind is made.
 */
function itemCopy(s: Readonly<Soldier>, it: Readonly<ItemInstance>, groups: number): ItemInstance {
  const src = it as unknown as Record<string, unknown>;
  const own = (groups & GROUPS.owner) !== 0;
  // (An item's fields are numbers, strings and booleans, but the server's own: nothing in them is shared.)
  const out: Record<string, unknown> = own ? {} : { ...(freshItem(it.def) as unknown as Record<string, unknown> | null) };
  const keys = own ? ITEM_KEYS.own : shows(s, it) ? ITEM_KEYS.shown : ITEM_KEYS.carried;
  for (const key of keys) if (key in src) out[key] = src[key];
  return out as unknown as ItemInstance;
}

/**
 * Soldier `s` as `groups` may know it, whole: the fields of those groups as they are, every other field as a soldier
 * at rest has it. A copy that shares nothing with the state (its hidden lists are the rest soldier's own, frozen:
 * whoever is handed a copy reads it).
 */
export function bodyCopy(s: Readonly<Soldier>, groups: number): Soldier {
  if ((groups & UNSEEN) !== 0 && (groups & LATELY) === 0 && (groups & ~(ONLOOKER | UNSEEN)) === 0) return knownCopy(s, groups);
  const plan = planOf(groups & TOLD);
  const src = s as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { ...plan.rest };
  for (const key of plan.flat) out[key] = src[key];
  for (const key of plan.deep) {
    const v = src[key];
    out[key] = v !== null && typeof v === "object" ? clonePlain(v) : v;
  }
  if (plan.items) out.items = s.items.map((it) => itemCopy(s, it, groups));
  return out as unknown as Soldier;
}

/** The statuses of `s` that `keep` keeps (sim/damage/types.ts `StatusDef`: those that sound, those that shine), copied. */
function statusesOf(s: Readonly<Soldier>, keep: (id: string) => boolean): Soldier["status"] {
  const out: Soldier["status"] = [];
  for (const inst of s.status) if (inst.amount > 0 && keep(inst.id)) out.push(clonePlain(inst));
  return out;
}

/** The item in `s`'s hands when it is what the body is heard by (a barrel that spins, fuel that pours), else null. */
function hummingItem(s: Readonly<Soldier>): ItemInstance | null {
  const it = held(s);
  const def = it ? ITEMS.find(it.def) : undefined;
  if (!it || !def || !(def.spin || def.fire?.kind === "stream")) return null;
  // What sounds of it, and what it is: the rest of it as its kind is made.
  return { ...(freshItem(it.def) ?? it), uid: it.uid, def: it.def, spin: it.spin };
}

const onGrid = (v: number): number => Math.round(v / EAR_GRID) * EAR_GRID;

/**
 * Soldier `s` known not by the player's own eyes (`groups`: ONLOOKER with BY_TEAM, BY_LIGHT, BY_EAR — see the file's
 * comment): its public fields, and what each way it is known gives; everything else as a soldier at rest has it.
 */
export function knownCopy(s: Readonly<Soldier>, groups: number): Soldier {
  const plan = planOf(GROUPS.public);
  const src = s as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { ...plan.rest };
  for (const key of plan.flat) out[key] = src[key];
  for (const key of plan.deep) {
    const v = src[key];
    out[key] = v !== null && typeof v === "object" ? clonePlain(v) : v;
  }
  const team = (groups & BY_TEAM) !== 0;
  const light = (groups & BY_LIGHT) !== 0;
  const ear = (groups & BY_EAR) !== 0;
  out.hidden = s.hidden;
  if (team || light) {
    // Where it is, and which way it faces — the radar's blip, the beam's start and its way.
    out.x = s.x;
    out.y = s.y;
    out.aim = s.aim;
  } else {
    // Where it is heard from.
    out.x = onGrid(s.x);
    out.y = onGrid(s.y);
  }
  if (light) {
    // Its light: on, where it stands on (a deck), and how low it is (its lamp's height on its shoulder: sim/lamp.ts).
    out.flashlight = s.flashlight;
    out.lift = s.lift;
    out.perch = s.perch;
    out.crouch = s.crouch;
  }
  const sounds = ear ? (id: string): boolean => (STATUSES.find(id)?.heard ?? 0) > 0 : (): boolean => false;
  const shines = light ? (id: string): boolean => (STATUSES.find(id)?.light ?? 0) > 0 || STATUSES.find(id)?.glows === true : (): boolean => false;
  if (ear || light) out.status = statusesOf(s, (id) => sounds(id) || shines(id));
  const items: ItemInstance[] = [];
  if (ear) {
    out.busy = earBusy(s.busy);
    const it = hummingItem(s);
    if (it) items.push(it);
    out.hand = it ? it.uid : (plan.rest.hand as number);
  }
  // By its light: the lamp it throws it from, by its kind (how strong a beam it is: sim/lamp.ts).
  const lamp = light ? lampItem(s) : null;
  if (lamp) items.push(lamp);
  if (ear || light) out.items = items;
  return out as unknown as Soldier;
}

/** What an ear knows of `s.busy`: only the work kind (so audio loops play), never timers, item ids, or targets. */
function earBusy(b: Soldier["busy"]): Soldier["busy"] {
  return b ? { what: b.what, ref: -1, left: 0, total: 0, item: "", hold: 0, speed: 0, hurt: false } : null;
}

/** The lamp `s` wears (sim/lamp.ts), by its kind alone — the rest of it as its kind is made —, or null. */
function lampItem(s: Readonly<Soldier>): ItemInstance | null {
  for (const it of s.items) if (ITEMS.find(it.def)?.worn?.lamp) return { ...(freshItem(it.def) ?? it), uid: it.uid, def: it.def };
  return null;
}
