/**
 * Visual palette, material swatches, tool metadata, and entity catalog for
 * Scrim's In-Game Map Editor. Data-driven tables shared by the UI and 2D canvas.
 */
import { MAPS } from "../maps";
import { ITEMS } from "../sim/content";
import { RACK_DEFAULTS } from "../sim/content/kits";
import { FLOOR, SOLID, WALL, type FloorMaterial, type MapDef, type SolidKind, type WallMaterial } from "../sim/map-types";
import type { EditorTool, EntityBrushKind, PaintLayer } from "./state";

export interface SwatchItem<T extends number = number> {
  readonly id: T;
  readonly name: string;
  readonly color: string;
  readonly accent?: string;
}

export const FLOOR_SWATCHES: readonly SwatchItem<FloorMaterial>[] = [
  { id: FLOOR.sand, name: "Sand", color: "#b69868", accent: "#c7ab7c" },
  { id: FLOOR.earth, name: "Earth", color: "#7f684c", accent: "#917859" },
  { id: FLOOR.paving, name: "Paving", color: "#9e9381", accent: "#b2a795" },
  { id: FLOOR.stone, name: "Stone", color: "#747370", accent: "#888783" },
  { id: FLOOR.planks, name: "Planks", color: "#8c613d", accent: "#a3744c" },
  { id: FLOOR.asphalt, name: "Asphalt", color: "#3d4045", accent: "#50545b" },
  { id: FLOOR.concrete, name: "Concrete", color: "#878986", accent: "#9b9d99" },
  { id: FLOOR.gravel, name: "Gravel", color: "#6c675d", accent: "#7e786d" },
  { id: FLOOR.grass, name: "Grass", color: "#5c7046", accent: "#6d8354" },
  { id: FLOOR.mud, name: "Mud", color: "#584838", accent: "#6a5846" },
  { id: FLOOR.metal, name: "Metal", color: "#5c6670", accent: "#727e8a" },
  { id: FLOOR.brick, name: "Brick", color: "#8d5244", accent: "#a36354" },
];

export const WALL_SWATCHES: readonly SwatchItem<WallMaterial>[] = [
  { id: WALL.sandstone, name: "Sandstone", color: "#c29f6d", accent: "#dfbe8c" },
  { id: WALL.crate, name: "Crate", color: "#9b6b3e", accent: "#be8854" },
  { id: WALL.sandbag, name: "Sandbag", color: "#9d8d6b", accent: "#b7a784" },
  { id: WALL.plaster, name: "Plaster", color: "#cbbba1", accent: "#e2d4bd" },
  { id: WALL.metal, name: "Metal", color: "#5f6c78", accent: "#7c8b99" },
  { id: WALL.rock, name: "Rock", color: "#796859", accent: "#928070" },
  { id: WALL.concrete, name: "Concrete", color: "#8a8f92", accent: "#a5aaad" },
  { id: WALL.hedge, name: "Hedge", color: "#3e5e36", accent: "#527848" },
];

export const SOLID_SWATCHES: readonly { readonly id: SolidKind; readonly name: string; readonly height: string; readonly color: string }[] = [
  { id: SOLID.Floor, name: "Floor", height: "0 m", color: "#2b2924" },
  { id: SOLID.Low, name: "Low", height: "0.95 m", color: "#8d7857" },
  { id: SOLID.Wall, name: "Wall", height: "2.2 m", color: "#ba9357" },
  { id: SOLID.Tall, name: "Tall", height: "3.0 m", color: "#fcc137" },
];

export const FLOOR_COLOR: Readonly<Record<number, string>> = Object.fromEntries(FLOOR_SWATCHES.map((s) => [s.id, s.color]));
export const WALL_COLOR: Readonly<Record<number, string>> = Object.fromEntries(WALL_SWATCHES.map((s) => [s.id, s.color]));
export const FLOOR_NAME: Readonly<Record<number, string>> = Object.fromEntries(FLOOR_SWATCHES.map((s) => [s.id, s.name]));
export const WALL_NAME: Readonly<Record<number, string>> = Object.fromEntries(WALL_SWATCHES.map((s) => [s.id, s.name]));
export const SOLID_NAME: Readonly<Record<number, string>> = Object.fromEntries(SOLID_SWATCHES.map((s) => [s.id, `${s.name} (${s.height})`]));

export const TOOLS: readonly { readonly id: EditorTool; readonly label: string; readonly key: string; readonly tip: string }[] = [
  { id: "brush", label: "Brush", key: "B", tip: "Paint tiles on active layer" },
  { id: "rect", label: "Rect", key: "R", tip: "Drag rectangle on active layer" },
  { id: "fill", label: "Fill", key: "G", tip: "Flood fill contiguous tiles" },
  { id: "eyedropper", label: "Dropper", key: "I", tip: "Sample tile under cursor" },
  { id: "entity", label: "Entity", key: "E", tip: "Place spawns, lamps, props & regions" },
  { id: "erase", label: "Erase", key: "X", tip: "Remove entities or clear tiles" },
];

export const LAYERS: readonly { readonly id: PaintLayer; readonly label: string }[] = [
  { id: "solid", label: "Height" },
  { id: "floor", label: "Floor" },
  { id: "wall", label: "Wall" },
  { id: "covered", label: "Roof" },
];

export interface EntityPaletteItem {
  readonly id: EntityBrushKind;
  readonly label: string;
  readonly group: "Spawns" | "Lights" | "Objects" | "Regions";
  readonly color: string;
  readonly hasTeam?: boolean;
  readonly hasLabel?: boolean;
  readonly hasSize?: boolean;
  readonly hasWeapon?: boolean;
  readonly hasDoor?: boolean;
}

export const ENTITY_PALETTE: readonly EntityPaletteItem[] = [
  { id: "spawn-a", label: "Team A Spawn", group: "Spawns", color: "#ff7556" },
  { id: "spawn-b", label: "Team B Spawn", group: "Spawns", color: "#7eaaff" },
  { id: "waypoint", label: "Bot Waypoint", group: "Spawns", color: "#6ed2c4" },
  { id: "lantern", label: "Hanging Lamp", group: "Lights", color: "#ffb35c" },
  { id: "floodlight", label: "Floodlight", group: "Lights", color: "#ffe5a8" },
  { id: "streetlight", label: "Street Lamp", group: "Lights", color: "#ffbd70" },
  { id: "bulkhead", label: "Wall Bulkhead", group: "Lights", color: "#ffd099" },
  { id: "rack", label: "Weapon Rack", group: "Objects", color: "#fcc137", hasWeapon: true },
  { id: "door", label: "Door", group: "Objects", color: "#d49b57", hasDoor: true },
  { id: "crate", label: "Crate Cover", group: "Objects", color: "#9b6b3e" },
  { id: "barrel", label: "Barrel", group: "Objects", color: "#a65a44" },
  { id: "palm", label: "Palm Tree", group: "Objects", color: "#68a357" },
  { id: "well", label: "Stone Well", group: "Objects", color: "#98a4ad" },
  { id: "site", label: "Bomb Site", group: "Regions", color: "#ff5b47", hasLabel: true, hasSize: true },
  { id: "flag", label: "CTF Flag", group: "Regions", color: "#fcc137", hasTeam: true },
  { id: "buy-zone", label: "Buy Zone", group: "Regions", color: "#66d19e", hasTeam: true, hasSize: true },
  { id: "beacon", label: "Beacon Spot", group: "Regions", color: "#ffe066", hasLabel: true },
  { id: "callout", label: "Callout Area", group: "Regions", color: "#9db4c9", hasLabel: true, hasSize: true },
];

export const RACK_WEAPONS: readonly { readonly id: string; readonly label: string }[] = (() => {
  const seen = new Set<string>();
  const out: { id: string; label: string }[] = [];
  for (const id of RACK_DEFAULTS) {
    const def = ITEMS.find(id);
    if (def && !seen.has(def.id)) {
      seen.add(def.id);
      out.push({ id: def.id, label: def.name });
    }
  }
  for (const def of ITEMS.all) {
    if ((def.category === "primary" || def.category === "secondary" || def.category === "heavy") && !def.id.startsWith("test-") && !seen.has(def.id)) {
      seen.add(def.id);
      out.push({ id: def.id, label: def.name });
    }
  }
  return out;
})();

export const TEST_MODES: readonly { readonly id: string; readonly label: string; readonly bots: readonly number[] }[] = [
  { id: "sandbox", label: "Sandbox", bots: [0, 1] },
  { id: "tdm", label: "TDM (2v3)", bots: [2, 3] },
  { id: "dm", label: "Deathmatch", bots: [5] },
  { id: "strike", label: "Strike", bots: [2, 3] },
  { id: "ctf", label: "CTF", bots: [2, 3] },
];

/** Shipped maps offered as editable templates (excludes tiny internal test-only maps unless user loads via query). */
export function templateMaps(): readonly MapDef[] {
  return MAPS.filter((m) => !m.id.startsWith("test-") && m.id !== "heist-test");
}
