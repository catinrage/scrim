/**
 * Areas as data (docs/design/foundation.md §3.7, F5): smoke, fire, gas, a
 * flare's light, a mode's zone — everything that lies over a patch of the
 * world for a while — is one entity kind, `area` (sim/areas/area.ts),
 * configured by an `AreaDef` in the AREAS registry (src/sim/content/areas.ts).
 * A definition says how big it is and for how long (`radius`, `duration`,
 * `swell`, `fade`), whether it drifts on the one wind, hides what is behind
 * it and is carved by bullets and blasts (smoke), what status it doses on the
 * bodies inside it, what smothers it, how it spreads and how the weather
 * dampens it. Content fills these shapes; code never names an area.
 */
import type { SmokeCarve } from "../state";
import type { AreaId, ItemId, StatusId } from "../items/types";
import type { Entity } from "../world/entity";
import type { Flood } from "./flood";

/** A hole a bullet or a blast clears through an area (sim/smoke-carve.ts): open to `radius` m, filling back in over `refill` s. */
export interface CarveKind {
  readonly radius: number;
  readonly refill: number;
}

/** It drifts downwind (sim/weather.ts windAt): at `share` of the wind, gusts and all, never faster than `max` m/s. */
export interface AreaDrift {
  readonly share: number;
  readonly max: number;
}

/** It hides what lies more than `depth` m into it (sim/los.ts) while its density is at least `blocks`: a sight blocker. */
export interface AreaSight {
  readonly blocks: number;
  readonly depth: number;
}

/**
 * Bullets and blasts clear holes through it that fill back in (CS2's smoke):
 * a bullet's tunnel, a blast's disc (the blast's own radius, this refill);
 * at most `max` at once, the most filled-in giving way.
 */
export interface AreaCarve {
  readonly bullet?: CarveKind;
  readonly blast?: CarveKind;
  readonly max: number;
}

/**
 * The status it doses on the bodies inside it (sim/areas/apply.ts), every
 * `every` s: `dose` of status `status` (× its strength), held `hold` s (absent:
 * the status's own hold), from its owner. A body is inside when it is within
 * `reach` m of its centre (absent: its current radius), its height overlaps
 * the band `z0`..`z1` over the area's ground, and — `walls` — a line at the
 * band's middle from the centre reaches it over the tile height field. `who`:
 * everyone (friendly fire decides whom the damage hurts, as for a blast: the
 * owner always, friends only with it on), or only the owner's enemies (a
 * flare's spotting). `dark`: only while the sim's rules say it is at least
 * this dark (a flare shows nothing by day).
 */
export interface AreaApply {
  readonly status: StatusId;
  readonly dose: number;
  readonly hold?: number;
  readonly every: number;
  readonly z0: number;
  readonly z1: number;
  readonly walls: boolean;
  readonly reach?: number;
  readonly who: "all" | "hostile";
  readonly dark?: number;
}

/**
 * What puts it out (CS2: a smoke grenade puts a Molotov out): where a dense
 * area of `area` overlaps it, its strength falls at `rate` a second × the
 * share of its disc the other covers × the other's density; at 0 it is out.
 */
export interface AreaSmother {
  readonly area: AreaId;
  readonly rate: number;
}

/**
 * A burning pool spreads (a Molotov's fuel): it starts at `from` × its radius
 * where the bottle broke and runs out to its full radius over its `swell`;
 * on flammable floor (`surfaces`: × its radius) it keeps creeping outward at
 * `creep` m/s while it burns, up to `reach` × its radius.
 */
export interface AreaSpread {
  readonly from: number;
  readonly creep: number;
  readonly reach: number;
  readonly surfaces: Readonly<Partial<Record<string, number>>>;
}

/**
 * How the weather dampens it (the sim's rules: `rain` falling, the ground
 * `wet`): in the open under rain, or on wet ground, it burns out faster —
 * it ages `life` × the wetness faster — and shrinks by `radius` × the
 * wetness. A roof over it keeps the rain off (not the wet ground).
 */
export interface AreaDamp {
  readonly life: number;
  readonly radius: number;
}

export interface AreaDef {
  /** "smoke", "fire", "fire-patch", "gas", "flare", "zone" … */
  readonly id: AreaId;
  /** m: its full radius once it has swollen (spread). */
  readonly radius: number;
  /** s it lasts (−1: until something removes it — a mode's zone). */
  readonly duration: number;
  /** s to swell from nothing to its full radius (0: at once). */
  readonly swell: number;
  /** s at its end over which it thins out (0: it ends whole). */
  readonly fade: number;
  /**
   * A pool lies on the ground it started on (fire): it covers only floor at
   * that level, and doses only bodies standing on it. A cloud (smoke, gas)
   * fills its height band whatever the floor below.
   */
  readonly pool: boolean;
  readonly drift?: AreaDrift;
  readonly sight?: AreaSight;
  readonly carve?: AreaCarve;
  readonly apply?: AreaApply;
  readonly smotheredBy?: AreaSmother;
  readonly spread?: AreaSpread;
  readonly damp?: AreaDamp;
  /** At once, of this definition; the oldest ends first (smoke: MAX_SMOKES, the GPU's budget). */
  readonly max: number;
}

/**
 * An area in the world: an entity of the `area` kind. Its own fields keep
 * `SmokeCloud`'s names (sim/state.ts), so an area is a cloud to the code
 * that reads clouds: sight (sim/los.ts), the carves, the eye row, the veil,
 * the FrameBuilder, the effects. `x, y` is its centre now (a cloud drifts),
 * `originX, originY` where it started (where the canister or bottle lies);
 * its ground is the map's under its origin.
 */
export interface AreaEntity extends Entity {
  def: AreaId;
  /** What made it (the look, the kill feed): an item id, or "world". */
  item: ItemId;
  /** s since it started (a damp fire ages faster), and how long it lasts (−1: until removed). */
  age: number;
  duration: number;
  /** m: its full radius (a spreading pool's grows). */
  radius: number;
  /** Holes bullets and blasts cleared through it (smoke), filling back in. */
  carves: SmokeCarve[];
  originX: number;
  originY: number;
  /** 0..1: a fire being smothered, a flare burning down (1 for smoke). */
  strength: number;
  /** s until it doses the bodies inside it again (sim/areas/apply.ts). */
  doseIn: number;
  /** The entity that made it (a grenade, a bottle; -1: none). */
  source: number;
  /** The tiles it fills (sim/areas/flood.ts): flooded from its centre, never through a wall. */
  flood: Flood;
}
