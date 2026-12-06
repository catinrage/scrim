/**
 * What a map places for the features that come next (docs/ROADMAP.md Phase 2:
 * vehicles, emplacements, the drone, item spawns) and the roads vehicles will
 * drive. Plain data carried by `MapDef` / `MapData`; nothing in the sim
 * consumes it yet — the tests check it and the radar and debug views draw it.
 *
 *  - An `EntityPlacement` is one generic shape, `{ kind, x, y, angle, params }`,
 *    whose `kind` names a definition in `PLACEMENT_KINDS` (a car, a tank, an MG
 *    nest's gun, a mortar, a drone station, an item). A new kind is one entry
 *    there: its category and footprint (what the map tests keep clear).
 *  - The `RoadGraph`: nodes at junctions and bends, edges along road centre
 *    lines with their widths (for vehicle bots: plan on the graph, then drive
 *    the lane).
 *
 * `PLACEMENT_KINDS` is APPEND-ONLY (ids end up in saved maps).
 */
import * as smath from "../core/smath";

/** One placed thing: a definition id, where it stands, which way it faces, and kind-specific values. */
export interface EntityPlacement {
  /** A `PLACEMENT_KINDS` id ("tank", "mg", "item" …). */
  readonly kind: string;
  /** Centre of the footprint (m). */
  readonly x: number;
  readonly y: number;
  /** Facing (rad, atan2 convention, y down): a vehicle's nose, an emplacement's arc centre. */
  readonly angle: number;
  /** Kind-specific values: `team` (the spawn group whose team spawns it: 0, 1, 2 …), `item` (what an item spawn holds), `arc` (rad) … */
  readonly params?: Readonly<Record<string, string | number | boolean>>;
}

/** What a placement kind is, for grouping (radar glyphs, debug colours, the future entity kinds). */
export type PlacementCategory = "vehicle" | "emplacement" | "station" | "item" | "fixture";

/** A placement kind: its category and the ground it needs. */
export interface PlacementKindDef {
  readonly category: PlacementCategory;
  /**
   * Footprint on the ground: a box `length` (along the angle) × `width`, or a
   * disc of `radius` when `length` is 0. It must stand on open floor, clear of
   * solids and props.
   */
  readonly length: number;
  readonly width: number;
  readonly radius: number;
  /** Too tall for a covered roof (COVERED_ROOF_HEIGHT): must stand under open sky. */
  readonly openSky: boolean;
}

const vehicle = (length: number, width: number, openSky: boolean): PlacementKindDef => ({ category: "vehicle", length, width, radius: 0, openSky });
const disc = (category: PlacementCategory, radius: number): PlacementKindDef => ({ category, length: 0, width: 0, radius, openSky: false });

/** Every placement kind. APPEND-ONLY. Vehicle sizes are the future vehicles' hulls (m). */
export const PLACEMENT_KINDS = {
  car: vehicle(4.4, 1.9, false),
  pickup: vehicle(5.3, 2.1, false),
  humvee: vehicle(4.9, 2.3, false),
  tank: vehicle(7.0, 3.6, true),
  /** A mounted machine gun (the gun on its tripod; the nest round it is tiles). */
  mg: disc("emplacement", 0.8),
  /** A mortar in its pit. */
  mortar: disc("emplacement", 1.0),
  /** Where a pilot launches the quadcopter from. */
  "drone-station": disc("station", 0.9),
  /** An item spawn: `params.item` names what lies there (a gun id now; ammo, a medkit … later). */
  item: disc("item", 0.45),
  // appended (Heist's world pieces: a fixture is part of the building — it stands where the map says, on a wall or in one)
  /**
   * A switch on a wall (sim/lamps/switch.ts), facing out of it: `params.def` its definition (SWITCHES: "light-switch",
   * "fuse-box"; the first when absent), `params.circuit` the circuits whose lamps it works ("yard", "yard,office";
   * absent: every lamp). Put it on the open floor in front of its wall: it hangs on the face behind it.
   */
  switch: disc("fixture", 0),
  /**
   * A door filling the tile it stands on, a one-tile doorway in a wall (sim/doors/door.ts): its angle is the way it
   * faces — square to the wall, out of the side its leaf is on —, `params.def` its definition (DOORS: "wooden-door",
   * "steel-door"; the first when absent), `params.locked` whether it starts locked (absent: its definition's),
   * `params.open` that it starts open, `params.lockdown` that a heist's alarm locks it (sim/heist/police.ts). The
   * map's tile there is floor: the door makes it wall while it is shut.
   */
  door: disc("fixture", 0.45),
  // appended (Heist: the mode's objects, sim/heist/)
  /**
   * A safe (sim/heist/safe.ts): its angle is the way its door faces — what it holds comes out there, so leave that
   * floor open —, `params.def` its definition (SAFES: "safe"; the first when absent).
   */
  safe: disc("fixture", 0.45),
  /**
   * A way out (the heist's, sim/teams/mode-heist.ts): a zone of `params.radius` m (absent: the `extraction` area's own)
   * a thief gets away through with the loot. The mode marks it as it starts; in another mode it is nothing.
   */
  extraction: disc("fixture", 0),
  /**
   * A guard's post (the heist's): where a guard stands and which way he faces as the heist begins, the guards taking
   * the posts in the map's order. `params.route`: the patrol route he walks once the guards think (a waypoint route's
   * name; absent: he keeps his post).
   */
  "guard-post": disc("fixture", 0.3),
  // appended (Heist's level: the routes the guards walk; read by the guards' brain, sim/guards/route.ts)
  /**
   * A point of a patrol route (the heist's): `params.route` the route it belongs to (a guard post's `params.route`
   * names the route its guard walks; the legend's `waypoint` markers with that `route` are points of it too),
   * `params.order` its place along the walk (ascending; points with the same order, or none, nearest next; after the
   * last, the first again: a loop), `params.wait` the seconds he stands there (absent: he walks on) and `params.look`
   * the way he faces meanwhile (rad; `true`: the placement's own angle; absent: as he came). Nothing stands there: no
   * footprint, nothing on the radar.
   */
  waypoint: disc("fixture", 0),
  // appended (Strike: what a map marks out for a game of rounds — read as regions, sim/map-regions.ts; nothing is
  // spawned for them, and nothing of them is drawn on the radar's plan)
  /**
   * A buy zone (Strike): the ground a side may buy on. `params.team` the spawn group of the side it is for (0: the
   * side that starts at the `spawn` markers of team 0 — the attackers; 1: the defenders; absent: either side's).
   * Its ground is a box `params.w` m along the placement's angle and `params.h` m across it, centred on the
   * placement — or, with neither, a disc of `params.radius` m (absent: sim/map-regions.ts REGION_RADIUS).
   */
  "buy-zone": disc("fixture", 0),
  /**
   * An objective's site (Strike: where the bomb may be planted): `params.name` what it is called ("A", "B" — the HUD,
   * the bots and the callouts say it; two sites of a map never share one). Its ground as a buy zone's: a box `w` × `h`
   * along the angle, or a disc of `radius`.
   */
  site: disc("fixture", 0),
  /**
   * A named place (a callout: "Long", "Mid doors", "A ramp"): `params.name` what it is called. Its ground as a buy
   * zone's. The HUD's place line and the bots read them: where several lie over a point, the smallest is the place.
   */
  callout: disc("fixture", 0),
  // appended (Beacon: where the light may stand — sim/beacon/map.ts; the mode puts a lantern on each)
  /**
   * A beacon spot (Beacon): where the beacon's lantern stands, its ring round it. `params.name` what the HUD calls the
   * place ("Well", "Market"; absent: the map's callout there, else none). Open floor under open sky, out of the spawn
   * yards: `beaconMapProblems` holds a map's spots to it.
   */
  beacon: disc("fixture", 0),
  // appended (Capture the Flag: a team's base — read as a region, sim/map-regions.ts and sim/ctf/map.ts; the mode
  // spawns the flag on its stand, nothing else is spawned for it, and nothing of it is drawn on the radar's plan)
  /**
   * A flag's base (Capture the Flag): `params.team` the spawn group whose team's flag stands there. The flag's stand is
   * the placement's point (its angle the way the flag faces); its ground — where a carrier brings the enemy's flag to
   * capture it — is a disc of `params.radius` m round it (absent: sim/map-regions.ts REGION_RADIUS), or a box `w` ×
   * `h` as a buy zone's.
   */
  flag: disc("fixture", 0),
  // appended (the quad: sim/content/vehicles.ts)
  /** A quad bike (an ATV): its hull's footprint. */
  quad: vehicle(2.1, 1.2, false),
  // appended (Heist: loot all over the level — sim/teams/mode-heist.ts places it as the heist starts; in another mode it is nothing)
  /** A piece of loot lying there (the heist's): `params.def` its definition (LOOTS: "cash-box", "gold-crate" …). */
  loot: disc("fixture", 0),
  // appended (Base war: what a map made for it marks out — sim/basewar/map.ts; in another mode it is nothing)
  /**
   * A side's headquarters (base war): `params.team` the spawn group whose HQ stands there, its angle the way it faces
   * (toward the enemy). The mode puts the HQ building on it as a match begins: keep its box clear.
   */
  hq: disc("fixture", 3.5),
  /**
   * A side's free build ground (base war), read as a region (sim/map-regions.ts): `params.team` the spawn group it is
   * for; a box `w` × `h` along the angle, or a disc of `radius`. A side may have several.
   */
  base: disc("fixture", 0),
  /**
   * A forward pad (base war): open ground mid-map a side takes by standing on it. `params.lane` its lane (0 top, 1 mid,
   * 2 bottom), `params.order` its place along the lane (0 nearest group 0's base, rising toward group 1's).
   */
  pad: disc("fixture", 2),
  /**
   * A point on a lane's centre line (base war): `params.lane` (0 top, 1 mid, 2 bottom), `params.order` (0 just outside
   * group 0's base, rising toward group 1's), `params.width` the lane's drivable width there (m). A lane's points in
   * order are its route. Nothing stands there.
   */
  lane: disc("fixture", 0),
  // appended (Heist security pass, M14: sweeping cameras and breakable glass windows)
  /**
   * A wall-mounted sweeping security camera (Heist: sim/heist/security.ts): pans deterministically (`smath`), detects
   * thieves through the shared visibility & light rules, raises suspicion and alarm if a thief lingers, and powers down
   * when the fuse box is pulled.
   */
  "security-camera": disc("fixture", 0),
  /**
   * A breakable glass window sitting on a window sill tile (Heist: sim/heist/security.ts): pressing E or striking it
   * shatters the pane into passable floor strewn with glass rubble and emits a loud sound ring drawing nearby guards.
   */
  window: disc("fixture", 0),
} as const satisfies Readonly<Record<string, PlacementKindDef>>;

export type PlacementKind = keyof typeof PLACEMENT_KINDS;

export function isPlacementKind(kind: string): kind is PlacementKind {
  return Object.hasOwn(PLACEMENT_KINDS, kind);
}

/**
 * The spawn group a placement belongs to (`params.team`: any whole number 0, 1, 2 …), if any: the team in play
 * that spawns there has it (sim/teams/teams.ts `teamOfGroup`; the sandbox's team i uses group i).
 */
export function placementTeam(p: EntityPlacement): number | null {
  const t = p.params?.team;
  return typeof t === "number" && Number.isInteger(t) && t >= 0 ? t : null;
}

/** The corners of a placement's footprint box (a disc's bounding square), in order round it. */
export function footprintCorners(p: EntityPlacement): { x: number; y: number }[] {
  const def = PLACEMENT_KINDS[p.kind as PlacementKind];
  const hl = def ? (def.length > 0 ? def.length / 2 : def.radius) : 0;
  const hw = def ? (def.length > 0 ? def.width / 2 : def.radius) : 0;
  const c = smath.cos(p.angle);
  const s = smath.sin(p.angle);
  return [
    [hl, hw],
    [-hl, hw],
    [-hl, -hw],
    [hl, -hw],
  ].map(([u, v]) => ({ x: p.x + c * u! - s * v!, y: p.y + s * u! + c * v! }));
}

/** Points covering a placement's footprint (every `step` m, edges included): what must stand on open ground. */
export function footprintPoints(p: EntityPlacement, step = 0.25): { x: number; y: number }[] {
  const def = PLACEMENT_KINDS[p.kind as PlacementKind];
  if (!def) return [{ x: p.x, y: p.y }];
  const out: { x: number; y: number }[] = [];
  const c = smath.cos(p.angle);
  const s = smath.sin(p.angle);
  const hl = def.length > 0 ? def.length / 2 : def.radius;
  const hw = def.length > 0 ? def.width / 2 : def.radius;
  const nu = Math.max(1, Math.ceil((2 * hl) / step));
  const nv = Math.max(1, Math.ceil((2 * hw) / step));
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const u = -hl + (2 * hl * i) / nu;
      const v = -hw + (2 * hw * j) / nv;
      if (def.length === 0 && u * u + v * v > def.radius * def.radius + 1e-9) continue;
      out.push({ x: p.x + c * u - s * v, y: p.y + s * u + c * v });
    }
  }
  return out;
}

// ------------------------------------------------------------------ roads ---

/** What a road is: a paved highway, a town street, a road, a dirt track. */
export type RoadKind = "highway" | "road" | "street" | "track";

export interface RoadNode {
  /** Unique within the graph. */
  readonly id: number;
  readonly x: number;
  readonly y: number;
  /** A name for debugging and tests ("base-gate", "plaza" …). */
  readonly name?: string;
}

/** A stretch of road between two nodes, straight along its centre line. */
export interface RoadEdge {
  readonly a: number;
  readonly b: number;
  /** Drivable width (m), kerb to kerb. */
  readonly width: number;
  readonly kind: RoadKind;
}

export interface RoadGraph {
  readonly nodes: readonly RoadNode[];
  readonly edges: readonly RoadEdge[];
}

export const NO_ROADS: RoadGraph = { nodes: [], edges: [] };

/** The nodes joined to each node id. */
export function roadNeighbours(g: RoadGraph): Map<number, number[]> {
  const out = new Map<number, number[]>(g.nodes.map((n) => [n.id, []]));
  for (const e of g.edges) {
    out.get(e.a)?.push(e.b);
    out.get(e.b)?.push(e.a);
  }
  return out;
}

/** Every node reachable from every other along the edges (an empty graph counts as connected). */
export function roadsConnected(g: RoadGraph): boolean {
  if (g.nodes.length === 0) return true;
  const next = roadNeighbours(g);
  const seen = new Set<number>([g.nodes[0]!.id]);
  const stack = [g.nodes[0]!.id];
  while (stack.length > 0) {
    for (const n of next.get(stack.pop()!) ?? []) {
      if (seen.has(n)) continue;
      seen.add(n);
      stack.push(n);
    }
  }
  return seen.size === g.nodes.length;
}

/** Problems with a graph's references (edges to missing nodes, duplicate ids, zero-length or unwide edges), or []. */
export function roadProblems(g: RoadGraph): string[] {
  const out: string[] = [];
  const ids = new Map<number, RoadNode>();
  for (const n of g.nodes) {
    if (ids.has(n.id)) out.push(`road node ${n.id} is defined twice`);
    ids.set(n.id, n);
    if (!Number.isFinite(n.x + n.y)) out.push(`road node ${n.id} has no position`);
  }
  for (const e of g.edges) {
    const a = ids.get(e.a);
    const b = ids.get(e.b);
    if (!a || !b) {
      out.push(`road edge ${e.a}–${e.b} joins a missing node`);
      continue;
    }
    if (smath.hypot(b.x - a.x, b.y - a.y) < 1e-6) out.push(`road edge ${e.a}–${e.b} has no length`);
    if (!(e.width > 0)) out.push(`road edge ${e.a}–${e.b} has no width`);
  }
  return out;
}
