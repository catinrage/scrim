/**
 * Shared render/GLSL contract constants (`src/render/glsl/*`), re-exported by their corresponding
 * `src/client/*` modules so `src/render/` never imports upward from `src/client/`.
 */
import { CARVE } from "../sim/smoke-carve";

/** Roof material indices shared between `client/overhead.ts` and `render/glsl/entity-roof.ts`. */
export const ROOF_MATERIAL = { tiles: 0, planks: 1, tin: 2, canvas: 3 } as const;
export type RoofMaterialName = keyof typeof ROOF_MATERIAL;

/** Additive particle batch kinds (`render/glsl/particles.ts`, `client/particles.ts`). Append-only. */
export const GLOW_KIND = { Glow: 0, Spark: 1, Ring: 2, Streak: 3, Star: 4, Tracer: 5, Flame: 6, Front: 7, Beam: 8 } as const;

/** Alpha-lit particle batch kinds (`render/glsl/particles.ts`, `client/particles.ts`). Append-only. */
export const LIT_KIND = {
  Puff: 0,
  Dust: 1,
  Chunk: 2,
  Droplet: 3,
  Casing: 4,
  Slab: 5,
  WallMark: 6,
  Smoke: 7,
  Brick: 8,
  Flare: 9,
  Tracer: 10,
  Fire: 11,
  CarvedSmoke: 12,
  Gas: 13,
  Flames: 14,
  Fuel: 15,
  Core: 16,
  Beam: 17,
  Molten: 18,
  Stream: 19,
  Wire: 20,
  Shade: 21,
} as const;

/** Smoke/gas/frost/fire flood-fill soft edge range (`client/smoke-flood.ts`, `render/glsl/smoke-flood.ts`). */
export const FLOOD_EDGE = { from: 0.5, to: 0.8 } as const;

/** Character draw scale (`client/rig/space.ts`, `render/glsl/entity-soldier-common.ts`). */
export const DRAW_SCALE = {
  /** Across the floor (the footprint the camera sees from above). */
  xy: 1.18,
  /** Height (how far a body leans away from the centre of the screen). */
  z: 1.06,
} as const;

/** Smoke veil optical-depth parameters (`client/smoke-veil.ts`, `render/glsl/smoke-veil.ts`, `dark.ts`). */
export const VEIL = {
  extinction: 7,
  inner: 0.5,
  outer: 1.0,
  full: 1.9,
  top: 2.8,
  carveEdge: CARVE.edge,
  root: { in: 0.45, out: 0.95 },
  localMin: 0.55,
  bubble: { inner: 0.5, outer: 1.3, thin: 0.6 },
  depthCut: 0.85,
} as const;

/** Smoke-lit ray-integration parameters (`client/smoke-light.ts`, `render/glsl/smoke-light.ts`). */
export const SMOKE_LIGHT = {
  extinction: 2.5,
  samples: 10,
  spread: 1.5,
  substeps: 2,
  glow: 0.7,
  diffuse: 0.45,
  diffuseReach: 4,
  glowMax: 1.6,
  fade: 0.5,
} as const;

/** Normalized step position `k` (`0..SMOKE_LIGHT.samples`) along a smoke-light row. */
export const rowStep = (k: number): number => (k / SMOKE_LIGHT.samples) ** SMOKE_LIGHT.spread;

/** Upwind shelter sampling parameters (`client/weather-cover.ts`, `render/glsl/weather-surface.ts`). */
export const LEE_REACH = 2.6;
export const LEE_STEPS = [0.7, 1.4, 2.1] as const;
export const LEE_HEIGHT = 1.1;

/** Quad-rotor drone arm & rotor radii shared between `client/looks/drone/models.ts` and `render/glsl/entity-drone.ts`. */
export const DRONE_ARM = 0.175;
export const DRONE_ROTOR_R = 0.125;
