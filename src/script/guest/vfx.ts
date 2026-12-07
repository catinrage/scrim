/**
 * Data-driven custom 3D VFX, dynamic lights, 3D beams/tethers, and world decals.
 * Purely cosmetic: causes no damage, collision, concealment, or gameplay noise.
 */
import { N } from "./_natives";
import type { VfxDecalStyle, VfxParticleShape } from "../../sim/content/vfx-shapes";
export type { VfxDecalStyle, VfxParticleShape } from "../../sim/content/vfx-shapes";

export interface VfxParticleLayerSpec {
  readonly kind: "particles";
  /** Particle count (1..64). */
  readonly count: number;
  readonly shape: VfxParticleShape;
  /** Outward radial speed [min, max] in m/s. */
  readonly speed: readonly [number, number];
  /** Angular spread in radians (0..2π; default full 2π). */
  readonly spread?: number;
  /** Downward acceleration in m/s² (-50..50). */
  readonly gravity?: number;
  /** Velocity damping (0..30). */
  readonly drag?: number;
  /** Particle lifetime [min, max] in seconds (0.02..15). */
  readonly life: readonly [number, number];
  readonly sizeStart: number;
  readonly sizeEnd: number;
  /** Start hex colour ("#rrggbb"). */
  readonly colorStart: string;
  /** Optional end hex colour ("#rrggbb"). */
  readonly colorEnd?: string;
  /** Emissive HDR boost (0..8). */
  readonly emissive?: number;
  /** Spawn height offset above ground in metres (0..8). */
  readonly z?: number;
  /** Vertical velocity [min, max] in m/s (-30..30). */
  readonly zSpeed?: readonly [number, number];
  /** Spawn disc radius in metres (0..20). */
  readonly radius?: number;
}

export interface VfxShockLayerSpec {
  readonly kind: "shock";
  readonly radius: number;
  readonly strength?: number;
  readonly duration?: number;
  readonly color?: string;
}

export interface VfxLightLayerSpec {
  readonly kind: "light";
  readonly color: string;
  readonly radius: number;
  readonly intensity?: number;
  readonly duration?: number;
  readonly z?: number;
  readonly flicker?: number;
}

export interface VfxBeamLayerSpec {
  readonly kind: "beam";
  readonly width: number;
  readonly color: string;
  readonly colorEnd?: string;
  readonly glow?: number;
  readonly jitter?: number;
  readonly duration?: number;
}

export interface VfxDecalLayerSpec {
  readonly kind: "decal";
  readonly style: VfxDecalStyle;
  readonly radius: number;
  readonly color: string;
  readonly duration?: number;
}

export type VfxLayerSpec =
  | VfxParticleLayerSpec
  | VfxShockLayerSpec
  | VfxLightLayerSpec
  | VfxBeamLayerSpec
  | VfxDecalLayerSpec;

/** A custom multi-layer VFX recipe registered with `vfx.define(id, recipe)`. */
export interface VfxRecipeSpec {
  /** 1..8 layers executed together when the recipe is emitted. */
  readonly layers: readonly VfxLayerSpec[];
}

/** Placement, orientation, tint, and recipient options for `vfx.emit(id, options)`. */
export interface VfxEmitOptions {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  /** Far end of a beam/line effect in metres (tx and ty must both be given or omitted). */
  readonly tx?: number;
  readonly ty?: number;
  readonly tz?: number;
  /** Uniform scale multiplier (0.1..12; default 1). */
  readonly scale?: number;
  /** Optional "#rrggbb" tint override. */
  readonly color?: string;
  /** Orientation angle in radians (used by spread cones, decals, and untargeted beams). */
  readonly angle?: number;
  /** Soldier id, or -1 for everyone. Mutually exclusive with team. */
  readonly to?: number;
  /** Team index, or -1 for everyone. Mutually exclusive with to. */
  readonly team?: number;
}

/** Persistent dynamic 3D point or spot light created via `vfx.addLight(id, spec)`. */
export interface DynamicLightSpec {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  readonly color: string;
  readonly radius: number;
  readonly intensity?: number;
  /** Spotlight cone angle in radians (omitted: omnidirectional point light). */
  readonly coneAngle?: number;
  /** Spotlight direction angle in radians (atan2(dy, dx)). */
  readonly coneDir?: number;
  /** Flicker amplitude (0..1). */
  readonly flicker?: number;
  /** Pulse frequency in Hz (0..30). */
  readonly pulseSpeed?: number;
  /** Lifetime in seconds (0 or omitted: persists until removed). */
  readonly duration?: number;
  /** Optional team index (-1 or omitted: visible to everyone). */
  readonly team?: number;
}

/** Persistent 3D beam or tether created via `vfx.addBeam(id, spec)`. */
export interface PersistentBeamSpec {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  readonly tx: number;
  readonly ty: number;
  readonly tz?: number;
  readonly width?: number;
  readonly color?: string;
  readonly glow?: number;
  readonly jitter?: number;
  /** Lifetime in seconds (0 or omitted: persists until removed). */
  readonly duration?: number;
  /** Optional team index (-1 or omitted: visible to everyone). */
  readonly team?: number;
}

/** Persistent ground decal, rune, or ring created via `vfx.addDecal(id, spec)`. */
export interface PersistentDecalSpec {
  readonly x: number;
  readonly y: number;
  readonly style: VfxDecalStyle;
  readonly radius: number;
  readonly color?: string;
  readonly angle?: number;
  /** Lifetime in seconds (0 or omitted: persists until removed). */
  readonly duration?: number;
  /** Optional team index (-1 or omitted: visible to everyone). */
  readonly team?: number;
}

/** Custom data-driven VFX recipes, dynamic 3D lights, 3D beams/tethers, and world decals. */
export const vfx = Object.freeze({
  define(id: string, recipe: VfxRecipeSpec): boolean {
    return N.vfxDo("define", id, JSON.stringify(recipe));
  },
  emit(id: string, options: VfxEmitOptions): boolean {
    return N.media("vfx", id, JSON.stringify(options));
  },
  addLight(id: string, spec: DynamicLightSpec): boolean {
    return N.vfxDo("addLight", id, JSON.stringify(spec));
  },
  removeLight(id: string): boolean {
    return N.vfxDo("removeLight", id, "");
  },
  addBeam(id: string, spec: PersistentBeamSpec): boolean {
    return N.vfxDo("addBeam", id, JSON.stringify(spec));
  },
  removeBeam(id: string): boolean {
    return N.vfxDo("removeBeam", id, "");
  },
  addDecal(id: string, spec: PersistentDecalSpec): boolean {
    return N.vfxDo("addDecal", id, JSON.stringify(spec));
  },
  removeDecal(id: string): boolean {
    return N.vfxDo("removeDecal", id, "");
  },
  clear(): void {
    N.vfxDo("clear", "", "");
  },
});
