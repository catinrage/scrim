/**
 * Render-owned procedural 3D model & material data schema (`render/model-atlas.ts`, `render/model-code.ts`,
 * `render/model-bounds.ts`, `render/glsl/model-defs.ts`).
 *
 * The numbers in `SHAPE`, `ANIM`, `DETAIL`, `FINISH`, and `PART_FLAG` are the atlas's binary contract:
 * GLSL reads the same values (`render/glsl/model-defs.ts` generates its `#define`s from these tables).
 * Append-only. Re-exported by `client/looks/model-types.ts` and `client/rig/holds.ts`.
 */

export type ModelId = string;
export type MaterialId = string;

/** A point or a size in a model's frame (m): x forward, y right, z up. */
export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A point in the weapon frame (forward along the barrel, right, up). */
export interface WPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Grip, muzzle, bore, and animation anchor geometry for a held item model. */
export interface WeaponGeometry {
  /** Back of the stock (or grip) and the muzzle, along the barrel. */
  readonly butt: number;
  readonly muzzle: number;
  /** Bore height above the grip point (the barrel sits over the hand). */
  readonly bore: number;
  /** Where the off hand holds it (rifles: the handguard or pump; pistol: wrapped round the grip). */
  readonly support: WPoint | null;
  /** Ejection port (casings leave to the right). */
  readonly port: WPoint;
  /** Magazine well (reloads), or the loading port for shells. */
  readonly magWell: WPoint;
  /** Charging handle, bolt handle or slide serrations (the reload's last stage). */
  readonly handle: WPoint;
  /** How far the pump, bolt or slide travels back (m). */
  readonly travel: number;
  /** Half the recoil kick (m) the gun comes back per shot. */
  readonly kick: number;
  /** How far forward it reaches when that is past its muzzle (m): an RPG's warhead sitting in its mouth. */
  readonly tip?: number;
}

/** A part's turn in its model's frame (rad): yaw about z (toward +y), pitch (its +x end up), roll about its x (its +y side up). */
export interface Turn {
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}

/** Primitive part shapes (append-only; GLSL reads these codes via `render/glsl/model-defs.ts`). */
export const SHAPE = { box: 0, tube: 1, ball: 2, disc: 3, ring: 4, cluster: 5, custom: 15 } as const;
export type PartShape = keyof typeof SHAPE;

/** Per-part animation channels (append-only; GLSL reads these codes via `render/glsl/model-defs.ts`). */
export const ANIM = { none: 0, action: 1, light: 2, spin: 3, heat: 4, mag: 5, turret: 6, barrel: 7, wheel: 8, steer: 9, track: 10, lid: 11, chain: 12, crane: 13, brake: 14 } as const;
export type AnimChannel = keyof typeof ANIM;

/** Surface pattern codes (append-only; GLSL reads these codes via `render/glsl/model-defs.ts`). */
export const DETAIL = { none: 0, ribs: 1, serrate: 2, grid: 3, holes: 4, knurl: 5, slots: 6, bore: 7, tread: 8 } as const;
export type Detail = keyof typeof DETAIL;

/** Surface shading finishes (append-only; GLSL reads these codes via `render/glsl/model-materials.ts`). */
export const FINISH = { plain: 0, metal: 1, polymer: 2, wood: 3, paint: 4, rubber: 5, glass: 6, emissive: 7, livery: 8, fabric: 9, hex: 10 } as const;
export type Finish = keyof typeof FINISH;

/** Bits of a part's flags. */
export const PART_FLAG = { solid: 1, turned: 2, round: 4, curve: 8 } as const;

/** A primitive part, as the atlas stores it. */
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
  readonly param?: number;
  readonly turn?: Turn;
  readonly detail?: Detail;
  readonly n?: number;
  readonly anim?: AnimChannel;
  readonly travel?: number;
  readonly curve?: boolean;
  readonly custom?: number;
}

/** The magazine the off hand holds in a reload (`MAG_STATE.InHand`): its half length and colour (linear). */
export interface HeldMag {
  readonly len: number;
  readonly color: readonly [number, number, number];
}

/** How a model lies on the floor (a dropped weapon). */
export interface RestPose {
  readonly roll: number;
  readonly legacy?: { readonly mid: number; readonly shadow: readonly [number, number] };
  readonly pitch?: number;
}

/** Pivots of a model's moving groups (vehicles): what turns with the turret, what pitches with the gun. */
export interface Pivots {
  readonly turret: Point3;
  readonly barrel: Point3;
}

export interface ModelDef {
  readonly id: ModelId;
  readonly parts: readonly PartDef[];
  readonly anchors?: WeaponGeometry;
  readonly rest?: RestPose;
  readonly held?: HeldMag;
  readonly pivots?: Pivots;
  readonly extent?: { readonly min: Point3; readonly max: Point3 };
  readonly hose?: Point3;
  readonly crane?: Point3;
  readonly vehicle?: boolean;
  readonly fixture?: boolean;
  readonly dressed?: boolean;
}

/** A material: how a part's surface looks. Colours are linear RGB. */
export interface MaterialDef {
  readonly id: MaterialId;
  readonly albedo: readonly [number, number, number];
  readonly spec: number;
  readonly gloss: number;
  readonly finish: Finish;
  readonly wear: number;
  readonly wearTo: readonly [number, number, number];
  readonly glow: readonly [number, number, number];
  readonly grain: number;
  readonly clear?: number;
}
