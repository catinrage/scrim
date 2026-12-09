/**
 * Tier 1 & Tier 4 scriptable graphics API: match-wide and per-player post-processing, atmosphere, camera,
 * one-shot screen juice (shake & flash), and validated custom GLSL post shaders.
 *
 * Persistent state replicates through `sim.state.scripts` with owner > team > public precedence; one-shot
 * shake/flash effects replicate through `scriptMedia` events. Zero wire protocol changes; fully replayable.
 */
import { N } from "./_natives";
import type { Player } from "./players";

/** Match-wide, per-team, or per-player post-processing colour grade & screen effects (all optional; clamped to safe bounds). */
export interface PostOverride {
  /** Colour saturation (`0` = pure grayscale, `1` = normal, up to `2.5`). */
  readonly saturation?: number;
  /** Contrast multiplier (`0.2..2.5`, default `1`). */
  readonly contrast?: number;
  /** Additive brightness offset (`-0.8..0.8`, default `0`). */
  readonly brightness?: number;
  /** Exposure multiplier (`0.2..3.0`, default `1`). */
  readonly exposure?: number;
  /** Colour tint in `"#rrggbb"` format. */
  readonly tint?: string;
  /** Tint blend strength (`0..1`). */
  readonly tintStrength?: number;
  /** Split-toning shadow colour (`"#rrggbb"`). */
  readonly shadowTint?: string;
  /** Split-toning highlight colour (`"#rrggbb"`). */
  readonly highlightTint?: string;
  /** Split-toning blend strength (`0..1`). */
  readonly splitToneStrength?: number;
  /** Hue rotation in degrees (`-180..180`). */
  readonly hueShift?: number;
  /** Sepia tone blend (`0..1`). */
  readonly sepia?: number;
  /** Colour inversion blend (`0..1`). */
  readonly invert?: number;
  /** Colour posterization levels (`0` = off, `2..32`). */
  readonly posterize?: number;
  /** Pixelation block size in screen pixels (`0` = off, `2..16`). */
  readonly pixelate?: number;
  /** CRT scanline intensity (`0..1`). */
  readonly scanlines?: number;
  /** Extra screen-edge vignette (`0..1`). */
  readonly vignette?: number;
  /** Extra film grain intensity (`0..1`). */
  readonly grain?: number;
  /** Extra chromatic aberration (`0..1`). */
  readonly chromaticAberration?: number;
  /** Screen blur amount (`0..1`). */
  readonly blur?: number;
  /** HDR bloom multiplier (`0..3`, default `1`). */
  readonly bloom?: number;
  /** Seconds to smoothly transition into this override (default `0.25`). */
  readonly transition?: number;
}

/** Match-wide atmospheric colour, fog, heat shimmer, and wind override. */
export interface AtmosphereOverride {
  /** Atmospheric fog colour (`"#rrggbb"`). */
  readonly fogColor?: string;
  /** Atmospheric fog density (`0..1`). */
  readonly fogDensity?: number;
  /** Sunlight colour tint (`"#rrggbb"`). */
  readonly sunTint?: string;
  /** Sky/ground ambient colour tint (`"#rrggbb"`). */
  readonly ambientTint?: string;
  /** Heat shimmer strength (`0..1`). */
  readonly heat?: number;
  /** Wind X velocity in m/s (`-20..20`). */
  readonly windX?: number;
  /** Wind Y velocity in m/s (`-20..20`). */
  readonly windY?: number;
  /** Seconds to smoothly transition into this override (default `0.25`). */
  readonly transition?: number;
}

/** Match-wide or per-player 2D/2.5D camera override (zoom, offset, fixed lock, entity follow, look-ahead). */
export interface CameraOverride {
  /** Zoom factor (`0.45..2.2`; `>1` zooms in, `<1` zooms out). */
  readonly zoom?: number;
  /** Horizontal world-space camera offset in metres (`-30..30`). */
  readonly offsetX?: number;
  /** Vertical world-space camera offset in metres (`-30..30`). */
  readonly offsetY?: number;
  /** Camera roll angle in degrees (`-15..15`). */
  readonly roll?: number;
  /** Lock camera horizontally to a fixed world X coordinate (metres). */
  readonly lockX?: number;
  /** Lock camera vertically to a fixed world Y coordinate (metres). */
  readonly lockY?: number;
  /** Follow a world entity id instead of the local soldier (-1 clears). */
  readonly followEntity?: number;
  /** Follow another soldier id instead of the local soldier (-1 clears). */
  readonly followSoldier?: number;
  /** Enable or disable cursor look-ahead offset (false for fixed arena/RTS framing). */
  readonly lookAhead?: boolean;
  /** Seconds to smoothly transition into this override (default `0.25`). */
  readonly transition?: number;
}

/** Safe numeric uniform value passed to a validated custom post shader (`float` or `vec2`/`vec3`/`vec4`). */
export type ShaderUniformValue = number | readonly number[];
/** Map of uniform name to scalar or vector value (up to 16 entries). */
export type ShaderUniforms = Readonly<Record<string, ShaderUniformValue>>;

function targetOf(who: Player | number | undefined): [number, number] {
  if (who === undefined) return [-1, -1];
  if (typeof who === "number") return [-1, who];
  return [who.id, -1];
}

export const graphics = Object.freeze({
  /** Set or clear (`null`) the match-wide post-processing override. */
  setPost(spec: PostOverride | null): void {
    N.gfx("post", -1, -1, spec === null ? "" : JSON.stringify(spec));
  },
  /** Set or clear (`null`) a player-specific post-processing override (takes precedence over team and match). */
  setPostFor(who: Player, spec: PostOverride | null): void {
    N.gfx("post", who.id, -1, spec === null ? "" : JSON.stringify(spec));
  },
  /** Set or clear (`null`) a team-wide post-processing override (takes precedence over match). */
  setPostTeam(team: number, spec: PostOverride | null): void {
    N.gfx("post", -1, team, spec === null ? "" : JSON.stringify(spec));
  },
  /** Set or clear (`null`) the match-wide atmosphere override (fog, lighting tints, heat, wind). */
  setAtmosphere(spec: AtmosphereOverride | null): void {
    N.gfx("atmo", -1, -1, spec === null ? "" : JSON.stringify(spec));
  },
  /** Set or clear (`null`) the match-wide camera override. */
  setCamera(spec: CameraOverride | null): void {
    N.gfx("cam", -1, -1, spec === null ? "" : JSON.stringify(spec));
  },
  /** Set or clear (`null`) a player-specific camera override (takes precedence over match). */
  setCameraFor(who: Player, spec: CameraOverride | null): void {
    N.gfx("cam", who.id, -1, spec === null ? "" : JSON.stringify(spec));
  },
  /** Trigger a one-shot camera shake (`who`: omitted = everyone, `Player` = that player, `number` = team index). */
  shake(intensity: number, duration = 0.3, who?: Player | number): boolean {
    const [to, team] = targetOf(who);
    return N.gfxEvent("gfxShake", to, team, JSON.stringify({ intensity, duration }));
  },
  /** Trigger a one-shot coloured screen flash (`who`: omitted = everyone, `Player` = that player, `number` = team index). */
  flash(color: string, amount = 0.6, duration = 0.35, who?: Player | number): boolean {
    const [to, team] = targetOf(who);
    return N.gfxEvent("gfxFlash", to, team, JSON.stringify({ color, amount, duration }));
  },
  /** Activate or clear (`null`) a validated package post shader match-wide (from `shaders/<id>.frag`). */
  setShader(shaderId: string | null, uniforms?: ShaderUniforms): void {
    N.gfx("shader", -1, -1, shaderId === null ? "" : JSON.stringify({ id: shaderId, ...(uniforms ? { uniforms } : {}) }));
  },
  /** Activate or clear (`null`) a validated package post shader for one player. */
  setShaderFor(who: Player, shaderId: string | null, uniforms?: ShaderUniforms): void {
    N.gfx("shader", who.id, -1, shaderId === null ? "" : JSON.stringify({ id: shaderId, ...(uniforms ? { uniforms } : {}) }));
  },
  /** Update a single uniform value on the active match-wide or player-specific custom post shader. */
  setUniform(name: string, value: ShaderUniformValue, who?: Player): void {
    N.gfx("uniform", who ? who.id : -1, -1, JSON.stringify({ name, value }));
  },
});
