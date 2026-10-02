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
import type { WallName } from "../map-types";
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
  // appended (the push areas obey: sim/areas/push.ts)
  /** The share of a push's speed it takes as its own (a gust blowing a cloud along; all of it when absent, 0: it holds its ground). */
  readonly push?: number;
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
  // appended (light and shadow: sim/areas/swallow.ts)
  /**
   * A searing light burns holes through it (darkness: a hole of the light's own radius where it stands in it, this
   * refill; its `radius` here is not read).
   */
  readonly light?: CarveKind;
}

/**
 * It swallows light (light and shadow: a sphere of darkness — sim/areas/swallow.ts has the rule in full). Whoever
 * stands in it where it is dense is unlit, whatever shines on it, and a light's line that crosses more than `depth` m
 * of it reaches nobody: the dark rule, the exposure and the client's lights all ask that one rule. A searing light
 * (an area's or a status's `sears`) is the one it cannot swallow: that wears it away, `burn` of its strength a second
 * at a full sear covering all of it — it shrinks as it goes, and ends ("burnt") once `least` of it is left.
 */
export interface AreaSwallow {
  readonly depth: number;
  readonly burn: number;
  readonly least: number;
}

/**
 * Its light sears (sunlight called down; sim/areas/swallow.ts): what swallows light does not swallow it, and where it
 * stands in such an area it wears it away at `power` (× that area's `burn`, × the share of it it covers) and burns a
 * hole of its own radius through it every `every` s.
 */
export interface AreaSear {
  readonly power: number;
  readonly every: number;
}

/**
 * A searing light that is no area (a spirit's orb in flight, the glow it leaves on whoever it settles on: a
 * projectile's or a status's `sears`): as an area's, `radius` m wide round where it is.
 */
export interface SearDef extends AreaSear {
  readonly radius: number;
}

/**
 * It follows its owner's aim point (a column dragged across the ground: sim/areas/follow.ts): toward where its owner
 * aims, at most `speed` m/s, never further than `range` m from it. Its owner gone or dead, it stays where it is.
 */
export interface AreaFollow {
  readonly speed: number;
  readonly range: number;
}

/**
 * The status it doses on the bodies in it (sim/areas/apply.ts), every
 * `every` s: `dose` of status `status` (× its strength and density now),
 * held `hold` s (absent: the status's own hold), credited to its owner. A
 * body is in it where the area floods its tile, within its current radius,
 * with its height overlapping the band `z0`..`z1` over the area's ground (a
 * pool: standing on it). With `reach`, it is a light instead (a flare): any
 * body within `reach` m that a line from the area at the band's middle
 * reaches over the tile height field. `who`: everyone (friendly fire decides,
 * as for a blast: the owner always, friends only with it on), or only the
 * owner's enemies (a flare's spotting). `dark`: only while the sim's rules say
 * it is at least this dark (a flare shows nothing by day).
 */
export interface AreaApply {
  readonly status: StatusId;
  readonly dose: number;
  readonly hold?: number;
  readonly every: number;
  readonly z0: number;
  readonly z1: number;
  readonly reach?: number;
  readonly who: "all" | "hostile";
  readonly dark?: number;
}

/**
 * What puts it out (CS2: a smoke grenade puts a Molotov out; frost puts out
 * fire, and fire melts frost): where a dense area of `area` that reaches its
 * heart (floods its centre's tile) overlaps it, its strength falls at `rate`
 * a second × the share of its disc the other covers × the other's density
 * and strength; at 0 it is out ("smothered"). Several smother it together.
 */
export interface AreaSmother {
  readonly area: AreaId;
  readonly rate: number;
}

/**
 * A burning pool creeps (a Molotov's fuel on planks): on flammable floor —
 * the floor under its origin, `surfaces` its pace there (0..1) — its radius
 * grows at `creep` × that m/s while it burns (not fading, not wet), up to
 * `reach` × its definition's radius.
 */
export interface AreaSpread {
  readonly creep: number;
  readonly reach: number;
  readonly surfaces: Readonly<Partial<Record<string, number>>>;
  // appended (the push areas obey: sim/areas/push.ts)
  /** How readily a push fans it (a gust on a fire: × what the push gives it to grow, lean and burn on; 1 when absent, 0: not at all). */
  readonly fan?: number;
}

/**
 * How the weather dampens it (the sim's rules, pushed by the client's
 * weather: `rain` falling, the ground `wet`; under a roof neither): it ages
 * `life` × the wetness faster (burns out sooner) and burns at most
 * 1 − `strength` × the wetness strong (lower flames, a weaker dose).
 */
export interface AreaDamp {
  readonly life: number;
  readonly strength: number;
}

/**
 * It raises the ground it lies on (sim/areas/raise.ts: a hedge that grows where a seed lands): the tiles of a ring
 * round its origin — those whose middles lie between `inner` and `outer` m of it — stand solid while it lasts,
 * `height` m tall, of `wall`, each with `hp` hit points under `profile`, the area their owner (sim/damage/
 * owned-tiles.ts: a tile is never raised through a wall, another owner's tile, a body or a prop — that one is left
 * out —, takes blows as a tile does, and is put back exactly). They rise one after another round the ring over the
 * area's `swell`, in `steps` steps, and sink the same way over its `fade`; when the area ends they are what they
 * were. `burn`: what is hot (an area with `heat`) on a tile beside one of them takes that much of the area's
 * strength a second — it sinks as it loses it, and at none it is gone ("burned").
 */
export interface AreaRaise {
  readonly inner: number;
  readonly outer: number;
  readonly height: number;
  readonly wall: WallName;
  readonly hp: number;
  readonly profile?: string;
  readonly steps: number;
  readonly burn?: number;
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
  readonly smotheredBy?: readonly AreaSmother[];
  readonly spread?: AreaSpread;
  readonly damp?: AreaDamp;
  /** At once, of this definition; the oldest ends first (smoke: MAX_SMOKES, the GPU's budget). */
  readonly max: number;
  // appended (the sandbox tools: the moonlight, sim/dark-sight.ts)
  /** m: how far its light shows a soldier in the dark (× its strength; a line from it must reach): a flare, a fire. */
  readonly light?: number;
  // appended (the fix round: heat melts the snow, client/snow-melt.ts)
  /** It is hot: it melts the lying snow round itself out to this share of its radius as it is (× its strength). */
  readonly heat?: number;
  // appended (the freeze grenade: heat melts frost)
  /**
   * Heat melts it (frost): a blast that goes off in it or reaches its heart takes up to `blast` of its strength — all
   * of it when the blast's disc covers its own, less as it covers less (sim/areas/apply.ts `thawBlast`); at none left
   * it ends ("melted"). (A fire melts it through `smotheredBy`.)
   */
  readonly thaw?: { readonly blast: number };
  // appended (surfaces: what an area makes of the ground it lies on — sim/areas/ground.ts)
  /**
   * The grip its ground gives (0..1; 1 when absent: the floor's own): the share of their acceleration and braking
   * that soldiers keep on it (sim/soldiers.ts: on ice they cannot stop at once, nor turn on the spot), and of the
   * floor's friction for what rolls, slides and lands on it (the bounce motion, a weapon on the floor). As thin as it
   * is: the grip comes back as it fades or melts.
   */
  readonly grip?: number;
  /** How wet it makes the ground it lies on (0..1, × its strength and density): what the rain's wet ground does (`wetAt`) — a fire on it is damped, a current arcs further across it. */
  readonly wet?: number;
  /**
   * What it puts out, the other way round from `smotheredBy`: an area of `area` whose heart it reaches loses strength
   * at `rate` a second, by the same rule — so a definition can put out one it knows without that one knowing it.
   */
  readonly smothers?: readonly AreaSmother[];
  // appended (light and shadow: darkness, a column of sunlight — sim/areas/swallow.ts, follow.ts)
  /** It swallows light: whoever stands in it is unlit, and no light passes through it. */
  readonly swallows?: AreaSwallow;
  /** Its light sears: it is not swallowed, and burns away what swallows light. */
  readonly sears?: AreaSear;
  /**
   * It comes down from the sky (a column of light): it is wherever the sky is open over its disc — on both sides of a
   * wall alike, never under a roof (it stops at the roof: sim/roofs.ts) —, not where it would flood; it moves over
   * anything; and its light is judged from where it lands (the floor, a block's top, the roof).
   */
  readonly sky?: boolean;
  /** It follows its owner's aim point. */
  readonly follow?: AreaFollow;
  /** A second status it doses on the bodies in it, at `apply`'s beat and by its rule (a column that burns also spots). */
  readonly also?: Omit<AreaApply, "every">;
  // appended (what grows: a hedge — sim/areas/raise.ts)
  /** It raises a ring of tiles round its origin while it lasts, and puts them back when it ends. */
  readonly raises?: AreaRaise;
  // appended (what each client may know: sim/interest/kinds.ts)
  /**
   * m: it is heard all along while it lasts — a fire's roar, a column of light's (the audio's loops, as far as they
   * carry: audio/fire-loops.ts). Whoever is that near knows of it by ear, out of sight too. Absent: it is silent.
   */
  readonly heard?: number;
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
