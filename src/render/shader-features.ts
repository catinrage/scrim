/**
 * Shader features (load performance): the parts of a program that only some matches, maps or looks need — a kit's
 * headgear, what is worn over its torso, a wall or floor material, the ice or the water an area leaves on the
 * ground — and that need not be compiled where they cannot show. FXC (ANGLE's D3D compiler: Chrome on Windows) takes
 * nearly the square of a program's size, so a feature costs every match's load most of what it would cost alone;
 * as a feature it costs only the matches that can show it.
 *
 * - **In GLSL** a feature's code is wrapped in `#ifndef NO_<ID> … #endif` (a call site several share:
 *   `#if !defined(NO_<A>) || !defined(NO_<B>)`). A source as it is written holds every feature: whatever compiles it
 *   as it is — every backend but FXC's, the tools, the budget test — gets the whole program, and code nobody wrapped
 *   is simply always there.
 * - **A variant** of a program is its source with `NO_<ID>` defined for each feature that decides something in it
 *   (`featuresRead`: a switch another condition has already compiled out of it — another scene part's material,
 *   another pass's function — is none of its own) and that the match in play cannot show (`variantOf`). The renderer
 *   builds the variants of the match's features where FXC compiles (render/renderer-programs.ts `setFeatures`),
 *   behind the loading state like every other program; elsewhere it builds each program whole, once.
 * - **What a match can show** is its content's to say (client/shader-needs.ts): the kits of its teams' looks, the
 *   materials of its map and of what its items and buildings can raise, what its areas leave on the ground — from
 *   what the match *can* produce, not from what is on screen, so a variant is built before it is first drawn.
 *
 * The ids: `HEAD_<NAME>`, `TORSO_<NAME>`, `PACK_<NAME>` (client/rig/skins.ts), `FLOOR_<NAME>`, `WALL_<NAME>`
 * (sim/map-types.ts), and the ones named in OTHER_FEATURES. Adding one: docs/ARCHITECTURE.md, "Shader features and
 * the FXC budget".
 */
import { HEAD, PACK, TORSO } from "../client/rig/skins";
import { FLOOR, WALL } from "../sim/map-types";
import { liveSwitches } from "./glsl-preprocess";

/** The features that are not a row of a table: what they are, for whoever reads a variant's label. */
export const OTHER_FEATURES = {
  /** Paint on made ground: a painted tile, a bay's line (TILE_FLAG.Paint, TILE_FLAG.Bay). */
  TILE_PAINT: "paint on the ground",
  /** A low solid of no material of its own: a heap of rubble (glsl/materials.ts solidMat). */
  LOW_RUBBLE: "rubble",
  /** What an area leaves on the ground: an ice sheet, a pool of water (glsl/weather-surface.ts). */
  STAMPS: "ice and water on the ground",
} as const;

const ids = (prefix: string, table: Readonly<Record<string, number>>): string[] => Object.keys(table).map((k) => `${prefix}_${k.toUpperCase()}`);

/** Every feature id, in a fixed order. */
export const SHADER_FEATURES: readonly string[] = [...ids("HEAD", HEAD), ...ids("TORSO", TORSO), ...ids("PACK", PACK), ...ids("FLOOR", FLOOR), ...ids("WALL", WALL), ...Object.keys(OTHER_FEATURES)];

/** The id of row `name` of a table: `featureId("HEAD", "FurHood")` is `HEAD_FURHOOD`. */
export const featureId = (prefix: string, name: string): string => `${prefix}_${name.toUpperCase()}`;

/** The GLSL switch that compiles feature `id` out of a program. */
export const featureSwitch = (id: string): string => `NO_${id}`;

const SWITCHES: ReadonlySet<string> = new Set(SHADER_FEATURES.map(featureSwitch));
const read = new Map<string, readonly string[]>();

/**
 * The features that decide something in source `src` (render/glsl-preprocess.ts `liveSwitches`), in SHADER_FEATURES'
 * order: what its variants differ by.
 */
export function featuresRead(src: string): readonly string[] {
  let found = read.get(src);
  if (!found) {
    // (Most programs name no switch at all: nothing to work out.)
    const live = /\bNO_[A-Z]/.test(src) ? liveSwitches(src, SWITCHES) : new Set<string>();
    found = SHADER_FEATURES.filter((id) => live.has(featureSwitch(id)));
    read.set(src, found);
  }
  return found;
}

/** A variant of a program: its label, its sources, and the features it was built without. */
export interface Variant {
  readonly label: string;
  readonly vs: string;
  readonly fs: string;
  /** The features its sources read that `has` lacks ([]: the whole program, under its own label). */
  readonly lacks: readonly string[];
}

/** What marks a variant's label off from its program's: `scene-works!wall_hedge,wall_rock`. */
export const VARIANT_MARK = "!";

/** The program a label is a variant of (its own, for a whole program's): what its budget is named by. */
export const programOf = (label: string): string => label.split(VARIANT_MARK)[0]!;

/** Longest list of names a label spells out; a longer one is told by its count and a hash of the names. */
const TAG_CHARS = 44;

function tagOf(lacks: readonly string[]): string {
  const names = lacks.map((id) => id.toLowerCase()).join(",");
  if (names.length <= TAG_CHARS) return names;
  let h = 2166136261;
  for (let i = 0; i < names.length; i++) h = Math.imul(h ^ names.charCodeAt(i), 16777619);
  return `${lacks.length}.${(h >>> 0).toString(16).padStart(8, "0").slice(0, 6)}`;
}

/** `src` with `NO_<ID>` defined for each of `lacks` (right after its #version line). */
export function withoutFeatures(src: string, lacks: readonly string[]): string {
  if (lacks.length === 0) return src;
  const nl = src.indexOf("\n");
  if (!src.startsWith("#version") || nl < 0) throw new Error("withoutFeatures: the source must start with a #version line");
  return `${src.slice(0, nl + 1)}${lacks.map((id) => `#define ${featureSwitch(id)}\n`).join("")}${src.slice(nl + 1)}`;
}

/**
 * The variant of program `label` (sources `vs`, `fs`) for a match that can show the features `has` (null: every
 * one): the whole program when it reads none that `has` lacks, else its sources without those, under a label that
 * names them.
 */
export function variantOf(label: string, vs: string, fs: string, has: ReadonlySet<string> | null): Variant {
  if (has === null) return { label, vs, fs, lacks: [] };
  const reads = new Set([...featuresRead(vs), ...featuresRead(fs)]);
  const lacks = SHADER_FEATURES.filter((id) => reads.has(id) && !has.has(id));
  if (lacks.length === 0) return { label, vs, fs, lacks };
  return { label: `${label}${VARIANT_MARK}${tagOf(lacks)}`, vs: withoutFeatures(vs, featuresRead(vs).filter((id) => !has.has(id))), fs: withoutFeatures(fs, featuresRead(fs).filter((id) => !has.has(id))), lacks };
}
