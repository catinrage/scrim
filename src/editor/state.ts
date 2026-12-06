/**
 * Pure, DOM-free state and editing operations for Scrim Hammer (Map Editor).
 * Supports Select/Move/Rotate/Inspect, brush (1x1, 2x2, 3x3), rectangle, flood
 * fill, eyedropper, entity placement/removal, undo/redo up to 100 steps, JSON
 * v2 import/export, live map validation, and safe preview MapDef building.
 */
import {
  buildMapDefFromLayers,
  encodeRle,
  extractMapLayers,
  isLampKind,
  JSON_MAP_VERSION,
  parseJsonMap,
  validateMapDef,
  type JsonLamp,
  type JsonMapV2,
  type JsonSpawn,
  type LampKind,
  type MapValidationResult,
} from "../maps/json-map";
import { FIGHT_MODES } from "../maps/modes";
import { RACK_DEFAULTS } from "../sim/content/kits";
import { NO_ROADS, type EntityPlacement, type RoadGraph } from "../sim/map-placements";
import {
  FLOOR,
  SOLID,
  TILE_FLAG,
  WALL,
  type DummyPlacement,
  type FloorMaterial,
  type Lookout,
  type MapDef,
  type PropKind,
  type PropSpec,
  type SolidKind,
  type WallMaterial,
  type Waypoint,
} from "../sim/map-types";
import type { Team } from "../sim/types";
import {
  deleteObject,
  inspectObject,
  isSelectionValid,
  moveObject,
  pickObjectAt,
  rotateObject,
  updateObject,
  type SelectedObjectPatch,
  type SelectedObjectView,
  type SelectionRef,
} from "./selection";

export type { SelectedObjectPatch, SelectedObjectView, SelectionKind, SelectionRef } from "./selection";

export const MAX_UNDO = 100;
export const MIN_MAP_SIZE = 8;
export const MAX_MAP_SIZE = 256;

export type EditorTool = "select" | "brush" | "rect" | "fill" | "eyedropper" | "entity" | "erase";
export type PaintLayer = "solid" | "floor" | "wall" | "covered";
export type BrushSize = 1 | 2 | 3;

export type EntityBrushKind =
  | "spawn-a"
  | "spawn-b"
  | "lantern"
  | "floodlight"
  | "streetlight"
  | "bulkhead"
  | "rack"
  | "door"
  | "barrel"
  | "palm"
  | "well"
  | "crate"
  | "waypoint"
  | "site"
  | "flag"
  | "buy-zone"
  | "beacon"
  | "callout";

export interface EditorTileUpdate {
  readonly tx: number;
  readonly ty: number;
  readonly solid: SolidKind;
  readonly floor: FloorMaterial;
  readonly wall: WallMaterial;
  readonly flags: number;
}

export interface GizmoVisibility {
  spawns: boolean;
  lights: boolean;
  objects: boolean;
  regions: boolean;
  waypoints: boolean;
}

export interface EditorSnapshot {
  readonly w: number;
  readonly h: number;
  readonly solid: Uint8Array;
  readonly floor: Uint8Array;
  readonly wall: Uint8Array;
  readonly flags: Uint8Array;
  readonly spawns: readonly JsonSpawn[];
  readonly lamps: readonly JsonLamp[];
  readonly props: readonly PropSpec[];
  readonly dummies: readonly DummyPlacement[];
  readonly entities: readonly EntityPlacement[];
  readonly waypoints: readonly Waypoint[];
  readonly lookouts: readonly Lookout[];
  readonly roads: RoadGraph;
}

export interface TileSample {
  readonly solid: SolidKind;
  readonly floor: FloorMaterial;
  readonly wall: WallMaterial;
  readonly covered: boolean;
  readonly flags: number;
}

function slugifyId(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return s || "custom-map";
}

export class EditorState {
  id = "custom-arena";
  name = "Custom Arena";
  w = 32;
  h = 24;
  seed = 1337;
  modes: string[] = [...FIGHT_MODES];
  radarRange?: number;

  solid: Uint8Array = new Uint8Array(0);
  floor: Uint8Array = new Uint8Array(0);
  wall: Uint8Array = new Uint8Array(0);
  flags: Uint8Array = new Uint8Array(0);

  spawns: JsonSpawn[] = [];
  lamps: JsonLamp[] = [];
  props: PropSpec[] = [];
  dummies: DummyPlacement[] = [];
  entities: EntityPlacement[] = [];
  waypoints: Waypoint[] = [];
  lookouts: Lookout[] = [];
  roads: RoadGraph = NO_ROADS;

  // Active tool, viewport & brush settings.
  tool: EditorTool = "select";
  layer: PaintLayer = "solid";
  brushSize: BrushSize = 1;
  solidValue: SolidKind = SOLID.Wall;
  floorValue: FloorMaterial = FLOOR.sand;
  wallValue: WallMaterial = WALL.sandstone;
  coveredValue = true;
  showGrid = true;
  gridSnap = false;
  readonly gizmos: GizmoVisibility = { spawns: true, lights: true, objects: true, regions: true, waypoints: true };

  // Active selection for Select/Move/Rotate/Inspector tool.
  selected: SelectionRef | null = null;

  // Entity placement settings.
  entityKind: EntityBrushKind = "spawn-a";
  entityTeam: Team = 0;
  entityWeapon: string = RACK_DEFAULTS[RACK_DEFAULTS.length - 1] ?? RACK_DEFAULTS[0]!;
  entityDoorDef = "wooden-door";
  entityLabel = "A";
  entityRegionW = 8;
  entityRegionH = 6;
  entityAngle = 0;

  private undoStack: EditorSnapshot[] = [];
  private redoStack: EditorSnapshot[] = [];
  private cachedValidation: MapValidationResult | null = null;
  revision = 0;

  constructor(w = 32, h = 24, name = "Custom Arena") {
    this.resetBlank(w, h, name);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  index(x: number, y: number): number {
    return y * this.w + x;
  }

  /** Capture a deep snapshot of tile arrays and placements. */
  snapshot(): EditorSnapshot {
    return {
      w: this.w,
      h: this.h,
      solid: new Uint8Array(this.solid),
      floor: new Uint8Array(this.floor),
      wall: new Uint8Array(this.wall),
      flags: new Uint8Array(this.flags),
      spawns: this.spawns.map((s) => ({ ...s })),
      lamps: this.lamps.map((l) => ({ ...l })),
      props: this.props.map((p) => ({ ...p })),
      dummies: this.dummies.map((d) => ({ ...d })),
      entities: this.entities.map((e) => ({ ...e, ...(e.params ? { params: { ...e.params } } : {}) })),
      waypoints: this.waypoints.map((wp) => ({ ...wp })),
      lookouts: this.lookouts.map((lk) => ({ ...lk })),
      roads: { nodes: this.roads.nodes.map((n) => ({ ...n })), edges: this.roads.edges.map((e) => ({ ...e })) },
    };
  }

  private restore(snap: EditorSnapshot): void {
    this.w = snap.w;
    this.h = snap.h;
    this.solid = new Uint8Array(snap.solid);
    this.floor = new Uint8Array(snap.floor);
    this.wall = new Uint8Array(snap.wall);
    this.flags = new Uint8Array(snap.flags);
    this.spawns = snap.spawns.map((s) => ({ ...s }));
    this.lamps = snap.lamps.map((l) => ({ ...l }));
    this.props = snap.props.map((p) => ({ ...p }));
    this.dummies = snap.dummies.map((d) => ({ ...d }));
    this.entities = snap.entities.map((e) => ({ ...e, ...(e.params ? { params: { ...e.params } } : {}) }));
    this.waypoints = snap.waypoints.map((wp) => ({ ...wp }));
    this.lookouts = snap.lookouts.map((lk) => ({ ...lk }));
    this.roads = { nodes: snap.roads.nodes.map((n) => ({ ...n })), edges: snap.roads.edges.map((e) => ({ ...e })) };
    if (!isSelectionValid(this, this.selected)) this.selected = null;
    this.touch();
  }

  /** Record current state before starting a user edit stroke/action. */
  pushUndo(): void {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(this.snapshot());
    if (this.redoStack.length > MAX_UNDO) this.redoStack.shift();
    this.restore(prev);
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.restore(next);
    return true;
  }

  private touch(): void {
    this.revision++;
    this.cachedValidation = null;
  }

  /** Create a clean blank walled arena with default Team A (west) and Team B (east) spawns. */
  resetBlank(w: number, h: number, name = "Custom Arena", fill: FloorMaterial = FLOOR.sand): void {
    const cw = Math.max(MIN_MAP_SIZE, Math.min(MAX_MAP_SIZE, Math.round(w)));
    const ch = Math.max(MIN_MAP_SIZE, Math.min(MAX_MAP_SIZE, Math.round(h)));
    this.w = cw;
    this.h = ch;
    this.name = name.trim() || "Custom Arena";
    this.id = slugifyId(this.name);
    this.seed = 1337;
    this.modes = [...FIGHT_MODES];
    this.radarRange = undefined;

    const n = cw * ch;
    this.solid = new Uint8Array(n);
    this.floor = new Uint8Array(n).fill(fill);
    this.wall = new Uint8Array(n).fill(WALL.sandstone);
    this.flags = new Uint8Array(n);

    for (let x = 0; x < cw; x++) {
      this.setBorderTile(x, 0);
      this.setBorderTile(x, ch - 1);
    }
    for (let y = 0; y < ch; y++) {
      this.setBorderTile(0, y);
      this.setBorderTile(cw - 1, y);
    }

    const midY = Math.floor(ch / 2);
    const leftX = Math.min(cw - 2, 3);
    const rightX = Math.max(1, cw - 4);
    this.spawns = [
      { x: leftX + 0.5, y: Math.max(1, midY - 1) + 0.5, team: 0 },
      { x: leftX + 0.5, y: Math.min(ch - 2, midY + 1) + 0.5, team: 0 },
      { x: rightX + 0.5, y: Math.max(1, midY - 1) + 0.5, team: 1 },
      { x: rightX + 0.5, y: Math.min(ch - 2, midY + 1) + 0.5, team: 1 },
    ];
    this.lamps = [];
    this.props = [];
    this.dummies = [];
    this.entities = [];
    this.waypoints = [{ x: Math.floor(cw / 2) + 0.5, y: midY + 0.5, route: "" }];
    this.lookouts = [];
    this.roads = NO_ROADS;
    this.selected = null;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.touch();
  }

  private setBorderTile(x: number, y: number): void {
    const i = this.index(x, y);
    this.solid[i] = SOLID.Tall;
    this.wall[i] = WALL.sandstone;
    this.floor[i] = FLOOR.paving;
    this.flags[i] = TILE_FLAG.Trim;
  }

  /** Load an existing MapDef (e.g. a shipped map template) into the editor. */
  loadFromMapDef(def: MapDef): void {
    const m = extractMapLayers(def);
    this.id = def.id;
    this.name = def.name;
    this.w = m.w;
    this.h = m.h;
    this.seed = m.seed;
    this.modes = def.modes ? [...def.modes] : [...FIGHT_MODES];
    this.radarRange = def.radarRange;
    this.solid = m.solid;
    this.floor = m.floor;
    this.wall = m.wall;
    this.flags = m.flags;
    this.spawns = m.spawns;
    this.lamps = m.lamps;
    this.props = m.props;
    this.dummies = m.dummies;
    this.entities = m.entities;
    this.waypoints = m.waypoints;
    this.lookouts = m.lookouts;
    this.roads = m.roads;
    this.selected = null;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.touch();
  }

  /** Parse a JSON Map Schema v2 string or object and load it into the editor. */
  loadFromJson(raw: unknown): void {
    const def = parseJsonMap(raw);
    this.loadFromMapDef(def);
  }

  // ------------------------------------------------------- tile operations ---

  sampleTile(tx: number, ty: number): TileSample | null {
    if (!this.inside(tx, ty)) return null;
    const i = this.index(tx, ty);
    const f = this.flags[i]!;
    return {
      solid: this.solid[i] as SolidKind,
      floor: this.floor[i] as FloorMaterial,
      wall: this.wall[i] as WallMaterial,
      covered: (f & TILE_FLAG.Covered) !== 0,
      flags: f,
    };
  }

  /** Copy tile properties at (tx, ty) into the active brush settings. */
  eyedrop(tx: number, ty: number): TileSample | null {
    const s = this.sampleTile(tx, ty);
    if (!s) return null;
    this.solidValue = s.solid;
    this.floorValue = s.floor;
    this.wallValue = s.wall;
    this.coveredValue = s.covered;
    return s;
  }

  private tileUpdateAt(tx: number, ty: number): EditorTileUpdate {
    const i = this.index(tx, ty);
    return {
      tx,
      ty,
      solid: this.solid[i] as SolidKind,
      floor: this.floor[i] as FloorMaterial,
      wall: this.wall[i] as WallMaterial,
      flags: this.flags[i]!,
    };
  }

  private applyLayerAt(tx: number, ty: number): boolean {
    if (!this.inside(tx, ty)) return false;
    const i = this.index(tx, ty);
    if (this.layer === "solid") {
      const nextWall = this.solidValue > SOLID.Floor ? this.wallValue : this.wall[i]!;
      const nextFlags = this.solidValue >= SOLID.Wall ? this.flags[i]! | TILE_FLAG.Trim : this.flags[i]! & ~TILE_FLAG.Trim;
      if (this.solid[i] === this.solidValue && this.wall[i] === nextWall && this.flags[i] === nextFlags) return false;
      this.solid[i] = this.solidValue;
      this.wall[i] = nextWall;
      this.flags[i] = nextFlags;
      return true;
    }
    if (this.layer === "floor") {
      if (this.floor[i] === this.floorValue) return false;
      this.floor[i] = this.floorValue;
      return true;
    }
    if (this.layer === "wall") {
      const nextSolid = this.solid[i] === SOLID.Floor ? SOLID.Wall : this.solid[i]!;
      if (this.wall[i] === this.wallValue && this.solid[i] === nextSolid) return false;
      this.wall[i] = this.wallValue;
      this.solid[i] = nextSolid;
      return true;
    }
    const cur = (this.flags[i]! & TILE_FLAG.Covered) !== 0;
    if (cur === this.coveredValue) return false;
    this.flags[i] = this.coveredValue ? this.flags[i]! | TILE_FLAG.Covered : this.flags[i]! & ~TILE_FLAG.Covered;
    return true;
  }

  /** Paint with the current brush size centered on `(tx, ty)`, returning every changed tile. */
  paintAtCollect(tx: number, ty: number): EditorTileUpdate[] {
    const start = -Math.floor((this.brushSize - 1) / 2);
    const out: EditorTileUpdate[] = [];
    for (let dy = 0; dy < this.brushSize; dy++) {
      for (let dx = 0; dx < this.brushSize; dx++) {
        const cx = tx + start + dx;
        const cy = ty + start + dy;
        if (this.applyLayerAt(cx, cy)) out.push(this.tileUpdateAt(cx, cy));
      }
    }
    if (out.length > 0) this.touch();
    return out;
  }

  /** Paint with the current brush size centered on `(tx, ty)`. */
  paintAt(tx: number, ty: number): boolean {
    return this.paintAtCollect(tx, ty).length > 0;
  }

  /** Fill an inclusive rectangle `(x0, y0)..(x1, y1)` and return every changed tile. */
  paintRectCollect(x0: number, y0: number, x1: number, y1: number, recordUndo = true): EditorTileUpdate[] {
    const minX = Math.max(0, Math.min(x0, x1));
    const maxX = Math.min(this.w - 1, Math.max(x0, x1));
    const minY = Math.max(0, Math.min(y0, y1));
    const maxY = Math.min(this.h - 1, Math.max(y0, y1));
    if (minX > maxX || minY > maxY) return [];
    if (recordUndo) this.pushUndo();
    const out: EditorTileUpdate[] = [];
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (this.applyLayerAt(x, y)) out.push(this.tileUpdateAt(x, y));
      }
    }
    if (out.length === 0 && recordUndo) this.undoStack.pop();
    if (out.length > 0) this.touch();
    return out;
  }

  /** Fill an inclusive rectangle `(x0, y0)..(x1, y1)` with the active layer/value. */
  paintRect(x0: number, y0: number, x1: number, y1: number, recordUndo = true): boolean {
    return this.paintRectCollect(x0, y0, x1, y1, recordUndo).length > 0;
  }

  /** Flood-fill contiguous tiles matching the seed tile and return every changed tile. */
  floodFillCollect(tx: number, ty: number, recordUndo = true): EditorTileUpdate[] {
    if (!this.inside(tx, ty)) return [];
    const startIdx = this.index(tx, ty);
    const keyOf = (idx: number): number => {
      if (this.layer === "solid") return this.solid[idx]!;
      if (this.layer === "floor") return this.solid[idx] === SOLID.Floor ? this.floor[idx]! : 100 + this.floor[idx]!;
      if (this.layer === "wall") return this.solid[idx] === SOLID.Floor ? -1 : this.wall[idx]!;
      return (this.flags[idx]! & TILE_FLAG.Covered) !== 0 ? 1 : 0;
    };
    const targetVal =
      this.layer === "solid"
        ? this.solidValue
        : this.layer === "floor"
          ? (this.solid[startIdx] === SOLID.Floor ? this.floorValue : 100 + this.floorValue)
          : this.layer === "wall"
            ? this.wallValue
            : this.coveredValue
              ? 1
              : 0;
    const seedKey = keyOf(startIdx);
    if (seedKey === targetVal) return [];

    if (recordUndo) this.pushUndo();
    const visited = new Uint8Array(this.w * this.h);
    const queue = new Int32Array(this.w * this.h);
    let head = 0;
    let tail = 0;
    visited[startIdx] = 1;
    queue[tail++] = startIdx;
    const out: EditorTileUpdate[] = [];

    while (head < tail) {
      const idx = queue[head++]!;
      const x = idx % this.w;
      const y = (idx - x) / this.w;
      if (this.applyLayerAt(x, y)) out.push(this.tileUpdateAt(x, y));
      if (x > 0 && !visited[idx - 1] && keyOf(idx - 1) === seedKey) {
        visited[idx - 1] = 1;
        queue[tail++] = idx - 1;
      }
      if (x + 1 < this.w && !visited[idx + 1] && keyOf(idx + 1) === seedKey) {
        visited[idx + 1] = 1;
        queue[tail++] = idx + 1;
      }
      if (y > 0 && !visited[idx - this.w] && keyOf(idx - this.w) === seedKey) {
        visited[idx - this.w] = 1;
        queue[tail++] = idx - this.w;
      }
      if (y + 1 < this.h && !visited[idx + this.w] && keyOf(idx + this.w) === seedKey) {
        visited[idx + this.w] = 1;
        queue[tail++] = idx + this.w;
      }
    }
    if (out.length === 0 && recordUndo) this.undoStack.pop();
    if (out.length > 0) this.touch();
    return out;
  }

  /** Flood-fill contiguous tiles matching the seed tile on the active layer. */
  floodFill(tx: number, ty: number, recordUndo = true): number {
    return this.floodFillCollect(tx, ty, recordUndo).length;
  }

  // ----------------------------------------- select / move / rotate / edit ---

  pickAt(wx: number, wy: number, radius = 0.85): SelectionRef | null {
    return pickObjectAt(this, wx, wy, radius);
  }

  selectAt(wx: number, wy: number, radius = 0.85): SelectionRef | null {
    this.selected = pickObjectAt(this, wx, wy, radius);
    return this.selected;
  }

  inspectSelected(): SelectedObjectView | null {
    return inspectObject(this, this.selected);
  }

  moveSelected(wx: number, wy: number, snap = this.gridSnap, recordUndo = false): boolean {
    if (!this.selected) return false;
    if (recordUndo) this.pushUndo();
    const moved = moveObject(this, this.selected, wx, wy, snap);
    if (!moved && recordUndo) this.undoStack.pop();
    if (moved) this.touch();
    return moved;
  }

  rotateSelected(deltaRad = Math.PI / 2, recordUndo = true): boolean {
    if (!this.selected) return false;
    if (recordUndo) this.pushUndo();
    const rotated = rotateObject(this, this.selected, deltaRad);
    if (!rotated && recordUndo) this.undoStack.pop();
    if (rotated) this.touch();
    return rotated;
  }

  updateSelected(patch: SelectedObjectPatch, recordUndo = true): boolean {
    if (!this.selected) return false;
    if (recordUndo) this.pushUndo();
    const updated = updateObject(this, this.selected, patch);
    if (!updated && recordUndo) this.undoStack.pop();
    if (updated) this.touch();
    return updated;
  }

  deleteSelected(recordUndo = true): boolean {
    if (!this.selected) return false;
    if (recordUndo) this.pushUndo();
    const removed = deleteObject(this, this.selected);
    if (!removed && recordUndo) {
      this.undoStack.pop();
      return false;
    }
    this.selected = null;
    this.touch();
    return true;
  }

  // ----------------------------------------------------- entity operations ---

  /** Place the active entity brush at tile `(tx, ty)` (centered at `tx + 0.5, ty + 0.5`). */
  placeEntity(tx: number, ty: number, recordUndo = true): boolean {
    if (!this.inside(tx, ty)) return false;
    const x = tx + 0.5;
    const y = ty + 0.5;
    if (recordUndo) this.pushUndo();
    const kind = this.entityKind;

    if (kind === "spawn-a" || kind === "spawn-b") {
      const team: Team = kind === "spawn-a" ? 0 : 1;
      this.spawns = this.spawns.filter((s) => Math.floor(s.x) !== tx || Math.floor(s.y) !== ty);
      this.spawns.push({ x, y, team, ...(this.entityAngle !== 0 ? { angle: this.entityAngle } : {}) });
      this.selected = { kind: "spawn", index: this.spawns.length - 1 };
    } else if (kind === "waypoint") {
      this.waypoints = this.waypoints.filter((wp) => Math.floor(wp.x) !== tx || Math.floor(wp.y) !== ty);
      this.waypoints.push({ x, y, route: "" });
      this.selected = { kind: "waypoint", index: this.waypoints.length - 1 };
    } else if (isLampKind(kind)) {
      this.lamps = this.lamps.filter((l) => Math.floor(l.x) !== tx || Math.floor(l.y) !== ty);
      this.lamps.push({ kind: kind as LampKind, x, y, ...(this.entityAngle !== 0 ? { rot: this.entityAngle } : {}) });
      this.selected = { kind: "lamp", index: this.lamps.length - 1 };
    } else if (kind === "rack") {
      this.props = this.props.filter((p) => Math.floor(p.x) !== tx || Math.floor(p.y) !== ty);
      this.props.push({ prop: "rack", x, y, rot: this.entityAngle, weapon: this.entityWeapon });
      this.selected = { kind: "prop", index: this.props.length - 1 };
    } else if (kind === "barrel" || kind === "palm" || kind === "well") {
      this.props = this.props.filter((p) => Math.floor(p.x) !== tx || Math.floor(p.y) !== ty);
      this.props.push({ prop: kind as PropKind, x, y, rot: this.entityAngle });
      this.selected = { kind: "prop", index: this.props.length - 1 };
    } else if (kind === "crate") {
      const i = this.index(tx, ty);
      this.solid[i] = SOLID.Low;
      this.wall[i] = WALL.crate;
    } else if (kind === "door") {
      this.solid[this.index(tx, ty)] = SOLID.Floor;
      this.entities = this.entities.filter((e) => !(e.kind === "door" && Math.floor(e.x) === tx && Math.floor(e.y) === ty));
      this.entities.push({ kind: "door", x, y, angle: this.entityAngle, params: { def: this.entityDoorDef } });
      this.selected = { kind: "entity", index: this.entities.length - 1 };
    } else if (kind === "site") {
      const label = this.entityLabel.trim() || "A";
      this.entities.push({ kind: "site", x, y, angle: 0, params: { name: label, w: this.entityRegionW, h: this.entityRegionH } });
      this.selected = { kind: "entity", index: this.entities.length - 1 };
    } else if (kind === "callout") {
      const label = this.entityLabel.trim() || "Mid";
      this.entities.push({ kind: "callout", x, y, angle: 0, params: { name: label, w: this.entityRegionW, h: this.entityRegionH } });
      this.selected = { kind: "entity", index: this.entities.length - 1 };
    } else if (kind === "buy-zone") {
      this.entities.push({ kind: "buy-zone", x, y, angle: 0, params: { team: this.entityTeam, w: this.entityRegionW, h: this.entityRegionH } });
      this.selected = { kind: "entity", index: this.entities.length - 1 };
    } else if (kind === "flag") {
      this.entities = this.entities.filter((e) => !(e.kind === "flag" && e.params?.team === this.entityTeam));
      this.entities.push({ kind: "flag", x, y, angle: this.entityAngle, params: { team: this.entityTeam } });
      this.selected = { kind: "entity", index: this.entities.length - 1 };
    } else if (kind === "beacon") {
      const label = this.entityLabel.trim() || "Beacon";
      this.entities.push({ kind: "beacon", x, y, angle: 0, params: { name: label } });
      this.selected = { kind: "entity", index: this.entities.length - 1 };
    }

    this.touch();
    return true;
  }

  /** Remove the closest entity/spawn/lamp/prop/waypoint/dummy within `radius` m of `(wx, wy)`. */
  removeEntityAt(wx: number, wy: number, radius = 0.85, recordUndo = true): boolean {
    type Hit = { dist: number; remove: () => void };
    let best: Hit | null = null;
    const consider = (x: number, y: number, remove: () => void, maxR = radius): void => {
      const d = Math.hypot(x - wx, y - wy);
      if (d <= maxR && (!best || d < best.dist)) best = { dist: d, remove };
    };

    this.spawns.forEach((s, idx) => consider(s.x, s.y, () => this.spawns.splice(idx, 1)));
    this.lamps.forEach((l, idx) => consider(l.x, l.y, () => this.lamps.splice(idx, 1)));
    this.props.forEach((p, idx) => consider(p.x, p.y, () => this.props.splice(idx, 1)));
    this.dummies.forEach((d, idx) => consider(d.x, d.y, () => this.dummies.splice(idx, 1)));
    this.waypoints.forEach((wp, idx) => consider(wp.x, wp.y, () => this.waypoints.splice(idx, 1)));
    this.entities.forEach((e, idx) => consider(e.x, e.y, () => this.entities.splice(idx, 1), 1.1));

    if (!best) return false;
    if (recordUndo) this.pushUndo();
    (best as Hit).remove();
    if (!isSelectionValid(this, this.selected)) this.selected = null;
    this.touch();
    return true;
  }

  // ------------------------------------------------------- export & check ---

  toJsonMap(): JsonMapV2 {
    return {
      version: JSON_MAP_VERSION,
      id: this.id.trim() || "custom-map",
      name: this.name.trim() || "Custom Map",
      w: this.w,
      h: this.h,
      seed: this.seed,
      ...(this.modes.length > 0 ? { modes: [...this.modes] } : {}),
      ...(this.radarRange !== undefined ? { radarRange: this.radarRange } : {}),
      tiles: {
        solid: encodeRle(this.solid),
        floor: encodeRle(this.floor),
        wall: encodeRle(this.wall),
        flags: encodeRle(this.flags),
      },
      spawns: this.spawns.map((s) => ({ ...s })),
      lamps: this.lamps.map((l) => ({ ...l })),
      ...(this.props.length > 0 ? { props: this.props.map((p) => ({ ...p })) } : {}),
      ...(this.dummies.length > 0 ? { dummies: this.dummies.map((d) => ({ ...d })) } : {}),
      entities: this.entities.map((e) => ({ ...e, ...(e.params ? { params: { ...e.params } } : {}) })),
      waypoints: this.waypoints.map((wp) => ({ ...wp })),
      ...(this.lookouts.length > 0 ? { lookouts: this.lookouts.map((l) => ({ ...l })) } : {}),
      ...(this.roads.nodes.length > 0 || this.roads.edges.length > 0 ? { roads: this.roads } : {}),
    };
  }

  toMapDef(): MapDef {
    return this.buildMapDef(false);
  }

  /**
   * Build a parse-safe `MapDef` for the live WebGL2 editor backdrop even if
   * the user temporarily removed all spawns while editing.
   */
  toPreviewMapDef(): MapDef {
    return this.buildMapDef(true);
  }

  private buildMapDef(preview: boolean): MapDef {
    const clampX = (x: number): number => Math.max(0.05, Math.min(this.w - 0.05, x));
    const clampY = (y: number): number => Math.max(0.05, Math.min(this.h - 0.05, y));
    const props: PropSpec[] = [
      ...this.lamps.map((l) => ({
        prop: l.kind as PropKind,
        x: preview ? clampX(l.x) : l.x,
        y: preview ? clampY(l.y) : l.y,
        ...(l.rot !== undefined ? { rot: l.rot } : {}),
        ...(l.scale !== undefined ? { scale: l.scale } : {}),
        ...(l.circuit !== undefined ? { circuit: l.circuit } : {}),
      })),
      ...this.props.map((p) => (preview ? { ...p, x: clampX(p.x), y: clampY(p.y) } : p)),
    ];
    const spawns: readonly JsonSpawn[] =
      preview && this.spawns.length === 0
        ? [{ x: Math.floor(this.w / 2) + 0.5, y: Math.floor(this.h / 2) + 0.5, team: 0 }]
        : this.spawns;
    const entities = preview ? this.entities.map((e) => ({ ...e, x: clampX(e.x), y: clampY(e.y) })) : this.entities;
    return buildMapDefFromLayers({
      id: this.id.trim() || "custom-map",
      name: this.name.trim() || "Custom Map",
      w: this.w,
      h: this.h,
      solid: this.solid,
      floor: this.floor,
      wall: this.wall,
      flags: this.flags,
      spawns,
      props,
      dummies: this.dummies,
      waypoints: this.waypoints,
      entities,
      seed: this.seed,
      ...(this.modes.length > 0 ? { modes: this.modes } : {}),
      ...(this.radarRange !== undefined ? { radarRange: this.radarRange } : {}),
      ...(this.lookouts.length > 0 ? { lookouts: this.lookouts } : {}),
      ...(this.roads.nodes.length > 0 || this.roads.edges.length > 0 ? { roads: this.roads } : {}),
    });
  }

  validate(): MapValidationResult {
    if (!this.cachedValidation) this.cachedValidation = validateMapDef(this.toMapDef());
    return this.cachedValidation;
  }
}
