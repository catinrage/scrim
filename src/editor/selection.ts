/**
 * Pure, DOM-free selection, picking, movement, rotation, deletion, and
 * property-inspection operations for Scrim Hammer objects (spawns, lamps,
 * props, dummies, waypoints, doors, flags, beacons, and regions).
 */
import type { JsonLamp, JsonSpawn, LampKind } from "../maps/json-map";
import type { EntityPlacement } from "../sim/map-placements";
import { PROP_INFO, type DummyPlacement, type PropKind, type PropSpec, type Waypoint } from "../sim/map-types";
import type { Team } from "../sim/types";

export type SelectionKind = "spawn" | "lamp" | "prop" | "dummy" | "waypoint" | "entity";

export interface SelectionRef {
  readonly kind: SelectionKind;
  readonly index: number;
}

export interface SelectableCollections {
  readonly w: number;
  readonly h: number;
  spawns: JsonSpawn[];
  lamps: JsonLamp[];
  props: PropSpec[];
  dummies: DummyPlacement[];
  waypoints: Waypoint[];
  entities: EntityPlacement[];
}

export interface SelectedObjectView {
  readonly ref: SelectionRef;
  readonly title: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly canRotate: boolean;
  readonly team?: Team;
  readonly lampKind?: LampKind;
  readonly propKind?: PropKind;
  readonly entityKind?: string;
  readonly scale?: number;
  readonly circuit?: string;
  readonly weapon?: string;
  readonly doorDef?: string;
  readonly label?: string;
  readonly w?: number;
  readonly h?: number;
  readonly route?: string;
  readonly lightRadius?: number;
}

export interface SelectedObjectPatch {
  readonly x?: number;
  readonly y?: number;
  readonly angle?: number;
  readonly team?: Team;
  readonly lampKind?: LampKind;
  readonly scale?: number;
  readonly circuit?: string;
  readonly weapon?: string;
  readonly doorDef?: string;
  readonly label?: string;
  readonly w?: number;
  readonly h?: number;
  readonly route?: string;
}

export const REGION_ENTITY_KINDS: ReadonlySet<string> = new Set(["site", "buy-zone", "callout", "base"]);
export const VEHICLE_ENTITY_KINDS: ReadonlySet<string> = new Set(["pickup", "humvee", "quad", "car", "tank"]);

export type ClipboardItem =
  | { readonly kind: "spawn"; readonly data: JsonSpawn }
  | { readonly kind: "lamp"; readonly data: JsonLamp }
  | { readonly kind: "prop"; readonly data: PropSpec }
  | { readonly kind: "dummy"; readonly data: DummyPlacement }
  | { readonly kind: "waypoint"; readonly data: Waypoint }
  | { readonly kind: "entity"; readonly data: EntityPlacement };

export function sameSelection(a: SelectionRef | null, b: SelectionRef | null): boolean {
  return a !== null && b !== null && a.kind === b.kind && a.index === b.index;
}

export function selectionKey(ref: SelectionRef): string {
  return `${ref.kind}:${ref.index}`;
}

export function hasSelection(list: readonly SelectionRef[], ref: SelectionRef | null): boolean {
  return ref !== null && list.some((r) => r.kind === ref.kind && r.index === ref.index);
}

export function isSelectionValid(col: SelectableCollections, ref: SelectionRef | null): ref is SelectionRef {
  if (!ref || ref.index < 0) return false;
  switch (ref.kind) {
    case "spawn":
      return ref.index < col.spawns.length;
    case "lamp":
      return ref.index < col.lamps.length;
    case "prop":
      return ref.index < col.props.length;
    case "dummy":
      return ref.index < col.dummies.length;
    case "waypoint":
      return ref.index < col.waypoints.length;
    case "entity":
      return ref.index < col.entities.length;
  }
}

/** Map a selected lamp/prop reference to its index in `sim.map.data.props` (lamps first, then props). */
export function livePropIndex(col: Pick<SelectableCollections, "lamps" | "props">, ref: SelectionRef | null): number | null {
  if (!ref) return null;
  if (ref.kind === "lamp" && ref.index >= 0 && ref.index < col.lamps.length) return ref.index;
  if (ref.kind === "prop" && ref.index >= 0 && ref.index < col.props.length) return col.lamps.length + ref.index;
  return null;
}

/** Normalize angle into (-PI, PI] for crisp Inspector readouts. */
export function normalizeAngle(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

function clampCoord(val: number, limit: number): number {
  return Math.max(0.25, Math.min(Math.max(0.5, limit - 0.25), val));
}

function snapCoord(val: number, limit: number): number {
  return Math.max(0.5, Math.min(Math.max(0.5, limit - 0.5), Math.floor(val) + 0.5));
}

/** Region dimensions (m) for a region entity placement. */
export function regionSizeOf(e: EntityPlacement): { w: number; h: number } {
  const p = e.params ?? {};
  const rw = typeof p.w === "number" ? p.w : (typeof p.radius === "number" ? p.radius * 2 : 6);
  const rh = typeof p.h === "number" ? p.h : rw;
  return { w: rw, h: rh };
}

/**
 * Pick the object under world point `(wx, wy)`. Point objects (spawns, lamps,
 * props, doors, flags, beacons, dummies, waypoints) take priority over larger
 * background region boxes so items inside a bomb site or buy zone remain easy
 * to select.
 */
export function pickObjectAt(col: SelectableCollections, wx: number, wy: number, radius = 0.85): SelectionRef | null {
  let bestPoint: { ref: SelectionRef; dist: number } | null = null;
  const checkPoint = (ref: SelectionRef, x: number, y: number, maxR = radius): void => {
    const d = Math.hypot(x - wx, y - wy);
    if (d <= maxR && (!bestPoint || d < bestPoint.dist)) bestPoint = { ref, dist: d };
  };

  col.spawns.forEach((s, index) => checkPoint({ kind: "spawn", index }, s.x, s.y));
  col.lamps.forEach((l, index) => checkPoint({ kind: "lamp", index }, l.x, l.y));
  col.props.forEach((p, index) => checkPoint({ kind: "prop", index }, p.x, p.y));
  col.dummies.forEach((d, index) => checkPoint({ kind: "dummy", index }, d.x, d.y));
  col.waypoints.forEach((wp, index) => checkPoint({ kind: "waypoint", index }, wp.x, wp.y));
  col.entities.forEach((e, index) => {
    if (!REGION_ENTITY_KINDS.has(e.kind)) {
      const r = VEHICLE_ENTITY_KINDS.has(e.kind) ? Math.max(radius, 1.65) : Math.max(radius, 0.95);
      checkPoint({ kind: "entity", index }, e.x, e.y, r);
    }
  });
  if (bestPoint) return (bestPoint as { ref: SelectionRef; dist: number }).ref;

  // Fall back to region bounding boxes (smallest area wins on overlap).
  let bestRegion: { ref: SelectionRef; area: number; dist: number } | null = null;
  col.entities.forEach((e, index) => {
    if (!REGION_ENTITY_KINDS.has(e.kind)) return;
    const { w, h } = regionSizeOf(e);
    if (Math.abs(wx - e.x) <= w / 2 && Math.abs(wy - e.y) <= h / 2) {
      const area = w * h;
      const dist = Math.hypot(wx - e.x, wy - e.y);
      if (!bestRegion || area < bestRegion.area || (area === bestRegion.area && dist < bestRegion.dist)) {
        bestRegion = { ref: { kind: "entity", index }, area, dist };
      }
    }
  });
  return bestRegion ? (bestRegion as { ref: SelectionRef }).ref : null;
}

/** Build an inspector view model for the selected object. */
export function inspectObject(col: SelectableCollections, ref: SelectionRef | null): SelectedObjectView | null {
  if (!isSelectionValid(col, ref)) return null;
  switch (ref.kind) {
    case "spawn": {
      const s = col.spawns[ref.index]!;
      const fallbackAngle = Math.atan2(col.h / 2 - s.y, col.w / 2 - s.x);
      return {
        ref,
        title: s.team === 0 ? "Team A Spawn" : s.team === 1 ? "Team B Spawn" : `Team ${s.team} Spawn`,
        x: s.x,
        y: s.y,
        angle: s.angle ?? fallbackAngle,
        canRotate: true,
        team: s.team,
      };
    }
    case "lamp": {
      const l = col.lamps[ref.index]!;
      const light = PROP_INFO[l.kind].light;
      const scale = l.scale ?? 1;
      return {
        ref,
        title: `Lamp · ${l.kind}`,
        x: l.x,
        y: l.y,
        angle: l.rot ?? 0,
        canRotate: true,
        lampKind: l.kind,
        scale,
        ...(l.circuit !== undefined ? { circuit: l.circuit } : {}),
        ...(light ? { lightRadius: light.radius * scale } : {}),
      };
    }
    case "prop": {
      const p = col.props[ref.index]!;
      return {
        ref,
        title: p.prop === "rack" ? "Weapon Rack" : `Prop · ${p.prop}`,
        x: p.x,
        y: p.y,
        angle: p.rot ?? 0,
        canRotate: true,
        propKind: p.prop,
        scale: p.scale ?? 1,
        ...(p.weapon !== undefined ? { weapon: p.weapon } : {}),
        ...(p.prop === "sign" ? { label: p.label ?? "" } : p.label !== undefined ? { label: p.label } : {}),
      };
    }
    case "dummy": {
      const d = col.dummies[ref.index]!;
      return {
        ref,
        title: "Target Dummy",
        x: d.x,
        y: d.y,
        angle: d.facing,
        canRotate: true,
      };
    }
    case "waypoint": {
      const wp = col.waypoints[ref.index]!;
      return {
        ref,
        title: "Bot Waypoint",
        x: wp.x,
        y: wp.y,
        angle: 0,
        canRotate: false,
        route: wp.route,
      };
    }
    case "entity": {
      const e = col.entities[ref.index]!;
      const p = e.params ?? {};
      const isRegion = REGION_ENTITY_KINDS.has(e.kind);
      const isVehicle = VEHICLE_ENTITY_KINDS.has(e.kind);
      const { w, h } = isRegion ? regionSizeOf(e) : { w: 0, h: 0 };
      const title = isVehicle
        ? `Vehicle · ${e.kind[0]!.toUpperCase()}${e.kind.slice(1)}`
        : `Entity · ${e.kind}`;
      return {
        ref,
        title,
        x: e.x,
        y: e.y,
        angle: e.angle,
        canRotate: !isRegion,
        entityKind: e.kind,
        ...(e.kind === "door" ? { doorDef: typeof p.def === "string" ? p.def : "wooden-door" } : {}),
        ...(e.kind === "flag" || e.kind === "buy-zone" ? { team: (typeof p.team === "number" ? p.team : 0) as Team } : {}),
        ...(isVehicle && typeof p.team === "number" ? { team: p.team as Team } : {}),
        ...(e.kind === "site" || e.kind === "callout" || e.kind === "beacon" ? { label: typeof p.name === "string" ? p.name : "" } : {}),
        ...(isRegion ? { w, h } : {}),
      };
    }
  }
}

/** Move a selected object to `(wx, wy)` (clamped to map bounds, optionally snapped to tile center). */
export function moveObject(col: SelectableCollections, ref: SelectionRef, wx: number, wy: number, snap: boolean): boolean {
  if (!isSelectionValid(col, ref)) return false;
  const nx = snap ? snapCoord(wx, col.w) : clampCoord(wx, col.w);
  const ny = snap ? snapCoord(wy, col.h) : clampCoord(wy, col.h);
  const round = (v: number): number => Math.round(v * 100) / 100;
  const x = round(nx);
  const y = round(ny);

  switch (ref.kind) {
    case "spawn": {
      const cur = col.spawns[ref.index]!;
      if (cur.x === x && cur.y === y) return false;
      col.spawns[ref.index] = { ...cur, x, y };
      return true;
    }
    case "lamp": {
      const cur = col.lamps[ref.index]!;
      if (cur.x === x && cur.y === y) return false;
      col.lamps[ref.index] = { ...cur, x, y };
      return true;
    }
    case "prop": {
      const cur = col.props[ref.index]!;
      if (cur.x === x && cur.y === y) return false;
      col.props[ref.index] = { ...cur, x, y };
      return true;
    }
    case "dummy": {
      const cur = col.dummies[ref.index]!;
      if (cur.x === x && cur.y === y) return false;
      col.dummies[ref.index] = { ...cur, x, y };
      return true;
    }
    case "waypoint": {
      const cur = col.waypoints[ref.index]!;
      if (cur.x === x && cur.y === y) return false;
      col.waypoints[ref.index] = { ...cur, x, y };
      return true;
    }
    case "entity": {
      const cur = col.entities[ref.index]!;
      if (cur.x === x && cur.y === y) return false;
      col.entities[ref.index] = { ...cur, x, y };
      return true;
    }
  }
}

/** Rotate a selected object by `deltaRad` radians. */
export function rotateObject(col: SelectableCollections, ref: SelectionRef, deltaRad: number): boolean {
  const view = inspectObject(col, ref);
  if (!view || !view.canRotate) return false;
  const nextAngle = normalizeAngle(view.angle + deltaRad);
  return updateObject(col, ref, { angle: nextAngle });
}

/** Apply property-inspector updates to a selected object. */
export function updateObject(col: SelectableCollections, ref: SelectionRef, patch: SelectedObjectPatch): boolean {
  if (!isSelectionValid(col, ref)) return false;
  const round = (v: number): number => Math.round(v * 100) / 100;

  switch (ref.kind) {
    case "spawn": {
      const cur = col.spawns[ref.index]!;
      col.spawns[ref.index] = {
        ...cur,
        x: patch.x !== undefined ? round(clampCoord(patch.x, col.w)) : cur.x,
        y: patch.y !== undefined ? round(clampCoord(patch.y, col.h)) : cur.y,
        team: patch.team ?? cur.team,
        ...(patch.angle !== undefined ? { angle: normalizeAngle(patch.angle) } : cur.angle !== undefined ? { angle: cur.angle } : {}),
      };
      return true;
    }
    case "lamp": {
      const cur = col.lamps[ref.index]!;
      const nextScale = patch.scale !== undefined ? Math.max(0.4, Math.min(2.5, round(patch.scale))) : cur.scale;
      const nextCircuit = patch.circuit !== undefined ? patch.circuit.trim() : cur.circuit;
      col.lamps[ref.index] = {
        kind: patch.lampKind ?? cur.kind,
        x: patch.x !== undefined ? round(clampCoord(patch.x, col.w)) : cur.x,
        y: patch.y !== undefined ? round(clampCoord(patch.y, col.h)) : cur.y,
        ...(patch.angle !== undefined ? { rot: normalizeAngle(patch.angle) } : cur.rot !== undefined ? { rot: cur.rot } : {}),
        ...(nextScale !== undefined && nextScale !== 1 ? { scale: nextScale } : {}),
        ...(nextCircuit ? { circuit: nextCircuit } : {}),
      };
      return true;
    }
    case "prop": {
      const cur = col.props[ref.index]!;
      const nextScale = patch.scale !== undefined ? Math.max(0.4, Math.min(2.5, round(patch.scale))) : cur.scale;
      col.props[ref.index] = {
        ...cur,
        x: patch.x !== undefined ? round(clampCoord(patch.x, col.w)) : cur.x,
        y: patch.y !== undefined ? round(clampCoord(patch.y, col.h)) : cur.y,
        ...(patch.angle !== undefined ? { rot: normalizeAngle(patch.angle) } : cur.rot !== undefined ? { rot: cur.rot } : {}),
        ...(nextScale !== undefined ? { scale: nextScale } : {}),
        ...(patch.weapon !== undefined ? { weapon: patch.weapon } : {}),
        ...(patch.label !== undefined ? { label: patch.label } : {}),
      };
      return true;
    }
    case "dummy": {
      const cur = col.dummies[ref.index]!;
      col.dummies[ref.index] = {
        x: patch.x !== undefined ? round(clampCoord(patch.x, col.w)) : cur.x,
        y: patch.y !== undefined ? round(clampCoord(patch.y, col.h)) : cur.y,
        facing: patch.angle !== undefined ? normalizeAngle(patch.angle) : cur.facing,
      };
      return true;
    }
    case "waypoint": {
      const cur = col.waypoints[ref.index]!;
      col.waypoints[ref.index] = {
        x: patch.x !== undefined ? round(clampCoord(patch.x, col.w)) : cur.x,
        y: patch.y !== undefined ? round(clampCoord(patch.y, col.h)) : cur.y,
        route: patch.route !== undefined ? patch.route : cur.route,
      };
      return true;
    }
    case "entity": {
      const cur = col.entities[ref.index]!;
      const params: Record<string, number | string | boolean> = { ...(cur.params ?? {}) };
      if (patch.doorDef !== undefined && cur.kind === "door") params.def = patch.doorDef;
      if (patch.team !== undefined && (cur.kind === "flag" || cur.kind === "buy-zone" || VEHICLE_ENTITY_KINDS.has(cur.kind))) params.team = patch.team;
      if (patch.label !== undefined && (cur.kind === "site" || cur.kind === "callout" || cur.kind === "beacon")) params.name = patch.label;
      if (patch.w !== undefined && REGION_ENTITY_KINDS.has(cur.kind)) params.w = Math.max(1, Math.min(128, round(patch.w)));
      if (patch.h !== undefined && REGION_ENTITY_KINDS.has(cur.kind)) params.h = Math.max(1, Math.min(128, round(patch.h)));
      col.entities[ref.index] = {
        kind: cur.kind,
        x: patch.x !== undefined ? round(clampCoord(patch.x, col.w)) : cur.x,
        y: patch.y !== undefined ? round(clampCoord(patch.y, col.h)) : cur.y,
        angle: patch.angle !== undefined ? normalizeAngle(patch.angle) : cur.angle,
        ...(Object.keys(params).length > 0 ? { params } : {}),
      };
      return true;
    }
  }
}

/** Delete the object referenced by `ref`. */
export function deleteObject(col: SelectableCollections, ref: SelectionRef): boolean {
  if (!isSelectionValid(col, ref)) return false;
  switch (ref.kind) {
    case "spawn":
      col.spawns.splice(ref.index, 1);
      return true;
    case "lamp":
      col.lamps.splice(ref.index, 1);
      return true;
    case "prop":
      col.props.splice(ref.index, 1);
      return true;
    case "dummy":
      col.dummies.splice(ref.index, 1);
      return true;
    case "waypoint":
      col.waypoints.splice(ref.index, 1);
      return true;
    case "entity":
      col.entities.splice(ref.index, 1);
      return true;
  }
}

/** Return the world `(x, y)` coordinates of a valid `SelectionRef`, or null. */
export function objectPosition(col: SelectableCollections, ref: SelectionRef): { readonly x: number; readonly y: number } | null {
  if (!isSelectionValid(col, ref)) return null;
  switch (ref.kind) {
    case "spawn":
      return { x: col.spawns[ref.index]!.x, y: col.spawns[ref.index]!.y };
    case "lamp":
      return { x: col.lamps[ref.index]!.x, y: col.lamps[ref.index]!.y };
    case "prop":
      return { x: col.props[ref.index]!.x, y: col.props[ref.index]!.y };
    case "dummy":
      return { x: col.dummies[ref.index]!.x, y: col.dummies[ref.index]!.y };
    case "waypoint":
      return { x: col.waypoints[ref.index]!.x, y: col.waypoints[ref.index]!.y };
    case "entity":
      return { x: col.entities[ref.index]!.x, y: col.entities[ref.index]!.y };
  }
}

/** Pick every object whose center lies inside the world-space marquee rectangle `(x0, y0)..(x1, y1)`. */
export function pickObjectsInBox(col: SelectableCollections, x0: number, y0: number, x1: number, y1: number): SelectionRef[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const inside = (x: number, y: number): boolean => x >= minX && x <= maxX && y >= minY && y <= maxY;
  const out: SelectionRef[] = [];
  col.spawns.forEach((s, index) => {
    if (inside(s.x, s.y)) out.push({ kind: "spawn", index });
  });
  col.lamps.forEach((l, index) => {
    if (inside(l.x, l.y)) out.push({ kind: "lamp", index });
  });
  col.props.forEach((p, index) => {
    if (inside(p.x, p.y)) out.push({ kind: "prop", index });
  });
  col.dummies.forEach((d, index) => {
    if (inside(d.x, d.y)) out.push({ kind: "dummy", index });
  });
  col.waypoints.forEach((wp, index) => {
    if (inside(wp.x, wp.y)) out.push({ kind: "waypoint", index });
  });
  col.entities.forEach((e, index) => {
    if (inside(e.x, e.y)) out.push({ kind: "entity", index });
  });
  return out;
}

/** Delete multiple objects safely by removing highest indices first within each collection. */
export function deleteObjects(col: SelectableCollections, refs: readonly SelectionRef[]): number {
  const unique = new Map<string, SelectionRef>();
  for (const r of refs) {
    if (isSelectionValid(col, r)) unique.set(selectionKey(r), r);
  }
  const ordered = [...unique.values()].sort((a, b) => b.index - a.index);
  let removed = 0;
  for (const r of ordered) {
    if (deleteObject(col, r)) removed++;
  }
  return removed;
}

/** Deep-clone the selected objects into a portable clipboard payload. */
export function cloneSelection(col: SelectableCollections, refs: readonly SelectionRef[]): ClipboardItem[] {
  const seen = new Set<string>();
  const out: ClipboardItem[] = [];
  for (const ref of refs) {
    const key = selectionKey(ref);
    if (seen.has(key) || !isSelectionValid(col, ref)) continue;
    seen.add(key);
    switch (ref.kind) {
      case "spawn":
        out.push({ kind: "spawn", data: { ...col.spawns[ref.index]! } });
        break;
      case "lamp":
        out.push({ kind: "lamp", data: { ...col.lamps[ref.index]! } });
        break;
      case "prop":
        out.push({ kind: "prop", data: { ...col.props[ref.index]! } });
        break;
      case "dummy":
        out.push({ kind: "dummy", data: { ...col.dummies[ref.index]! } });
        break;
      case "waypoint":
        out.push({ kind: "waypoint", data: { ...col.waypoints[ref.index]! } });
        break;
      case "entity": {
        const e = col.entities[ref.index]!;
        out.push({ kind: "entity", data: { ...e, ...(e.params ? { params: { ...e.params } } : {}) } });
        break;
      }
    }
  }
  return out;
}

/** Paste clipboard items into `col`, offset by `(offsetX, offsetY)` and cleanly clamped inside map bounds. */
export function pasteClipboard(
  col: SelectableCollections,
  items: readonly ClipboardItem[],
  offsetX = 1,
  offsetY = 1,
): SelectionRef[] {
  const round = (v: number): number => Math.round(v * 100) / 100;
  const placeX = (x: number): number => round(clampCoord(x + offsetX, col.w));
  const placeY = (y: number): number => round(clampCoord(y + offsetY, col.h));
  const pasted: SelectionRef[] = [];

  for (const item of items) {
    switch (item.kind) {
      case "spawn":
        col.spawns.push({ ...item.data, x: placeX(item.data.x), y: placeY(item.data.y) });
        pasted.push({ kind: "spawn", index: col.spawns.length - 1 });
        break;
      case "lamp":
        col.lamps.push({ ...item.data, x: placeX(item.data.x), y: placeY(item.data.y) });
        pasted.push({ kind: "lamp", index: col.lamps.length - 1 });
        break;
      case "prop":
        col.props.push({ ...item.data, x: placeX(item.data.x), y: placeY(item.data.y) });
        pasted.push({ kind: "prop", index: col.props.length - 1 });
        break;
      case "dummy":
        col.dummies.push({ ...item.data, x: placeX(item.data.x), y: placeY(item.data.y) });
        pasted.push({ kind: "dummy", index: col.dummies.length - 1 });
        break;
      case "waypoint":
        col.waypoints.push({ ...item.data, x: placeX(item.data.x), y: placeY(item.data.y) });
        pasted.push({ kind: "waypoint", index: col.waypoints.length - 1 });
        break;
      case "entity":
        col.entities.push({
          ...item.data,
          x: placeX(item.data.x),
          y: placeY(item.data.y),
          ...(item.data.params ? { params: { ...item.data.params } } : {}),
        });
        pasted.push({ kind: "entity", index: col.entities.length - 1 });
        break;
    }
  }
  return pasted;
}
