/**
 * Occlusion rows: the texture layout and the sight constants, shared by the
 * GPU pass (glsl/occlusion.ts), the LIGHTING module that reads it, and the CPU
 * reference (client/sight.ts). A module of its own so the GLSL builders can
 * read it without importing the GL pass.
 *
 * The texture is OCC_ANGLES wide and OCC_ROWS tall, RGBA16F. Texel i of a row
 * covers the world angle rowAngle(i) = (i + 0.5) / OCC_ANGLES · 2π − π
 * (atan2 order, y down). Row 0 is the eye (fog of war), row 1 + i is light i.
 *
 * Every row is the one 2.5D line rule (sim/hitscan.ts) per angle from an
 * origin at a height: a light at its own, the eye at EYE_HEIGHT (1.6 m).
 *  - R: hard reach — metres to the first solid at least as tall as the
 *       origin (the origin's own tile excepted). For the eye: walls and tall
 *       blocks, or SMOKE_SEE_INTO past where the ray enters a dense smoke
 *       cloud it crosses for more than that (the sim's smoke rule).
 *  - G, B: where the low run along the ray starts and ends (= R when there
 *       is none): solids lower than the origin, its own tile included; a
 *       later run that starts inside the first one's shadow on the floor
 *       joins it. A light passes over a crate but the crate shadows the
 *       floor beyond it; the eye sees over it, and its top, but not the
 *       floor just behind it.
 *  - A: the tallest solid in that run (0 when there is none)
 * A point `dist` along the ray at height pz is lit (seen) when it is within
 * R and, past the run, the line from the origin to it clears the run's far
 * edge (rowShadow in glsl/lighting.ts, rowSees in client/sight.ts): so the
 * floor behind a low wall is hidden up to far · 1.6 / (1.6 − 0.95) ≈ 2.5 ×
 * far, the floor beyond is seen again, and anything above about 1.2 m
 * behind it is always seen — the sim's lineOfSight from the eye.
 *
 * Smoke rows (smoke-lights round, above the occlusion rows): light i's are
 * rows SMOKE_ROW0 + SMOKE_ROW_TEXELS · i … + SMOKE_ROW_TEXELS − 1, written only
 * for a light whose reach touches a cloud (uLightD.y), zero otherwise: where
 * the ray first enters and last leaves the clouds it may meet (s0, s1) and
 * the smoke it has crossed at ten steps between them (client/smoke-light.ts
 * smokeRow, glsl/smoke-light.ts). The texture is OCC_TEX_ROWS tall.
 */
import { SMOKE_SEE_DEPTH } from "../sim/los";
import { EYE_SIGHT_LIMIT, MAX_LIGHTS, MAX_SHARED_EYES } from "./frame-uniforms";

/** Angles per row. */
export const OCC_ANGLES = 512;
/** Row 0: the eye; row 1 + i: light i. */
export const OCC_ROWS = 1 + MAX_LIGHTS;
/** RGBA texels per angle of a light's smoke row (s0, s1, then ten steps of optical depth). */
export const SMOKE_ROW_TEXELS = 3;
/** The first smoke row: light i's start at SMOKE_ROW0 + SMOKE_ROW_TEXELS · i. */
export const SMOKE_ROW0 = OCC_ROWS;
/** First occlusion row for shared ally vision eyes (above the lights' smoke rows). */
export const SHARED_EYE_ROW0 = SMOKE_ROW0 + SMOKE_ROW_TEXELS * MAX_LIGHTS;
/** The occlusion texture's height: the occlusion rows, every light's smoke rows, and shared ally eye rows. */
export const OCC_TEX_ROWS = SHARED_EYE_ROW0 + MAX_SHARED_EYES;
/** "Nothing in the way" for rows with no light (and the eye row while fog of war is off). */
export const OCC_FAR = 1000;
/**
 * "Everything in the way": a reach of nothing (R, G, B) and no low run (A). What every row holds until the pass has
 * drawn it, and whenever it cannot — its program unusable, its draw failed (render/occlusion.ts). The rows fail
 * closed: no light passes a wall and the fog of war hides, never the reverse (smoke rows of zeros: no smoke crossed).
 */
export const OCC_BLOCKED = 0;
/**
 * How far the eye sees before giving up (m): past the corners of the widest
 * view. Mist, rain and snow shorten it (the sim's rules.visibility: the eye
 * row marches min(EYE_SIGHT_MAX, visibility), uWeather2.w).
 */
export const EYE_SIGHT_MAX = EYE_SIGHT_LIMIT;
/**
 * The eye sees this far into a dense smoke cloud (m), and a cloud it crosses
 * for less than this never hides anything: the sim's line of sight
 * (SMOKE_SEE_DEPTH in sim/los.ts), so the fog of war, the bots and a future
 * server agree on what smoke hides.
 */
export const SMOKE_SEE_INTO = SMOKE_SEE_DEPTH;
/** Tile crossings a row walks at most (covers EYE_SIGHT_MAX diagonally). */
export const SIGHT_STEPS = 100;
/**
 * A smoke hole's axis shorter than this (m) is a disc (a blast's hole) —
 * float32's threshold on the GPU (glsl/smoke-carve.ts), used by the CPU
 * reference too (client/sight-carve.ts).
 */
export const CARVE_AXIS_MIN = 1e-5;
