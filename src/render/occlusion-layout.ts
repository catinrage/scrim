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
 * Light rows:
 *  - R: hard reach — metres to the first solid at least as tall as the light
 *  - G, B: where the first lower solid run along the ray starts and ends
 *       (= R when there is none): a light passes over a crate, but the crate
 *       still throws a shadow beyond it
 *  - A: the tallest solid in that run (0 when there is none)
 *
 * The eye's row (PLAN §3: every solid blocks sight):
 *  - R: floor reach — metres to the first solid of any height, or
 *       SMOKE_SEE_INTO past where the ray enters a dense smoke cloud it
 *       crosses for more than that (the sim's rule, sim/los.ts: what
 *       Visibility.canSee tests with lineOfSight)
 *  - G: low-top reach — when that solid is low (crates, sandbags, low walls),
 *       the far edge of its run: the eye looks down onto its whole top
 *  - B: = R; A: 0
 */
import { SMOKE_SEE_DEPTH } from "../sim/los";
import { MAX_LIGHTS } from "./frame-uniforms";

/** Angles per row. */
export const OCC_ANGLES = 512;
/** Row 0: the eye; row 1 + i: light i. */
export const OCC_ROWS = 1 + MAX_LIGHTS;
/** "Nothing in the way" for rows with no light (and the eye row while fog of war is off). */
export const OCC_FAR = 1000;
/** How far the eye sees before giving up (m): past the corners of the widest view. */
export const EYE_SIGHT_MAX = 48;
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
 * The eye's march lets solids up to this tall pass as a low run (so it knows
 * where their tops end); taller ones stop it. Just above the low height.
 */
export const LOW_TOP_PASS = 1.0;
/**
 * A smoke hole's axis shorter than this (m) is a disc (a blast's hole) —
 * float32's threshold on the GPU (glsl/smoke-carve.ts), used by the CPU
 * reference too (client/sight-carve.ts).
 */
export const CARVE_AXIS_MIN = 1e-5;
