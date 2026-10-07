/**
 * Models from parts (docs/design/foundation.md §3.10, work package P7b): a
 * model is a list of primitive parts in its own frame, packed into the model
 * atlas (render/model-atlas.ts) and drawn by one GLSL loop (render/glsl/
 * model.ts): the gun in a soldier's hands, a weapon on the floor, and later
 * projectiles, emplacements, drones and vehicles. A look is data, not a new
 * shader.
 *
 * The frame is the weapon frame the rig and the effects already use
 * (client/rig/holds.ts): origin at the firing hand's grip, x forward along the
 * barrel, y to the right, z up, in metres (the soldiers' body space for
 * items: the draw scales them with the soldier).
 *
 * A part is either **flat** (h0 = h1 = 0): laid at its own plane with
 * height-field normals from its profile (a tube looks round, a box's edges
 * catch the light) — today's technique for guns, and cheap; or **solid**:
 * met by the camera ray in 3D (a box's side faces, a tube seen end on), so it
 * can be drawn from any side: a gun lying on its side on the floor, a hull, a
 * wheel, a turret.
 *
 * The numbers in SHAPE, ANIM, DETAIL, FINISH and PART_FLAG are the atlas's:
 * the GLSL reads the same values (render/glsl/model-defs.ts generates its
 * #defines from these tables). Append only. Each table has a field of a
 * part's code to grow in (render/model-code.ts CODE: 32 shapes, 128
 * animations, 64 patterns, 10 flags), and a number past its field throws
 * as the atlas is packed.
 */
import type { WeaponGeometry } from "../rig/holds";

export type ModelId = string;
export type MaterialId = string;

/** A point or a size in a model's frame (m): x forward, y right, z up. */
export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A part's turn in its model's frame (rad): yaw about z (toward +y), pitch (its +x end up), roll about its x (its +y side up). */
export interface Turn {
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}

/**
 * The primitives. box: a (tapered) box, rounded edges; tube: a cylinder or a
 * cone along its x; ball: an ellipsoid; disc: a cylinder standing on its end
 * (along its z); ring: a torus in its xy plane (always drawn flat); cluster:
 * `n` tubes round its x axis (rotary barrels); custom: bespoke GLSL
 * (render/glsl/model-custom.ts), the escape hatch.
 */
export const SHAPE = { box: 0, tube: 1, ball: 2, disc: 3, ring: 4, cluster: 5, custom: 15 } as const;
export type PartShape = keyof typeof SHAPE;

/**
 * What moves a part, and the per-draw value that drives it (render/glsl/
 * model.ts: `anim` = action, light, spin, heat; `anim2` = the magazine's
 * state, turret yaw, barrel pitch, wheel turn).
 *  - action: slides back along −x by `travel` × action (a bolt, a pump, a slide)
 *  - light:  its glow × the light (a weapon light's lens)
 *  - spin:   turns about its own x by the spin angle (a cluster: rotary barrels), and glows with heat as they do
 *  - heat:   glows with heat, a dull red brightening to orange (a barrel after a long burst)
 *  - mag:    hidden while the magazine is out of the gun (a reload)
 *  - turret: turns about the model's turret pivot by the turret yaw
 *  - barrel: pitches about the barrel pivot, then turns with the turret
 *  - wheel:  turns about its own axis (its tread) by the wheel angle
 *  - steer, track: reserved for vehicles (a steered wheel; a track's scroll)
 *  - lid:    (appended, the Phase 3 heavies) hinged at its +x end, its −x end rises by `travel` rad × action: a
 *            machine gun's feed cover raised in a belt reload (the rig keys the action; a part with no turn)
 *  - chain:  (appended, Phase 4's chainsaw) its surface pattern runs along its x by the spin value (m) × `travel`
 *            (±1: the way it runs), blurred by the heat value (the revs): a saw chain round its bar
 *  - crane:  (appended, the Arsenal polish) swung out about the model's crane (`ModelDef.crane`: a hinge along x) by
 *            `travel` rad × the swing (anim2.y: 0 shut .. 1 out), its +y side rising: a revolver's cylinder in a
 *            reload; a cluster on it turns by the spin angle as every cluster does (a chamber a shot)
 *  (the vehicles, Phase 8: a model flagged `vehicle` reads uExtra[1] and [2] — its steering, embers, livery, scorch)
 *  - wheel:  turns about its own x (its axle: a wheel is a tube turned across the hull) by anim2's wheel turn
 *  - steer:  a front wheel: turned about its own centre's z by the steering (uExtra[1].x), then as `wheel`
 *  - brake:  a tail lamp: glows × the action value (the brakes, 0..1), dimly with the lights (a running light)
 */
export const ANIM = { none: 0, action: 1, light: 2, spin: 3, heat: 4, mag: 5, turret: 6, barrel: 7, wheel: 8, steer: 9, track: 10, lid: 11, chain: 12, crane: 13, brake: 14 } as const;
export type AnimChannel = keyof typeof ANIM;

/**
 * A surface pattern over a part, `n` repeats (drawn only where it is more than
 * a couple of pixels across). ribs: grooves across x (a pump, a suppressor);
 * serrate: fine lines across x (a slide, a rail); grid: a frag grid (a ball
 * or a tube); holes: vent holes round a tube; knurl: diamond knurling;
 * slots: slots cut round the +x end of a tube (a flash hider, a brake); bore:
 * the dark bore in a tube's +x cap (`param` its radius); tread (appended, the vehicles): a tyre's lugs, chevrons
 * across its width round its circumference (`n` round it), turning with the wheel.
 */
export const DETAIL = { none: 0, ribs: 1, serrate: 2, grid: 3, holes: 4, knurl: 5, slots: 6, bore: 7, tread: 8 } as const;
export type Detail = keyof typeof DETAIL;

/** How a material's surface is shaded (render/glsl/model-materials.ts). */
/** (livery, appended with the vehicles: paint whose colour is the draw's — a pickup's faded blue, a technical's tan.) */
/** (fabric, appended with the armours: woven cloth — cordura, canvas, jute —, its ripstop grid `grain` cells a metre.) */
/** (hex, appended with the armours: a stealth suit's weave — hexagonal cells, `grain` a metre, a sheen running over them.) */
export const FINISH = { plain: 0, metal: 1, polymer: 2, wood: 3, paint: 4, rubber: 5, glass: 6, emissive: 7, livery: 8, fabric: 9, hex: 10 } as const;
export type Finish = keyof typeof FINISH;

/** Bits of a part's flags. solid: met by the ray in 3D; turned: has a turn; round: rounded tube caps; curve: the taper is t² (a blade). */
export const PART_FLAG = { solid: 1, turned: 2, round: 4, curve: 8 } as const;

/**
 * A primitive part, as the atlas stores it. Sizes are halves: `len` along the
 * part's x, `w0`/`w1` across (y) at −len and +len, `h0`/`h1` up (z) at −len and
 * +len. Per shape: a ball's radii are len, w0 and h0 (or w0 when flat); a
 * disc's radius is w0 and its half height h0; a ring's radius is len and its
 * tube's w0; a cluster's tubes have radius w0, sit `param` from its axis,
 * `n` of them. `round`: a box's corner radius, or 1 for a tube with rounded
 * caps. `bevel`: how wide the rounded edge the light catches is (m).
 */
export interface PartDef {
  readonly shape: PartShape;
  readonly at: Point3;
  readonly len: number;
  readonly w0: number;
  readonly w1: number;
  readonly h0: number;
  readonly h1: number;
  readonly mat: MaterialId;
  readonly round?: number;
  readonly bevel?: number;
  /** Shape's own: a cluster's radius, a bore's radius. */
  readonly param?: number;
  readonly turn?: Turn;
  readonly detail?: Detail;
  /** Repeats of the detail, or a cluster's tubes. */
  readonly n?: number;
  readonly anim?: AnimChannel;
  /** What the animation moves it by (an action's travel, m). */
  readonly travel?: number;
  /** Taper as t² (a blade's point), flat parts only. */
  readonly curve?: boolean;
  /** A custom part's number (render/model-atlas.ts CUSTOM_PARTS, render/glsl/model-custom.ts). */
  readonly custom?: number;
}

/** The magazine the off hand holds in a reload (MAG_STATE.InHand): its half length and colour (linear). */
export interface HeldMag {
  readonly len: number;
  readonly color: readonly [number, number, number];
}

/**
 * How a model lies on the floor (a dropped weapon). `roll`: turned about its
 * x this far (π/2: on its left side, the right side up); it rests on its lowest
 * point, centred on its bounds. `legacy`: today's rule for the custom-part
 * weapons (the grip `mid` m behind the centre, the bore 2 cm up, their
 * contact shadow's half size) — pixel for pixel what they drew before the atlas.
 */
export interface RestPose {
  readonly roll: number;
  readonly legacy?: { readonly mid: number; readonly shadow: readonly [number, number] };
  // appended (Phase 4: a riot shield lies on its back)
  /** Pitched this far about its y as it lies (π/2: its +x end up — a shield's face, up), after its roll. */
  readonly pitch?: number;
}

/** Pivots of a model's moving groups (vehicles): what turns with the turret, what pitches with the gun. */
export interface Pivots {
  readonly turret: Point3;
  readonly barrel: Point3;
}

export interface ModelDef {
  readonly id: ModelId;
  /** ≤ ITEM_PARTS (32) for items, ≤ MAX_PARTS (256) for vehicles, emplacements and buildings (render/model-atlas.ts). */
  readonly parts: readonly PartDef[];
  /** An item's grips and the effects' anchors (today's WEAPON_GEOMETRY; the rig and the effects read the item's). */
  readonly anchors?: WeaponGeometry;
  readonly rest?: RestPose;
  readonly held?: HeldMag;
  readonly pivots?: Pivots;
  /** Extent of the custom parts (the loop culls by it): min and max corners, model frame. */
  readonly extent?: { readonly min: Point3; readonly max: Point3 };
  // appended (the Phase 3 heavies)
  /**
   * Where a feed chute meets it (atlas H7): a minigun's feed, and on the ammo pack its wearer carries, the chute's
   * outlet. The soldier shader runs the chute between the two (render/glsl/entity-soldier-kit.ts).
   */
  readonly hose?: Point3;
  // appended (the Arsenal polish: the R8's cylinder)
  /**
   * A revolver's crane: the hinge (an axis along x through this point; its x is unused) its `crane` parts swing out
   * on (atlas H5, where a vehicle keeps its turret's pivot: a model has one or the other).
   */
  readonly crane?: Point3;
  // appended (Phase 8: the vehicles)
  /**
   * A vehicle's hull (atlas H0 flag 2): its draw's uExtra[1] and [2] carry its steering, its embers (a burning wreck),
   * its livery's colour and its scorch (0 new .. 1 burnt out: charred, rusted, the tyres gone).
   */
  readonly vehicle?: boolean;
  // appended (Heist's world pieces: doors and switches, client/looks/fixtures/)
  /**
   * Part of the building (atlas H0 flag 4): a door's leaf and frame, a switch on its wall. It is lit as the walls
   * round it are — by the sun, the sky and the lamps — and takes no rim light of its own by night (the cool rim that
   * lets a weapon on the floor be found in the dark would make a door glow out of its wall).
   */
  readonly fixture?: boolean;
  // appended (the armours: client/looks/armour/)
  /**
   * Worn on a body (an armour's piece, a suit's): drawn as a vehicle's hull is, with its draw's uExtra[1] and [2] — its
   * paint (a `livery` part's colour: the wearer's team, the ground under a ghillie), its scorch and embers (a burning
   * suit), how much of it shows (uExtra[1].w: a body fading in the fog, a translucent suit; 0 all of it) — and, as a
   * fixture is, lit by the world's light alone: no rim of its own at night (the body it is worn on keeps none either).
   * (Atlas H0 flags 2 and 4.)
   */
  readonly dressed?: boolean;
}

/** A material: how a part's surface looks. Colours are linear RGB. */
export interface MaterialDef {
  readonly id: MaterialId;
  readonly albedo: readonly [number, number, number];
  readonly spec: number;
  readonly gloss: number;
  readonly finish: Finish;
  /** How much its edges wear (0..1), and to what colour (bare metal under paint, a lighter edge on polymer). */
  readonly wear: number;
  readonly wearTo: readonly [number, number, number];
  /** Emitted light: always (emissive), or by the part's animation (a light, heat). */
  readonly glow: readonly [number, number, number];
  /** Grain or brushing scale (repeats per metre along the part), 0 none. */
  readonly grain: number;
  // appended (Phase 4: the riot shield's polycarbonate)
  /** How much of what is behind it shows through (0 opaque, the default .. 1 invisible): a clear plate. */
  readonly clear?: number;
}
