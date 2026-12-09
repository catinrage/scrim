/**
 * The world: its things (entities — a weapon lying loose, a grenade in flight, a smoke, a vehicle, a door …) by number,
 * the map, lines of sight, things put down, and zones of the script's own (which `zoneEnter` / `zoneLeave` hooks
 * hear as "script:<id>"). Heavy questions are the host's to answer (natives): a script asks, it does not search.
 */
import { N, parsed } from "./_natives";
import type { Json, Vec } from "./types";
import { worldTools } from "./_world-tools";

/** A thing of the world (see the file's comment). */
export class Entity {
  constructor(readonly id: number) {}
  get exists(): boolean {
    return N.eGet(this.id, "exists") === true;
  }
  /** Its kind ("pickup", "grenade", "smoke", "vehicle", "door" …). */
  get kind(): string {
    return (N.eGet(this.id, "kind") as string | undefined) ?? "";
  }
  /** Its public objective state (e.g. a bomb's "dropped", "planted", "defused", or a custom entity's state), or "". */
  get state(): string { return (N.eGet(this.id, "state") as string | undefined) ?? ""; }
  /** Script-assigned tag on a custom entity (`world.spawnEntity`), or "". */
  get tag(): string { return (N.eGet(this.id, "tag") as string | undefined) ?? ""; }
  /** Display label on a custom entity, or "". */
  get label(): string { return (N.eGet(this.id, "label") as string | undefined) ?? ""; }
  /** Hex color tint on a custom entity, or "". */
  get color(): string { return (N.eGet(this.id, "color") as string | undefined) ?? ""; }
  /** Visual shape or 3D SDF model id on a custom entity, or "". */
  get shape(): string { return (N.eGet(this.id, "shape") as string | undefined) ?? ""; }
  /** Soldier id carrying/attached to this entity (-1 if not carried). */
  get carrier(): number { return (N.eGet(this.id, "carrier") as number | undefined) ?? -1; }
  /** True when players can press/hold E to interact with this custom entity. */
  get interactable(): boolean { return N.eGet(this.id, "interactable") === true; }
  /** Interaction prompt shown in the HUD when in reach, or "". */
  get prompt(): string { return (N.eGet(this.id, "prompt") as string | undefined) ?? ""; }
  get x(): number {
    return (N.eGet(this.id, "x") as number | undefined) ?? 0;
  }
  get y(): number {
    return (N.eGet(this.id, "y") as number | undefined) ?? 0;
  }
  get position(): Vec {
    return { x: this.x, y: this.y };
  }
  /** Whose it is (a player's number; -1: nobody's). */
  get owner(): number {
    return (N.eGet(this.id, "owner") as number | undefined) ?? -1;
  }
  get team(): number {
    return (N.eGet(this.id, "team") as number | undefined) ?? -1;
  }
  /** The item it is (a weapon lying loose: "ak47"), its definition (a vehicle's "humvee"), or "". */
  get def(): string {
    return (N.eGet(this.id, "def") as string | undefined) ?? "";
  }
  /** Take it out of the world. */
  remove(): boolean {
    return N.eDo(this.id, "remove") === true;
  }
  /** Put it at (x, y). */
  moveTo(x: number, y: number): boolean {
    return N.eDo(this.id, "move", x, y) === true;
  }
  /** Attach a custom entity to a living player (e.g. carried flag on `"back"`). Automatically detaches on death. */
  attachTo(playerId: number, slot: EntityAttachSlot = "back"): boolean {
    return N.eDo(this.id, "attach", playerId, slot) === true;
  }
  /** Detach a custom entity from its carrier, optionally placing it at `(x, y)`. */
  detach(x?: number, y?: number): boolean {
    return N.eDo(this.id, "detach", x, y) === true;
  }
  /** Update a custom entity's state string (e.g. `"home"`, `"carried"`, `"dropped"`). */
  setState(state: string): boolean {
    return N.eDo(this.id, "setState", state) === true;
  }
  /** Update a custom entity's display label. */
  setLabel(label: string): boolean {
    return N.eDo(this.id, "setLabel", label) === true;
  }
  /** Update a custom entity's hex color (`"#rrggbb"`). */
  setColor(hex: string): boolean {
    return N.eDo(this.id, "setColor", hex) === true;
  }
  /** Update a custom entity's shape (`"flag"`, `"beacon"`, `"orb"`, `"crate"`, `"pillar"`, `"pad"`) or 3D SDF model id. */
  setShape(shape: string): boolean {
    return N.eDo(this.id, "setShape", shape) === true;
  }
  /** Configure E-interaction on a custom entity. */
  setInteract(opts: EntityInteractOptions): boolean {
    return N.eDo(this.id, "setInteract", JSON.stringify(opts)) === true;
  }
  /** Configure dynamic point light on a custom entity (`radius <= 0` disables). */
  setLight(radius: number, intensity = 1): boolean {
    return N.eDo(this.id, "setLight", radius, intensity) === true;
  }
  /** Toggle map-wide objective visibility on a custom entity. */
  setEverywhere(on: boolean): boolean {
    return N.eDo(this.id, "setEverywhere", on) === true;
  }
  /** What this script keeps of it (see `show`: "presence" lets whoever sees it know). */
  get data(): { get(key: string): Json | undefined; set(key: string, value: Json | undefined): void } {
    const id = this.id;
    return {
      get: (key) => parsed<Json | undefined>(N.dGet("entity", id, key), undefined),
      set: (key, value) => N.dSet("entity", id, key, value === undefined ? undefined : JSON.stringify(value)),
    };
  }
}

/** Attachment slot for a carried custom entity (`entity.attachTo`). */
export type EntityAttachSlot = "back" | "hand" | "head" | "overhead";

/** Interactive configuration for a custom entity (`entity.setInteract`). */
export interface EntityInteractOptions {
  readonly interactable?: boolean;
  readonly prompt?: string;
  readonly radius?: number;
  readonly time?: number;
}

/** Specification for spawning a generic scriptable 3D entity (`world.spawnEntity`). */
export interface CustomEntitySpec {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  readonly angle?: number;
  /** Built-in shape ("flag" | "beacon" | "crate" | "orb" | "pillar" | "pad") OR registered 3D SDF model id. */
  readonly shape?: string;
  readonly tag?: string;
  readonly label?: string;
  /** Hex color tint ("#rrggbb"). */
  readonly color?: string;
  readonly state?: string;
  readonly team?: number;
  readonly owner?: number;
  readonly radius?: number;
  readonly height?: number;
  readonly solid?: boolean;
  readonly interactable?: boolean;
  readonly prompt?: string;
  readonly interactRadius?: number;
  readonly interactTime?: number;
  readonly lightRadius?: number;
  readonly lightIntensity?: number;
  readonly everywhere?: boolean;
}

/** A zone of the script's own: a disc of `r`, or a `w` × `h` box turned `angle`. */
export interface ZoneShape {
  readonly x: number;
  readonly y: number;
  readonly r?: number;
  readonly w?: number;
  readonly h?: number;
  readonly angle?: number;
}

/** A map-authored region: a named objective, entry, buy zone or flag base. Sizes are metres; angles are radians. */
export interface MapRegion {
  readonly kind: string;
  readonly name: string;
  /** Spawn group, or -1 for either side. */
  readonly team: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly w: number;
  readonly h: number;
  /** Positive for a disc; zero for a box. */
  readonly radius: number;
}

/** A resolved spawn position and facing angle (radians). */
export interface SpawnPoint {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

/** A map-authored entity placement (hq, pad, extraction, safe, loot, guard-post, etc.). */
export interface MapPlacement {
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly params: Readonly<Record<string, string | number | boolean>>;
}

/** The map as a script may know it. */
export interface MapInfo {
  readonly id: string;
  readonly name: string;
  /** Its size (m). */
  readonly width: number;
  readonly height: number;
  /** Its spawn points, by team (index), and its regions' zones ("site:A", "buy-zone:0" …). */
  readonly spawns: readonly (readonly Vec[])[];
  readonly zones: readonly string[];
  /** Authored regions and their geometry, so scripts can use map data for objectives and teleports. */
  readonly regions: readonly MapRegion[];
  /** Authored map placements (`hq`, `pad`, `extraction`, `safe`, `loot`, `guard-post`, etc.). */
  readonly placements: readonly MapPlacement[];
}

const entitiesOf = (json: string): Entity[] => parsed<number[]>(json, []).map((id) => new Entity(id));

export const world = Object.freeze({
  ...worldTools,
  /** A real radial blast: shared wall occlusion, armour, damage, noise and visual effects. Radius ≤12 m; damage ≤5000. */
  blast(x:number,y:number,radius:number,damage:number,owner=-1):boolean {
    return N.blast(x,y,radius,damage,owner)===true;
  },
  /** The thing of number `id`, or null. */
  entity(id: number): Entity | null {
    return Number.isInteger(id) && N.eGet(id, "exists") === true ? new Entity(id) : null;
  },
  /** Every thing (of `kind`). */
  entities(kind = ""): Entity[] {
    return entitiesOf(N.eIds(kind));
  },
  /** Every script-spawned custom entity matching `tag`. */
  entitiesByTag(tag: string): Entity[] {
    return entitiesOf(N.eIds(`tag:${tag}`));
  },
  /** Spawn a generic scriptable 3D entity (flag, beacon, crate, orb, pad, pillar, or custom 3D SDF model). */
  spawnEntity(spec: CustomEntitySpec): Entity | null {
    const id = N.spawn("custom", spec.shape ?? "orb", spec.x, spec.y, JSON.stringify(spec));
    return id >= 0 ? new Entity(id) : null;
  },
  /** The things within `r` m of (x, y) (of `kind`), nearest first. */
  near(x: number, y: number, r: number, kind = ""): Entity[] {
    return entitiesOf(N.eNear(x, y, r, kind));
  },
  /** Does a line from (ax, ay) to (bx, by), at eye height, pass walls and smoke? */
  lineOfSight(ax: number, ay: number, bx: number, by: number): boolean {
    return N.los(ax, ay, bx, by);
  },
  /** Put a loose item or a bomb objective down at (x, y): its number, or -1. */
  spawnItem(item: string, x: number, y: number): number {
    return N.spawn("item", item, x, y, "{}");
  },
  /** Put a vehicle of definition `def` ("pickup", "humvee", "quad") at (x, y) facing `angle`: its number, or -1. */
  spawnVehicle(def: string, x: number, y: number, angle = 0): number {
    return N.spawn("vehicle", def, x, y, JSON.stringify({ angle }));
  },
  /**
   * Put down a thing a map may place ("mg", "mortar", "drone-station", "switch", "door", "safe"), at (x, y) facing
   * `angle`, with the placement's parameters: true when it was put down.
   */
  place(kind: string, x: number, y: number, angle = 0, params: { readonly [key: string]: Json } = {}): boolean {
    return N.spawn("place", kind, x, y, JSON.stringify({ angle, params })) >= 0;
  },
  /** Make (or move) zone `id` of the script's own. */
  zone(id: string, shape: ZoneShape): boolean {
    return N.zone("set", JSON.stringify({ id, ...shape }));
  },
  /** Take zone `id` away. */
  unzone(id: string): boolean {
    return N.zone("remove", JSON.stringify({ id }));
  },
  /** The map (its id, size, spawns and zones). */
  map(): MapInfo {
    return parsed<MapInfo>(N.map(), { id: "", name: "", width: 0, height: 0, spawns: [], zones: [], regions: [], placements: [] });
  },
  /** Find a safe random walkable Deathmatch spawn away from enemy sight and reach, or null if none fits. */
  findDmSpawn(playerId: number): SpawnPoint | null {
    return parsed<SpawnPoint | null>(N.mDo("findDmSpawn", playerId) as string | undefined, null);
  },
  /** Find the next available team spawn point for `playerId`, or null if none fits. */
  findTeamSpawn(playerId: number, joining = false): SpawnPoint | null {
    return parsed<SpawnPoint | null>(N.mDo("findTeamSpawn", playerId, joining) as string | undefined, null);
  },
});
