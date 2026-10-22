import { modeById } from "../sim/teams/modes";
/**
 * What a match can show, for the shaders (render/shader-features.ts): the features its programs must hold. Where FXC
 * compiles, a page opened on a match builds its programs without the rest (`Renderer.setFeatures`), so this is said
 * from what the match's content **can** produce — never from what is on screen: a program built in the middle of
 * play is a hitch, or on some backends a frozen frame.
 *
 * - **The bodies' kits**: every kit of the looks of the teams in play (client/looks/team-looks.ts), and the actors'
 *   own looks (a skeleton) the content can raise: their headgear, what they wear over the torso, their packs; and the
 *   suits its body armour can dress a body in (their torso).
 * - **The materials**: every floor and wall material of the map's tiles (a tile under a solid shows once the solid
 *   goes), its painted ground and its rubble; and the wall materials the content can raise (a building's tile, a
 *   hedge, a door: a definition's `wall`).
 * - **What lies on the ground**: an ice sheet or a pool, if an area or a status of the content leaves one (their
 *   looks say: client/looks/area-looks.ts `ice`, `water`; status-looks.ts a wet body's print).
 *
 * **The content a match can produce** (`matchContent`): with the sandbox's tools — the panel that gives any item,
 * which every match a player is in has today — every definition there is. Without them: what its teams, its
 * soldiers' loadouts, its map's placements and its world name, and whatever those definitions name in turn (an item
 * its projectile, a projectile its area, an area its status). No mode and no item is named here.
 *
 * `ShaderNeeds` says a match's features to the renderer as the match is made, and watches for what was not said (a
 * tile that changes to a material nobody declared, a body in a kit nobody declared, a loadout that can show more):
 * the renderer is told, and says so once in the console — the feature then shows as soon as its programs are built,
 * and whoever added the content declares it. The main menu's backdrop asks for whole programs instead (`whole`): the
 * page goes on to a match nobody knows yet.
 */
import { areaLookOf } from "./looks/area-looks";
import { lookOf } from "./looks";
import { ACTOR_LOOKS } from "./looks/actor-looks";
import { statusLookOf } from "./looks/status-looks";
import { bodyRow, paletteBase, paletteRows, teamLook, type PaletteRow } from "./looks/team-looks";
import { HEAD, PACK, TORSO } from "./rig/skins";
import { featureId } from "../render/shader-features";
import { CONTENT_REGISTRIES } from "../sim/content";
import type { TileLayers } from "../sim/game-map";
import { FLOOR, SOLID, SOLID_HEIGHT, TILE_FLAG, WALL } from "../sim/map-types";
import type { Def } from "../sim/registry";
import type { SimView } from "../sim/view";

const nameOf = (table: Readonly<Record<string, number>>): Map<number, string> => new Map(Object.entries(table).map(([k, v]) => [v, k]));
const HEADS = nameOf(HEAD);
const TORSOS = nameOf(TORSO);
const PACKS = nameOf(PACK);
const FLOORS = nameOf(FLOOR);
const WALLS = nameOf(WALL);
/** A low solid is one under this (glsl/materials.ts LOW_TOP). */
const LOW_TOP = SOLID_HEIGHT[SOLID.Low]! + 0.05;
/** The walls with a material function of their own whatever their height (glsl/materials.ts solidMat): the rest, low, are rubble. */
const OWN_WALLS: ReadonlySet<number> = new Set([WALL.crate, WALL.sandbag, WALL.metal, WALL.rock, WALL.concrete, WALL.hedge]);

const add = (out: Set<string>, prefix: string, names: ReadonlyMap<number, string>, value: number): void => {
  const name = names.get(value);
  if (name !== undefined) out.add(featureId(prefix, name));
};

/** The features of the kit a palette row wears: its headgear, what is over its torso, its pack. */
export function rowFeatures(row: PaletteRow, out = new Set<string>()): Set<string> {
  add(out, "HEAD", HEADS, row.skin.head);
  add(out, "TORSO", TORSOS, row.skin.torso);
  add(out, "PACK", PACKS, row.skin.pack);
  return out;
}

/** The features of tile `i` of `tiles`: its floor's (shown once whatever stands on it goes), and its solid's. */
export function tileFeatures(tiles: TileLayers, i: number, out = new Set<string>()): Set<string> {
  const floor = tiles.floor[i]!;
  add(out, "FLOOR", FLOORS, floor);
  if (floor !== FLOOR.sand && (tiles.flags[i]! & (TILE_FLAG.Paint | TILE_FLAG.Bay)) !== 0) out.add("TILE_PAINT");
  const height = tiles.height[i]!;
  if (height <= 0) return out;
  const wall = tiles.wall[i]!;
  add(out, "WALL", WALLS, wall);
  if (height < LOW_TOP && !OWN_WALLS.has(wall)) out.add("LOW_RUBBLE");
  return out;
}

/** The features of every tile of a map. */
export function mapFeatures(tiles: TileLayers, out = new Set<string>()): Set<string> {
  for (let i = 0; i < tiles.w * tiles.h; i++) tileFeatures(tiles, i, out);
  return out;
}

/** Every string a plain value holds, its keys too (a definition names others by id, as values and as keys). */
function strings(v: unknown, each: (s: string) => void, depth = 0): void {
  if (typeof v === "string") each(v);
  else if (v !== null && typeof v === "object" && depth < 12) {
    if (Array.isArray(v) || ArrayBuffer.isView(v)) {
      if (Array.isArray(v)) for (const x of v) strings(x, each, depth + 1);
      return;
    }
    for (const [k, x] of Object.entries(v)) {
      each(k);
      strings(x, each, depth + 1);
    }
  }
}

/** Every definition there is, by id (an id several registries have: each of theirs). */
function definitions(): Map<string, Def[]> {
  const byId = new Map<string, Def[]>();
  for (const registry of CONTENT_REGISTRIES) {
    for (const def of registry.all as readonly Def[]) {
      const list = byId.get(def.id);
      if (list) list.push(def);
      else byId.set(def.id, [def]);
    }
  }
  return byId;
}

/** The definitions the ids `roots` name, and whatever those name in turn. */
function reach(roots: readonly unknown[]): Def[] {
  const byId = definitions();
  const todo: string[] = [];
  const root = (s: string): void => {
    if (byId.has(s)) todo.push(s);
  };
  for (const r of roots) strings(r, root);
  const seen = new Set<string>();
  const out: Def[] = [];
  while (todo.length > 0) {
    const id = todo.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const def of byId.get(id)!) {
      out.push(def);
      strings(def, (s) => {
        if (!seen.has(s)) root(s);
      });
    }
  }
  return out;
}

/** What a soldier brings into a match: its actor, what it carries, what is on it. */
const carried = (s: SimView["state"]["soldiers"][number]): unknown[] => [s.actor, s.items.map((it) => it.def), s.status.map((x) => x.id)];

/**
 * The definitions a match can use (see the header): with `tools`, every one; else those its teams, its soldiers, its
 * map's placements and its world name, and whatever they name in turn. An id that several registries have counts
 * for each of them: more than the match needs, never less.
 */
export function matchContent(sim: SimView, tools: boolean): Def[] {
  const mode = modeById(sim.state.mode.id);
  if (tools || mode.scriptedRoster || mode.scriptedContent) return [...definitions().values()].flat();
  const st = sim.state;
  return reach([st.teams.map((t) => t.def), st.soldiers.map(carried), st.entities, st.mode.state, sim.map.data.entities]);
}

/** The wall materials a definition can raise: every `wall` it names, at any depth (a building's tile, a hedge, a door). */
function raisedWalls(v: unknown, out: Set<string>, depth = 0): void {
  if (v === null || typeof v !== "object" || depth > 12) return;
  for (const [k, x] of Object.entries(v)) {
    if (k === "wall" && typeof x === "string" && x in WALL) out.add(featureId("WALL", x));
    else raisedWalls(x, out, depth + 1);
  }
}

/** The features of what a set of definitions can show: the walls they raise, what they leave on the ground, their actors' kits. */
export function contentFeatures(content: readonly Def[], out = new Set<string>()): Set<string> {
  const rows = paletteRows();
  for (const def of content) {
    raisedWalls(def, out);
    const area = areaLookOf(def.id);
    const body = statusLookOf(def.id)?.body;
    if (area.ice || area.water || (body?.kind === "wet" && body.print > 0)) out.add("STAMPS");
    const actor = ACTOR_LOOKS.find(def.id);
    if (actor) for (const row of rows) if (row.skin === actor.skin) rowFeatures(row, out);
    // A piece of body armour whose suit dresses the body (client/looks/armour/suits.ts): the suit's torso (its headgear
    // is hidden under the armour's hood; it carries no pack).
    if (lookOf(def.id)?.armour?.suit !== undefined) out.add(featureId("TORSO", "Suit"));
  }
  return out;
}

/** The features of the kits the teams in play can wear: every kit of each one's look (the first row for a team nobody dressed). */
export function teamFeatures(sim: SimView, out = new Set<string>()): Set<string> {
  const rows = paletteRows();
  sim.state.teams.forEach((_, team) => {
    const look = teamLook(sim.state, team);
    const first = look ? paletteBase(look) : 0;
    for (let k = 0; k < (look ? look.skins.length : 1); k++) if (rows[first + k]) rowFeatures(rows[first + k]!, out);
  });
  return out;
}

/** What match `sim` can show (see the header); `tools`: it has the sandbox's tools (anything may be given). */
export function matchFeatures(sim: SimView, o: { readonly tools: boolean }): Set<string> {
  const out = mapFeatures(sim.map.tiles);
  teamFeatures(sim, out);
  contentFeatures(matchContent(sim, o.tools), out);
  return out;
}

/** What `ShaderNeeds` asks of the renderer. */
export interface FeaturePort {
  setFeatures(has: ReadonlySet<string> | null): void;
  needFeature(id: string): void;
}

/** A match's shader features, said to the renderer as the match is made, and kept true while it plays (see the header). */
export class ShaderNeeds {
  readonly features: Set<string>;
  private readonly tools: boolean;

  /**
   * `tools`: the match has the sandbox's tools (anything may be given). `whole`: its page may go on to any other
   * match (the menu's backdrop): the renderer is asked for whole programs, whatever this one shows.
   */
  constructor(
    private readonly port: FeaturePort,
    private readonly sim: SimView,
    o: { readonly tools: boolean; readonly whole?: boolean },
  ) {
    this.tools = o.tools;
    this.features = matchFeatures(sim, o);
    port.setFeatures(o.whole === true ? null : this.features);
  }

  private need(found: ReadonlySet<string>): void {
    for (const id of found) {
      if (this.features.has(id)) continue;
      this.features.add(id);
      this.port.needFeature(id);
    }
  }

  /** Tile (tx, ty) changed: what it shows now. */
  tile(tx: number, ty: number): void {
    const tiles = this.sim.map.tiles;
    if (tx >= 0 && ty >= 0 && tx < tiles.w && ty < tiles.h) this.need(tileFeatures(tiles, ty * tiles.w + tx));
  }

  /** The tiles were put back or changed wholesale (a restart). */
  tiles(): void {
    this.need(mapFeatures(this.sim.map.tiles));
  }

  /**
   * Soldier `id` joined or came back: the kit it wears, and — in a match without the tools, whose content is what
   * its soldiers carry — what its loadout can show.
   */
  soldier(id: number): void {
    const s = this.sim.state.soldiers.find((x) => x.id === id);
    if (!s) return;
    const row = paletteRows()[bodyRow(this.sim.state, s)];
    if (row) this.need(rowFeatures(row));
    if (!this.tools) this.need(contentFeatures(reach(carried(s))));
  }
}
