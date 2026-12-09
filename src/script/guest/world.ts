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
  /** Its public objective state (e.g. a bomb's "dropped", "planted", "defused"), or "" for other things. */
  get state(): string { return (N.eGet(this.id, "state") as string | undefined) ?? ""; }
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
  /** What this script keeps of it (see `show`: "presence" lets whoever sees it know). */
  get data(): { get(key: string): Json | undefined; set(key: string, value: Json | undefined): void } {
    const id = this.id;
    return {
      get: (key) => parsed<Json | undefined>(N.dGet("entity", id, key), undefined),
      set: (key, value) => N.dSet("entity", id, key, value === undefined ? undefined : JSON.stringify(value)),
    };
  }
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
    return parsed<MapInfo>(N.map(), { id: "", name: "", width: 0, height: 0, spawns: [], zones: [], regions: [] });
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
