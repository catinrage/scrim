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
  cloneSelection,
  deleteObjects,
  hasSelection,
  inspectObject,
  isSelectionValid,
  moveObject,
  objectPosition,
  pasteClipboard,
  pickObjectAt,
  pickObjectsInBox,
  rotateObject,
  sameSelection,
  selectionKey,
  updateObject,
  type ClipboardItem,
  type SelectedObjectPatch,
  type SelectedObjectView,
  type SelectionRef,
} from "./selection";
import {
  mirrorAngle,
  mirrorPoint,
  mirrorSiteLabel,
  mirrorTeam,
  mirrorTile,
  nextSymmetryMode,
  type SymmetryMode,
} from "./symmetry";

export type { ClipboardItem, SelectedObjectPatch, SelectedObjectView, SelectionKind, SelectionRef } from "./selection";
export type { SymmetryMode } from "./symmetry";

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
  | "pickup"
  | "humvee"
  | "quad"
  | "rack"
  | "door"
  | "barrel"
  | "palm"
  | "well"
  | "awning"
  | "sign"
  | "vent"
  | "dome"
  | "crate"
  | "sandbag"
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
  symmetry: SymmetryMode = "off";
  readonly gizmos: GizmoVisibility = { spawns: true, lights: true, objects: true, regions: true, waypoints: true };

  // Active selection (single or multi-select) & clipboard for Copy/Paste/Duplicate.
  selection: SelectionRef[] = [];
  clipboard: ClipboardItem[] = [];
  private pasteCount = 0;

  get selected(): SelectionRef | null {
    return this.selection.length > 0 ? this.selection[this.selection.length - 1]! : null;
  }

  set selected(ref: SelectionRef | null) {
    this.selection = ref ? [ref] : [];
  }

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
    this.selection = this.selection.filter((ref) => isSelectionValid(this, ref));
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

  /** Cycle symmetry editing mode: off → x → y → point180 → off. */
  cycleSymmetry(): SymmetryMode {
    this.symmetry = nextSymmetryMode(this.symmetry);
    return this.symmetry;
  }

  /** Paint with the current brush size centered on `(tx, ty)`, applying active symmetry, returning every changed tile. */
  paintAtCollect(tx: number, ty: number): EditorTileUpdate[] {
    const start = -Math.floor((this.brushSize - 1) / 2);
    const out: EditorTileUpdate[] = [];
    const seen = new Set<number>();
    const paintOne = (cx: number, cy: number): void => {
      if (!this.inside(cx, cy)) return;
      const idx = this.index(cx, cy);
      if (seen.has(idx)) return;
      seen.add(idx);
      if (this.applyLayerAt(cx, cy)) out.push(this.tileUpdateAt(cx, cy));
    };
    for (let dy = 0; dy < this.brushSize; dy++) {
      for (let dx = 0; dx < this.brushSize; dx++) {
        const cx = tx + start + dx;
        const cy = ty + start + dy;
        paintOne(cx, cy);
        const mirrored = mirrorTile(cx, cy, this.w, this.h, this.symmetry);
        if (mirrored) paintOne(mirrored.tx, mirrored.ty);
      }
    }
    if (out.length > 0) this.touch();
    return out;
  }

  /** Paint with the current brush size centered on `(tx, ty)`. */
  paintAt(tx: number, ty: number): boolean {
    return this.paintAtCollect(tx, ty).length > 0;
  }

  /** Fill an inclusive rectangle `(x0, y0)..(x1, y1)` (with active symmetry) and return every changed tile. */
  paintRectCollect(x0: number, y0: number, x1: number, y1: number, recordUndo = true): EditorTileUpdate[] {
    const minX = Math.max(0, Math.min(x0, x1));
    const maxX = Math.min(this.w - 1, Math.max(x0, x1));
    const minY = Math.max(0, Math.min(y0, y1));
    const maxY = Math.min(this.h - 1, Math.max(y0, y1));
    if (minX > maxX || minY > maxY) return [];
    if (recordUndo) this.pushUndo();
    const out: EditorTileUpdate[] = [];
    const seen = new Set<number>();
    const paintOne = (cx: number, cy: number): void => {
      if (!this.inside(cx, cy)) return;
      const idx = this.index(cx, cy);
      if (seen.has(idx)) return;
      seen.add(idx);
      if (this.applyLayerAt(cx, cy)) out.push(this.tileUpdateAt(cx, cy));
    };
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        paintOne(x, y);
        const mirrored = mirrorTile(x, y, this.w, this.h, this.symmetry);
        if (mirrored) paintOne(mirrored.tx, mirrored.ty);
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

  /** Flood-fill contiguous tiles matching the seed tile (plus mirrored tiles when symmetry is active). */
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
    const filledCoords: { x: number; y: number }[] = [];

    while (head < tail) {
      const idx = queue[head++]!;
      const x = idx % this.w;
      const y = (idx - x) / this.w;
      filledCoords.push({ x, y });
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

    const out: EditorTileUpdate[] = [];
    const seen = new Set<number>();
    const paintOne = (cx: number, cy: number): void => {
      if (!this.inside(cx, cy)) return;
      const i = this.index(cx, cy);
      if (seen.has(i)) return;
      seen.add(i);
      if (this.applyLayerAt(cx, cy)) out.push(this.tileUpdateAt(cx, cy));
    };
    for (const c of filledCoords) {
      paintOne(c.x, c.y);
      const mirrored = mirrorTile(c.x, c.y, this.w, this.h, this.symmetry);
      if (mirrored) paintOne(mirrored.tx, mirrored.ty);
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

  isSelected(ref: SelectionRef | null): boolean {
    return hasSelection(this.selection, ref);
  }

  selectAt(wx: number, wy: number, radius = 0.85): SelectionRef | null {
    const hit = pickObjectAt(this, wx, wy, radius);
    this.selected = hit;
    return hit;
  }

  /** Shift+Click toggle: add `hit` to `selection` if absent, or remove it if already selected. */
  toggleSelectAt(wx: number, wy: number, radius = 0.85): SelectionRef | null {
    const hit = pickObjectAt(this, wx, wy, radius);
    if (!hit) return null;
    const idx = this.selection.findIndex((r) => sameSelection(r, hit));
    if (idx >= 0) {
      this.selection.splice(idx, 1);
    } else {
      this.selection.push(hit);
    }
    return hit;
  }

  /** Marquee box selection: selects every object whose center lies in `(x0, y0)..(x1, y1)`. */
  selectInBox(x0: number, y0: number, x1: number, y1: number, additive = false): SelectionRef[] {
    const picked = pickObjectsInBox(this, x0, y0, x1, y1);
    if (!additive) {
      this.selection = picked;
    } else {
      const seen = new Set(this.selection.map(selectionKey));
      for (const ref of picked) {
        const key = selectionKey(ref);
        if (!seen.has(key)) {
          seen.add(key);
          this.selection.push(ref);
        }
      }
    }
    return [...this.selection];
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

  /** Move all currently selected objects together by `(dx, dy)` (preserving relative layout). */
  moveSelectionBy(dx: number, dy: number, snap = this.gridSnap, recordUndo = false): boolean {
    if (this.selection.length === 0) return false;
    if (recordUndo) this.pushUndo();
    let any = false;
    for (const ref of this.selection) {
      const pos = objectPosition(this, ref);
      if (!pos) continue;
      if (moveObject(this, ref, pos.x + dx, pos.y + dy, snap)) any = true;
    }
    if (!any && recordUndo) this.undoStack.pop();
    if (any) this.touch();
    return any;
  }

  /** Move all currently selected objects relative to captured drag start positions. */
  moveSelectionFromAnchors(
    anchors: ReadonlyMap<string, { readonly x: number; readonly y: number }>,
    dx: number,
    dy: number,
    snap = this.gridSnap,
  ): boolean {
    if (this.selection.length === 0) return false;
    let any = false;
    for (const ref of this.selection) {
      const base = anchors.get(selectionKey(ref));
      if (!base) continue;
      if (moveObject(this, ref, base.x + dx, base.y + dy, snap)) any = true;
    }
    if (any) this.touch();
    return any;
  }

  rotateSelected(deltaRad = Math.PI / 2, recordUndo = true): boolean {
    if (this.selection.length === 0) return false;
    if (recordUndo) this.pushUndo();
    let any = false;
    for (const ref of this.selection) {
      if (rotateObject(this, ref, deltaRad)) any = true;
    }
    if (!any && recordUndo) this.undoStack.pop();
    if (any) this.touch();
    return any;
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
    if (this.selection.length === 0) return false;
    if (recordUndo) this.pushUndo();
    const removed = deleteObjects(this, this.selection);
    if (removed === 0) {
      if (recordUndo) this.undoStack.pop();
      return false;
    }
    this.selection = [];
    this.touch();
    return true;
  }

  /** Copy all currently selected objects into the internal clipboard. Returns copied item count. */
  copySelected(): number {
    const items = cloneSelection(this, this.selection);
    if (items.length === 0) return 0;
    this.clipboard = items;
    this.pasteCount = 0;
    return items.length;
  }

  /** Paste clipboard objects cleanly inside map bounds, selecting the newly pasted objects. */
  pasteClipboard(offsetX?: number, offsetY?: number, recordUndo = true): SelectionRef[] {
    if (this.clipboard.length === 0) return [];
    if (recordUndo) this.pushUndo();
    this.pasteCount++;
    const ox = offsetX ?? this.pasteCount;
    const oy = offsetY ?? this.pasteCount;
    const pasted = pasteClipboard(this, this.clipboard, ox, oy);
    if (pasted.length === 0) {
      if (recordUndo) this.undoStack.pop();
      return [];
    }
    this.selection = pasted;
    this.touch();
    return pasted;
  }

  /** Duplicate all currently selected objects in one undoable step, selecting the new copies. */
  duplicateSelected(offsetX = 1, offsetY = 1, recordUndo = true): SelectionRef[] {
    const items = cloneSelection(this, this.selection);
    if (items.length === 0) return [];
    if (recordUndo) this.pushUndo();
    const pasted = pasteClipboard(this, items, offsetX, offsetY);
    if (pasted.length === 0) {
      if (recordUndo) this.undoStack.pop();
      return [];
    }
    this.selection = pasted;
    this.touch();
    return pasted;
  }

  // ----------------------------------------------------- entity operations ---

  private placeSingleEntity(
    tx: number,
    ty: number,
    kind: EntityBrushKind,
    angle: number,
    teamOverride: Team | null,
    labelOverride: string | null,
  ): SelectionRef | null {
    const x = tx + 0.5;
    const y = ty + 0.5;

    if (kind === "spawn-a" || kind === "spawn-b") {
      const team: Team = teamOverride ?? (kind === "spawn-a" ? 0 : 1);
      this.spawns = this.spawns.filter((s) => Math.floor(s.x) !== tx || Math.floor(s.y) !== ty);
      this.spawns.push({ x, y, team, ...(angle !== 0 ? { angle } : {}) });
      return { kind: "spawn", index: this.spawns.length - 1 };
    }
    if (kind === "waypoint") {
      this.waypoints = this.waypoints.filter((wp) => Math.floor(wp.x) !== tx || Math.floor(wp.y) !== ty);
      this.waypoints.push({ x, y, route: "" });
      return { kind: "waypoint", index: this.waypoints.length - 1 };
    }
    if (isLampKind(kind)) {
      this.lamps = this.lamps.filter((l) => Math.floor(l.x) !== tx || Math.floor(l.y) !== ty);
      this.lamps.push({ kind: kind as LampKind, x, y, ...(angle !== 0 ? { rot: angle } : {}) });
      return { kind: "lamp", index: this.lamps.length - 1 };
    }
    if (kind === "pickup" || kind === "humvee" || kind === "quad") {
      this.entities = this.entities.filter((e) => !(e.kind === kind && Math.floor(e.x) === tx && Math.floor(e.y) === ty));
      this.entities.push({ kind, x, y, angle });
      return { kind: "entity", index: this.entities.length - 1 };
    }
    if (kind === "rack") {
      this.props = this.props.filter((p) => Math.floor(p.x) !== tx || Math.floor(p.y) !== ty);
      this.props.push({ prop: "rack", x, y, rot: angle, weapon: this.entityWeapon });
      return { kind: "prop", index: this.props.length - 1 };
    }
    if (kind === "barrel" || kind === "palm" || kind === "well" || kind === "awning" || kind === "vent" || kind === "dome") {
      this.props = this.props.filter((p) => Math.floor(p.x) !== tx || Math.floor(p.y) !== ty);
      this.props.push({ prop: kind as PropKind, x, y, rot: angle });
      return { kind: "prop", index: this.props.length - 1 };
    }
    if (kind === "sign") {
      const label = (labelOverride ?? this.entityLabel).trim() || "25";
      this.props = this.props.filter((p) => Math.floor(p.x) !== tx || Math.floor(p.y) !== ty);
      this.props.push({ prop: "sign", x, y, rot: angle, label });
      return { kind: "prop", index: this.props.length - 1 };
    }
    if (kind === "crate") {
      const i = this.index(tx, ty);
      this.solid[i] = SOLID.Low;
      this.wall[i] = WALL.crate;
      return null;
    }
    if (kind === "sandbag") {
      const i = this.index(tx, ty);
      this.solid[i] = SOLID.Low;
      this.wall[i] = WALL.sandbag;
      return null;
    }
    if (kind === "door") {
      this.solid[this.index(tx, ty)] = SOLID.Floor;
      this.entities = this.entities.filter((e) => !(e.kind === "door" && Math.floor(e.x) === tx && Math.floor(e.y) === ty));
      this.entities.push({ kind: "door", x, y, angle, params: { def: this.entityDoorDef } });
      return { kind: "entity", index: this.entities.length - 1 };
    }
    if (kind === "site") {
      const label = (labelOverride ?? this.entityLabel).trim() || "A";
      this.entities.push({ kind: "site", x, y, angle: 0, params: { name: label, w: this.entityRegionW, h: this.entityRegionH } });
      return { kind: "entity", index: this.entities.length - 1 };
    }
    if (kind === "callout") {
      const label = (labelOverride ?? this.entityLabel).trim() || "Mid";
      this.entities.push({ kind: "callout", x, y, angle: 0, params: { name: label, w: this.entityRegionW, h: this.entityRegionH } });
      return { kind: "entity", index: this.entities.length - 1 };
    }
    if (kind === "buy-zone") {
      const team = teamOverride ?? this.entityTeam;
      this.entities.push({ kind: "buy-zone", x, y, angle: 0, params: { team, w: this.entityRegionW, h: this.entityRegionH } });
      return { kind: "entity", index: this.entities.length - 1 };
    }
    if (kind === "flag") {
      const team = teamOverride ?? this.entityTeam;
      this.entities = this.entities.filter((e) => !(e.kind === "flag" && e.params?.team === team));
      this.entities.push({ kind: "flag", x, y, angle, params: { team } });
      return { kind: "entity", index: this.entities.length - 1 };
    }
    if (kind === "beacon") {
      const label = (labelOverride ?? this.entityLabel).trim() || "Beacon";
      this.entities.push({ kind: "beacon", x, y, angle: 0, params: { name: label } });
      return { kind: "entity", index: this.entities.length - 1 };
    }
    return null;
  }

  /** Place the active entity brush at tile `(tx, ty)` (and its mirrored counterpart when symmetry is active). */
  placeEntity(tx: number, ty: number, recordUndo = true): boolean {
    if (!this.inside(tx, ty)) return false;
    if (recordUndo) this.pushUndo();
    const kind = this.entityKind;

    const primaryRef = this.placeSingleEntity(tx, ty, kind, this.entityAngle, null, null);
    const mirrored = mirrorTile(tx, ty, this.w, this.h, this.symmetry);
    let mirroredRef: SelectionRef | null = null;
    if (mirrored) {
      const mAngle = mirrorAngle(this.entityAngle, this.symmetry);
      const baseTeam: Team | null =
        kind === "spawn-a"
          ? 0
          : kind === "spawn-b"
            ? 1
            : kind === "flag" || kind === "buy-zone"
              ? this.entityTeam
              : null;
      const mTeam = baseTeam !== null ? mirrorTeam(baseTeam, this.symmetry) : null;
      const mLabel = kind === "site" ? mirrorSiteLabel(this.entityLabel.trim() || "A", this.symmetry) : null;
      mirroredRef = this.placeSingleEntity(mirrored.tx, mirrored.ty, kind, mAngle, mTeam, mLabel);
    }

    if (primaryRef) {
      // Keep primary selected (and mirrored if placed); if primary was shifted by a filter, re-resolve cleanly.
      this.selection = mirroredRef ? [primaryRef, mirroredRef] : [primaryRef];
      this.selection = this.selection.filter((r) => isSelectionValid(this, r));
    }

    this.touch();
    return true;
  }

  private removeSingleEntityAt(wx: number, wy: number, radius: number): boolean {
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
    this.entities.forEach((e, idx) => consider(e.x, e.y, () => this.entities.splice(idx, 1), Math.max(radius, 1.1)));

    if (!best) return false;
    (best as Hit).remove();
    return true;
  }

  /** Remove the closest entity/spawn/lamp/prop/waypoint/dummy within `radius` m of `(wx, wy)` (and mirrored counterpart). */
  removeEntityAt(wx: number, wy: number, radius = 0.85, recordUndo = true): boolean {
    const snapBefore = recordUndo ? this.snapshot() : null;
    const removedPrimary = this.removeSingleEntityAt(wx, wy, radius);
    const mirrored = mirrorPoint(wx, wy, this.w, this.h, this.symmetry);
    const removedMirrored = mirrored ? this.removeSingleEntityAt(mirrored.x, mirrored.y, radius) : false;

    if (!removedPrimary && !removedMirrored) return false;
    if (snapBefore) {
      this.undoStack.push(snapBefore);
      if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
      this.redoStack.length = 0;
    }
    this.selection = this.selection.filter((r) => isSelectionValid(this, r));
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
