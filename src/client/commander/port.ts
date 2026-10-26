/**
 * What the commander's view reads of a base-war match, and how it asks for things (base war: the design doc's
 * "Commander client") — one place, so that the names the mode, the units and the map settle on are read here and
 * nowhere else in the view:
 *
 * - **the map's marks** (`src/maps/…`, sim/map-placements.ts): each side's build ground (`base`, a region), its HQ
 *   spot (`hq`), the forward pads (`pad`: lane, order) and each lane's centre line (`lane` points: lane, order, width);
 * - **the match** (`state.mode.state` of the mode "basewar", public): each player's wallet, each side's HQ, shield,
 *   buildings lost, units, age and the next age's price, the cap, the winner;
 * - **the world**: the units (kind `unit`: def, hp, maxHp, squad, lane — its lane's entity id —, its gun's mount), the lanes (kind `lane`: index, path, rally
 *   0..1 along it, stance), the buildings (kind `building`, a spawner's work `{ left, lane }`, its def's spawner work
 *   `{ unit, every, tier, branches }`) and the ruins;
 * - **orders** (the sim action `order`, routed to the mode): build, lane, rally, stance, upgrade, age, possess and
 *   release — its answer "" or why not;
 * - **possession** (the mode's `riders`: soldier, unit): the unit the local player rides, if any.
 *
 * Read afresh every frame from the replica; nothing here is kept.
 */
import { BUILDINGS, UNITS } from "../../sim/content";
import { possessable } from "../../sim/basewar/possess";
import type { BuildingDef } from "../../sim/build/types";
import type { SimView } from "../../sim/view";
import type { Dispatch, SimAction } from "../../sim/actions";

/** The names the view reads (one change each, should one of them move). */
export const BASEWAR = { mode: "basewar", unit: "unit", lane: "lane", building: "building", ruin: "ruin", spawner: "spawner" } as const;

export type Stance = "attack" | "hold" | "fallback";
export const STANCES: readonly Stance[] = ["attack", "hold", "fallback"];

/** What a unit is, for its icon: on foot, a vehicle, in the air, one that heals or mends. */
export type UnitRole = "infantry" | "vehicle" | "air" | "support";

export interface CmdUnit {
  readonly id: number;
  readonly def: string;
  readonly team: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  /** Where its gun points (rad; its mount's yaw), and how high it floats (m: a drone's altitude). */
  readonly aim: number;
  readonly z: number;
  /** 0..1 of its hit points. */
  readonly health: number;
  readonly squad: number;
  /** Its lane's index (0 top, 1 mid, 2 bottom; -1: none). */
  readonly lane: number;
  readonly role: UnitRole;
  /** What it fires (an ITEMS id; null: its def says none the view knows of). */
  readonly item: string | null;
}

export interface CmdLane {
  readonly id: number;
  readonly team: number;
  readonly index: number;
  /** Its route, flat [x0, y0, x1, y1 …], from its side's base toward the enemy's. */
  readonly path: readonly number[];
  /** Where its rally point is along the route (0..1 of its length). */
  readonly rally: number;
  readonly stance: Stance;
}

export interface CmdSpawner {
  /** The unit it sends, every how many s, and how long until the next (s). */
  readonly unit: string;
  readonly every: number;
  readonly left: number;
  readonly tier: number;
  /** The two defs a tier up (none: the last tier). */
  readonly branches: readonly string[];
  readonly lane: number;
}

export interface CmdBuilding {
  readonly id: number;
  readonly def: BuildingDef;
  readonly team: number;
  readonly owner: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  /** 0..1 of its hit points, and of its building. */
  readonly health: number;
  readonly progress: number;
  readonly spawner: CmdSpawner | null;
  /** It is a side's HQ (the mode's `sides[i].hq`). */
  readonly hq: boolean;
  /** A ruin of what it was (its def's). */
  readonly ruin: boolean;
}

export interface CmdSide {
  readonly hq: number;
  readonly shield: boolean;
  readonly lost: number;
  readonly units: number;
  readonly age: number;
  /** The next age's price (0: the last age), and what the side has put toward it. */
  readonly ageCost: number;
  readonly toward: number;
}

/** A box of ground (a side's build ground): centre, size along its angle and across. */
export interface CmdZone {
  readonly team: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly angle: number;
}

export interface CmdPad {
  readonly lane: number;
  readonly order: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** Who holds it (-1: nobody). */
  readonly team: number;
}

/** A lane's centre line as the map draws it (team 0's way). */
export interface CmdRoute {
  readonly lane: number;
  readonly path: readonly number[];
  readonly width: number;
}

export interface CmdState {
  /** The local player's side (-1: none — it watches). */
  readonly side: number;
  readonly me: number;
  readonly wallet: number;
  readonly sides: readonly CmdSide[];
  readonly cap: number;
  readonly winner: number;
  readonly units: readonly CmdUnit[];
  readonly lanes: readonly CmdLane[];
  readonly buildings: readonly CmdBuilding[];
  readonly zones: readonly CmdZone[];
  readonly pads: readonly CmdPad[];
  readonly hqs: readonly { readonly team: number; readonly x: number; readonly y: number }[];
  readonly routes: readonly CmdRoute[];
  /** The defs the build bar offers: tier 1 spawners and the turrets (sentries), price order. */
  readonly menu: readonly BuildingDef[];
  /** The unit def the local player rides now (possession); null or absent: it commands. */
  readonly riding?: string | null;
}

/** What the view knows of a unit def (the unit core's UNITS: its item, its tags). */
export interface UnitInfo {
  readonly item?: string;
  readonly tags?: readonly string[];
}

/** An order the view gives, and what it asks of the sim. */
export type CmdOrder =
  | { readonly order: "build"; readonly args: readonly [def: string, x: number, y: number, angle: number, lane: number] }
  | { readonly order: "lane"; readonly args: readonly [building: number, lane: number] }
  | { readonly order: "rally"; readonly args: readonly [lane: number, x: number, y: number] }
  | { readonly order: "stance"; readonly args: readonly [lane: number, stance: Stance] }
  | { readonly order: "upgrade"; readonly args: readonly [building: number, branch: number] }
  | { readonly order: "age"; readonly args: readonly [] }
  | { readonly order: "possess"; readonly args: readonly [unit: number] }
  | { readonly order: "release"; readonly args: readonly [] };

export interface CommanderPort {
  /** The match as the view reads it now; null: not a base-war match. */
  read(): CmdState | null;
  /** Give an order; `answer` hears "" (done) or why not, once that is known. */
  order(o: CmdOrder, answer?: (why: string) => void): void;
  /** A building def by id (a branch a tier up): the registry's, or the demo's own. */
  def(id: string): BuildingDef | undefined;
  /** What a unit def is (its icon's role). */
  role(unit: string): UnitRole;
}

/** A unit's role by its tags (`air`, `vehicle`, `support`): what its icon is. */
export function roleOf(tags: readonly string[] | undefined): UnitRole {
  if (!tags) return "infantry";
  if (tags.includes("air")) return "air";
  if (tags.includes("vehicle")) return "vehicle";
  if (tags.includes("support")) return "support";
  return "infantry";
}

type Json = Readonly<Record<string, unknown>>;
const num = (v: unknown, or = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : or);
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});

/** A def's spawner work (the mode's `{ kind: "spawner", unit, every, tier, branches }`), or null. */
export function spawnerWork(def: BuildingDef): { readonly unit: string; readonly every: number; readonly tier: number; readonly age: number; readonly branches: readonly string[] } | null {
  for (const w of def.works) {
    const o = w as unknown as Json;
    if (o.kind === BASEWAR.spawner) return { unit: String(o.unit ?? ""), every: num(o.every, 1), tier: num(o.tier, 1), age: num(o.age, num(o.tier, 1)), branches: Array.isArray(o.branches) ? (o.branches as string[]) : [] };
  }
  return null;
}

/** A unit of def `def` may be taken (possessed): one on foot with a gun a soldier carries (the mode's rule). */
export function takeable(def: string): boolean {
  const d = UNITS.find(def);
  return d !== undefined && possessable(d);
}

/** The defs the build bar offers: every spawner of tier 1, then every sentry (a turret), each cheapest first. */
export function buildMenu(defs: readonly BuildingDef[]): BuildingDef[] {
  const out = defs.filter((d) => (spawnerWork(d)?.tier ?? 0) === 1 || d.works.some((w) => w.kind === "sentry"));
  return out.sort((a, b) => Number(!spawnerWork(a)) - Number(!spawnerWork(b)) || a.price - b.price || a.id.localeCompare(b.id));
}

/** The map's own marks: build grounds, HQ spots, pads, lane centre lines (read once per map). */
export interface Marks {
  readonly zones: CmdZone[];
  readonly pads: Omit<CmdPad, "team">[];
  readonly hqs: { team: number; x: number; y: number }[];
  readonly routes: CmdRoute[];
}

const MARKS = new WeakMap<object, Marks>();

export function mapMarks(data: { readonly entities: readonly { kind: string; x: number; y: number; angle: number; params?: Readonly<Record<string, unknown>> }[] }): Marks {
  let m = MARKS.get(data);
  if (m) return m;
  const zones: CmdZone[] = [];
  const pads: Omit<CmdPad, "team">[] = [];
  const hqs: { team: number; x: number; y: number }[] = [];
  const points = new Map<number, { order: number; x: number; y: number; width: number }[]>();
  for (const p of data.entities) {
    const q = p.params ?? {};
    if (p.kind === "base") {
      const r = num(q.radius, 12);
      zones.push({ team: num(q.team, -1), x: p.x, y: p.y, w: num(q.w, r * 2), h: num(q.h, r * 2), angle: p.angle });
    } else if (p.kind === "pad") pads.push({ lane: num(q.lane), order: num(q.order), x: p.x, y: p.y, radius: num(q.radius, 4) });
    else if (p.kind === "hq") hqs.push({ team: num(q.team, -1), x: p.x, y: p.y });
    else if (p.kind === "lane") {
      const lane = num(q.lane);
      let list = points.get(lane);
      if (!list) points.set(lane, (list = []));
      list.push({ order: num(q.order), x: p.x, y: p.y, width: num(q.width, 8) });
    }
  }
  const routes: CmdRoute[] = [];
  for (const [lane, list] of [...points].sort((a, b) => a[0] - b[0])) {
    list.sort((a, b) => a.order - b.order);
    routes.push({ lane, path: list.flatMap((p) => [p.x, p.y]), width: list.reduce((s, p) => s + p.width, 0) / list.length });
  }
  m = { zones, pads, hqs, routes };
  MARKS.set(data, m);
  return m;
}

/** The port over a live match: the replica `sim`, the local player `me`, orders through `dispatch`. */
export function livePort(sim: SimView, me: () => number, dispatch: Dispatch, unitInfo: (def: string) => UnitInfo | null = (def) => UNITS.find(def) ?? null, menuDefs: () => readonly BuildingDef[] = () => BUILDINGS.all): CommanderPort {
  let menu: BuildingDef[] | null = null;
  return {
    def: (id) => BUILDINGS.find(id),
    role: (unit) => roleOf(unitInfo(unit)?.tags),
    read() {
      const st = sim.state;
      if (st.mode.id !== BASEWAR.mode) return null;
      const ms = obj(st.mode.state);
      const id = me();
      const own = id >= 0 ? sim.soldier(id) : undefined;
      const side = own ? own.team : -1;
      const sidesRaw = Array.isArray(ms.sides) ? (ms.sides as unknown[]) : [];
      const sides: CmdSide[] = sidesRaw.map((s) => {
        const o = obj(s);
        return { hq: num(o.hq, -1), shield: o.shield === true, lost: num(o.lost), units: num(o.units), age: num(o.age, 1), ageCost: num(o.ageCost), toward: num(o.toward) };
      });
      const hqIds = new Set(sides.map((s) => s.hq));
      const units: CmdUnit[] = [];
      const lanes: CmdLane[] = [];
      const buildings: CmdBuilding[] = [];
      // (The lanes first: a unit names its lane by the lane's entity id.)
      const laneIndex = new Map<number, number>();
      for (const e of st.entities) if (e.kind === BASEWAR.lane) laneIndex.set(e.id, num((e as unknown as Json).index));
      for (const e of st.entities) {
        const o = e as unknown as Json;
        if (e.kind === BASEWAR.unit) {
          const def = String(o.def ?? "");
          const info = unitInfo(def);
          const mount = Array.isArray(o.mounts) ? obj(o.mounts[0]) : {};
          units.push({ id: e.id, def, team: e.team, x: e.x, y: e.y, angle: e.angle, aim: num(mount.yaw, e.angle), z: e.z, health: num(o.hp) / Math.max(1, num(o.maxHp, 1)), squad: num(o.squad, e.id), lane: laneIndex.get(num(o.lane, -1)) ?? -1, role: roleOf(info?.tags), item: info?.item || null });
        } else if (e.kind === BASEWAR.lane) {
          const stance = STANCES.includes(o.stance as Stance) ? (o.stance as Stance) : "attack";
          lanes.push({ id: e.id, team: e.team, index: num(o.index), path: Array.isArray(o.path) ? (o.path as number[]) : [], rally: num(o.rally, 0.5), stance });
        } else if (e.kind === BASEWAR.building || e.kind === BASEWAR.ruin) {
          const def = BUILDINGS.find(String(o.def ?? ""));
          if (!def) continue;
          const ruin = e.kind === BASEWAR.ruin;
          const work = spawnerWork(def);
          const ws = Array.isArray(o.work) ? (o.work as unknown[]) : [];
          const at = def.works.findIndex((w) => (w as unknown as Json).kind === BASEWAR.spawner);
          const state = obj(at >= 0 ? ws[at] : undefined);
          buildings.push({
            id: e.id,
            def,
            team: e.team,
            owner: e.owner,
            x: e.x,
            y: e.y,
            angle: e.angle,
            health: ruin ? 0 : num(o.hp) / Math.max(1, def.hp),
            progress: num(o.progress, 1),
            spawner: work && !ruin ? { ...work, left: num(state.left, work.every), lane: num(state.lane, 1) } : null,
            hq: hqIds.has(e.id),
            ruin,
          });
        }
      }
      const marks = mapMarks(sim.map.data as unknown as Parameters<typeof mapMarks>[0]);
      // (The mode's pads, whose they are, when it keeps them; else the map's, nobody's.)
      const padState = Array.isArray(ms.pads) ? (ms.pads as unknown[]).map(obj) : [];
      const pads: CmdPad[] =
        padState.length > 0
          ? padState.map((p) => ({ lane: num(p.lane), order: num(p.order), x: num(p.x), y: num(p.y), radius: marks.pads.find((m) => Math.hypot(m.x - num(p.x), m.y - num(p.y)) < 1)?.radius ?? 4, team: num(p.team, -1) }))
          : marks.pads.map((p) => ({ ...p, team: -1 }));
      menu ??= buildMenu(menuDefs());
      const rider = Array.isArray(ms.riders) ? (ms.riders as unknown[]).map(obj).find((r) => num(r.soldier, -1) === id && id >= 0) : undefined;
      return {
        side,
        me: id,
        // (A player's money is its soldier's: the mode's economy pays and charges it.)
        wallet: num((own as unknown as Json | undefined)?.money, num(obj(ms.wallet)[String(id)])),
        sides,
        cap: num(ms.cap, 200),
        winner: num(ms.winner, -1),
        units,
        lanes,
        buildings,
        zones: marks.zones,
        pads,
        hqs: marks.hqs,
        routes: marks.routes,
        menu,
        riding: rider ? String(rider.unit ?? "") : null,
      };
    },
    order(o, answer) {
      const action = { type: "order", id: me(), order: o.order, args: o.args } as unknown as SimAction;
      const r = dispatch(action) as unknown;
      if (answer && typeof r === "string") answer(r);
    },
  };
}
