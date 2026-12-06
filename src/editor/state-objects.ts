/** Entity placement, removal, and MapDef/JsonMapV2 export helpers for `EditorState`. */
import {
  buildMapDefFromLayers,
  encodeRle,
  isLampKind,
  JSON_MAP_VERSION,
  type JsonLamp,
  type JsonMapV2,
  type JsonSpawn,
  type LampKind,
} from "../maps/json-map";
import type { EntityPlacement, RoadGraph } from "../sim/map-placements";
import { SOLID, WALL, type DummyPlacement, type Lookout, type MapDef, type PropKind, type PropSpec, type Waypoint } from "../sim/map-types";
import type { Team } from "../sim/types";
import type { EntityBrushKind } from "./state";
import type { SelectionRef } from "./selection";

export interface EditorStateData {
  readonly id: string;
  readonly name: string;
  readonly w: number;
  readonly h: number;
  readonly seed: number;
  readonly modes: readonly string[];
  readonly radarRange?: number;
  readonly solid: Uint8Array;
  readonly floor: Uint8Array;
  readonly wall: Uint8Array;
  readonly flags: Uint8Array;
  spawns: JsonSpawn[];
  lamps: JsonLamp[];
  props: PropSpec[];
  dummies: DummyPlacement[];
  waypoints: Waypoint[];
  entities: EntityPlacement[];
  readonly lookouts: Lookout[];
  readonly roads: RoadGraph;
  readonly entityWeapon: string;
  readonly entityLabel: string;
  readonly entityDoorDef: string;
  readonly entityTeam: Team;
  readonly entityRegionW: number;
  readonly entityRegionH: number;
  index(tx: number, ty: number): number;
}

export function placeSingleEntity(
  s: EditorStateData,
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
    s.spawns = s.spawns.filter((sp) => Math.floor(sp.x) !== tx || Math.floor(sp.y) !== ty);
    s.spawns.push({ x, y, team, ...(angle !== 0 ? { angle } : {}) });
    return { kind: "spawn", index: s.spawns.length - 1 };
  }
  if (kind === "waypoint") {
    s.waypoints = s.waypoints.filter((wp) => Math.floor(wp.x) !== tx || Math.floor(wp.y) !== ty);
    s.waypoints.push({ x, y, route: "" });
    return { kind: "waypoint", index: s.waypoints.length - 1 };
  }
  if (isLampKind(kind)) {
    s.lamps = s.lamps.filter((l) => Math.floor(l.x) !== tx || Math.floor(l.y) !== ty);
    s.lamps.push({ kind: kind as LampKind, x, y, ...(angle !== 0 ? { rot: angle } : {}) });
    return { kind: "lamp", index: s.lamps.length - 1 };
  }
  if (kind === "pickup" || kind === "humvee" || kind === "quad") {
    s.entities = s.entities.filter((e) => !(e.kind === kind && Math.floor(e.x) === tx && Math.floor(e.y) === ty));
    s.entities.push({ kind, x, y, angle });
    return { kind: "entity", index: s.entities.length - 1 };
  }
  if (kind === "rack") {
    s.props = s.props.filter((p) => Math.floor(p.x) !== tx || Math.floor(p.y) !== ty);
    s.props.push({ prop: "rack", x, y, rot: angle, weapon: s.entityWeapon });
    return { kind: "prop", index: s.props.length - 1 };
  }
  if (kind === "barrel" || kind === "palm" || kind === "well" || kind === "awning" || kind === "vent" || kind === "dome") {
    s.props = s.props.filter((p) => Math.floor(p.x) !== tx || Math.floor(p.y) !== ty);
    s.props.push({ prop: kind as PropKind, x, y, rot: angle });
    return { kind: "prop", index: s.props.length - 1 };
  }
  if (kind === "sign") {
    const label = (labelOverride ?? s.entityLabel).trim() || "25";
    s.props = s.props.filter((p) => Math.floor(p.x) !== tx || Math.floor(p.y) !== ty);
    s.props.push({ prop: "sign", x, y, rot: angle, label });
    return { kind: "prop", index: s.props.length - 1 };
  }
  if (kind === "crate") {
    const i = s.index(tx, ty);
    s.solid[i] = SOLID.Low;
    s.wall[i] = WALL.crate;
    return null;
  }
  if (kind === "sandbag") {
    const i = s.index(tx, ty);
    s.solid[i] = SOLID.Low;
    s.wall[i] = WALL.sandbag;
    return null;
  }
  if (kind === "door") {
    s.solid[s.index(tx, ty)] = SOLID.Floor;
    s.entities = s.entities.filter((e) => !(e.kind === "door" && Math.floor(e.x) === tx && Math.floor(e.y) === ty));
    s.entities.push({ kind: "door", x, y, angle, params: { def: s.entityDoorDef } });
    return { kind: "entity", index: s.entities.length - 1 };
  }
  if (kind === "site") {
    const label = (labelOverride ?? s.entityLabel).trim() || "A";
    s.entities.push({ kind: "site", x, y, angle: 0, params: { name: label, w: s.entityRegionW, h: s.entityRegionH } });
    return { kind: "entity", index: s.entities.length - 1 };
  }
  if (kind === "callout") {
    const label = (labelOverride ?? s.entityLabel).trim() || "Mid";
    s.entities.push({ kind: "callout", x, y, angle: 0, params: { name: label, w: s.entityRegionW, h: s.entityRegionH } });
    return { kind: "entity", index: s.entities.length - 1 };
  }
  if (kind === "buy-zone") {
    const team = teamOverride ?? s.entityTeam;
    s.entities.push({ kind: "buy-zone", x, y, angle: 0, params: { team, w: s.entityRegionW, h: s.entityRegionH } });
    return { kind: "entity", index: s.entities.length - 1 };
  }
  if (kind === "flag") {
    const team = teamOverride ?? s.entityTeam;
    s.entities = s.entities.filter((e) => !(e.kind === "flag" && e.params?.team === team));
    s.entities.push({ kind: "flag", x, y, angle, params: { team } });
    return { kind: "entity", index: s.entities.length - 1 };
  }
  if (kind === "beacon") {
    const label = (labelOverride ?? s.entityLabel).trim() || "Beacon";
    s.entities.push({ kind: "beacon", x, y, angle: 0, params: { name: label } });
    return { kind: "entity", index: s.entities.length - 1 };
  }
  return null;
}

export function removeSingleEntityAt(s: EditorStateData, wx: number, wy: number, radius: number): boolean {
  type Hit = { dist: number; remove: () => void };
  let best: Hit | null = null;
  const consider = (x: number, y: number, remove: () => void, maxR = radius): void => {
    const d = Math.hypot(x - wx, y - wy);
    if (d <= maxR && (!best || d < best.dist)) best = { dist: d, remove };
  };

  s.spawns.forEach((sp, idx) => consider(sp.x, sp.y, () => s.spawns.splice(idx, 1)));
  s.lamps.forEach((l, idx) => consider(l.x, l.y, () => s.lamps.splice(idx, 1)));
  s.props.forEach((p, idx) => consider(p.x, p.y, () => s.props.splice(idx, 1)));
  s.dummies.forEach((d, idx) => consider(d.x, d.y, () => s.dummies.splice(idx, 1)));
  s.waypoints.forEach((wp, idx) => consider(wp.x, wp.y, () => s.waypoints.splice(idx, 1)));
  s.entities.forEach((e, idx) => consider(e.x, e.y, () => s.entities.splice(idx, 1), Math.max(radius, 1.1)));

  if (!best) return false;
  (best as Hit).remove();
  return true;
}

export function serializeEditorJsonMap(s: EditorStateData): JsonMapV2 {
  return {
    version: JSON_MAP_VERSION,
    id: s.id.trim() || "custom-map",
    name: s.name.trim() || "Custom Map",
    w: s.w,
    h: s.h,
    seed: s.seed,
    ...(s.modes.length > 0 ? { modes: [...s.modes] } : {}),
    ...(s.radarRange !== undefined ? { radarRange: s.radarRange } : {}),
    tiles: {
      solid: encodeRle(s.solid),
      floor: encodeRle(s.floor),
      wall: encodeRle(s.wall),
      flags: encodeRle(s.flags),
    },
    spawns: s.spawns.map((sp) => ({ ...sp })),
    lamps: s.lamps.map((l) => ({ ...l })),
    ...(s.props.length > 0 ? { props: s.props.map((p) => ({ ...p })) } : {}),
    ...(s.dummies.length > 0 ? { dummies: s.dummies.map((d) => ({ ...d })) } : {}),
    entities: s.entities.map((e) => ({ ...e, ...(e.params ? { params: { ...e.params } } : {}) })),
    waypoints: s.waypoints.map((wp) => ({ ...wp })),
    ...(s.lookouts.length > 0 ? { lookouts: s.lookouts.map((l) => ({ ...l })) } : {}),
    ...(s.roads.nodes.length > 0 || s.roads.edges.length > 0 ? { roads: s.roads } : {}),
  };
}

export function buildEditorMapDef(s: EditorStateData, preview: boolean): MapDef {
  const clampX = (x: number): number => Math.max(0.05, Math.min(s.w - 0.05, x));
  const clampY = (y: number): number => Math.max(0.05, Math.min(s.h - 0.05, y));
  const props: PropSpec[] = [
    ...s.lamps.map((l) => ({
      prop: l.kind as PropKind,
      x: preview ? clampX(l.x) : l.x,
      y: preview ? clampY(l.y) : l.y,
      ...(l.rot !== undefined ? { rot: l.rot } : {}),
      ...(l.scale !== undefined ? { scale: l.scale } : {}),
      ...(l.circuit !== undefined ? { circuit: l.circuit } : {}),
    })),
    ...s.props.map((p) => (preview ? { ...p, x: clampX(p.x), y: clampY(p.y) } : p)),
  ];
  const spawns: readonly JsonSpawn[] =
    preview && s.spawns.length === 0
      ? [{ x: Math.floor(s.w / 2) + 0.5, y: Math.floor(s.h / 2) + 0.5, team: 0 }]
      : s.spawns;
  const entities = preview ? s.entities.map((e) => ({ ...e, x: clampX(e.x), y: clampY(e.y) })) : s.entities;
  return buildMapDefFromLayers({
    id: s.id.trim() || "custom-map",
    name: s.name.trim() || "Custom Map",
    w: s.w,
    h: s.h,
    solid: s.solid,
    floor: s.floor,
    wall: s.wall,
    flags: s.flags,
    spawns,
    props,
    dummies: s.dummies,
    waypoints: s.waypoints,
    entities,
    seed: s.seed,
    ...(s.modes.length > 0 ? { modes: s.modes } : {}),
    ...(s.radarRange !== undefined ? { radarRange: s.radarRange } : {}),
    ...(s.lookouts.length > 0 ? { lookouts: s.lookouts } : {}),
    ...(s.roads.nodes.length > 0 || s.roads.edges.length > 0 ? { roads: s.roads } : {}),
  });
}

export interface SnapshotLike {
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

export function cloneEditorSnapshot(s: SnapshotLike) {
  return {
    w: s.w,
    h: s.h,
    solid: new Uint8Array(s.solid),
    floor: new Uint8Array(s.floor),
    wall: new Uint8Array(s.wall),
    flags: new Uint8Array(s.flags),
    spawns: s.spawns.map((sp) => ({ ...sp })),
    lamps: s.lamps.map((l) => ({ ...l })),
    props: s.props.map((p) => ({ ...p })),
    dummies: s.dummies.map((d) => ({ ...d })),
    entities: s.entities.map((e) => ({ ...e, ...(e.params ? { params: { ...e.params } } : {}) })),
    waypoints: s.waypoints.map((wp) => ({ ...wp })),
    lookouts: s.lookouts.map((lk) => ({ ...lk })),
    roads: { nodes: s.roads.nodes.map((n) => ({ ...n })), edges: s.roads.edges.map((e) => ({ ...e })) },
  };
}

export function collectFloodCoords(
  w: number,
  h: number,
  startIdx: number,
  seedKey: number,
  keyOf: (idx: number) => number,
): { x: number; y: number }[] {
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;
  const out: { x: number; y: number }[] = [];
  while (head < tail) {
    const idx = queue[head++]!;
    const x = idx % w;
    const y = (idx - x) / w;
    out.push({ x, y });
    if (x > 0 && !visited[idx - 1] && keyOf(idx - 1) === seedKey) {
      visited[idx - 1] = 1;
      queue[tail++] = idx - 1;
    }
    if (x + 1 < w && !visited[idx + 1] && keyOf(idx + 1) === seedKey) {
      visited[idx + 1] = 1;
      queue[tail++] = idx + 1;
    }
    if (y > 0 && !visited[idx - w] && keyOf(idx - w) === seedKey) {
      visited[idx - w] = 1;
      queue[tail++] = idx - w;
    }
    if (y + 1 < h && !visited[idx + w] && keyOf(idx + w) === seedKey) {
      visited[idx + w] = 1;
      queue[tail++] = idx + w;
    }
  }
  return out;
}
