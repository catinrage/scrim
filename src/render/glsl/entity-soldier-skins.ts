/**
 * The soldier's skins in GLSL (soldier track; the palette rows P6a's): the
 * soldier palette — one row per team look's kit, every look's kits in
 * registry order (client/looks/team-looks.ts: a team's rows are its look's
 * first row + `Soldier.skin`, so N teams are N × their kits' rows) —
 * generated from the team looks and their kits (client/rig/skins.ts, the one
 * table the settings menu shows too), then a row for each actor's own look
 * (client/looks/actor-looks.ts: a skeleton's bare bones); `palette()` that dresses a body in its
 * row (uP[0].z: the team's colour, the sleeves' shade and the kit, all read
 * from the row); and the cloth patterns (`camo`). Every body in a draw takes
 * one path through the parts (entity-soldier-parts.ts, -heads.ts), picked by
 * the style numbers set here: the branches are uniform per draw, so a skin
 * costs what its own parts cost.
 */
import { BONE_THIN, CAMO, getPaletteRows, HEAD, INFECTION, PACK, TORSO, type PaletteRow, type Rgb, type SkinLook } from "../skin-codes";

const n = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const vec3 = (c: Rgb): string => `vec3(${n(c[0])}, ${n(c[1])}, ${n(c[2])})`;
const defines = (prefix: string, ids: Readonly<Record<string, number>>): string =>
  Object.entries(ids)
    .map(([k, v]) => `#define ${prefix}_${k.toUpperCase()} ${v}`)
    .join("\n");

/** Placeholder expanded lazily by `resolveSkinPalette` at program-build time so shader import order never matters. */
export const SKIN_PALETTE_TOKEN = "__SCRIM_SKIN_PALETTE__";

/** Generate the GLSL constant arrays (`PALETTE_ROWS`, `SK_*`) for the given palette rows. */
export function skinPaletteGlsl(rows: readonly PaletteRow[] = getPaletteRows()): string {
  const N = rows.length;
  const table = (name: string, pick: (s: SkinLook) => Rgb): string => `const vec3 ${name}[${N}] = vec3[${N}](${rows.map((r) => vec3(pick(r.skin))).join(", ")});`;
  const ints = (name: string, pick: (s: SkinLook) => readonly number[]): string => `const ivec4 ${name}[${N}] = ivec4[${N}](${rows.map((r) => `ivec4(${pick(r.skin).join(", ")})`).join(", ")});`;
  return [
    `#define PALETTE_ROWS ${N}`,
    `const vec3 SK_TEAM[${N}] = vec3[${N}](${rows.map((r) => vec3(r.look.color)).join(", ")});`,
    `const float SK_SLEEVE[${N}] = float[${N}](${rows.map((r) => n(r.look.sleeve)).join(", ")});`,
    `const float SK_PATCH[${N}] = float[${N}](${rows.map((r) => n(r.skin.patch ?? 1)).join(", ")});`,
    `const float SK_THIN[${N}] = float[${N}](${rows.map((r) => n(r.skin.bones ? BONE_THIN : (r.skin.bulk ?? 1))).join(", ")});`,
    `const bool SK_FIELD[${N}] = bool[${N}](${rows.map((r) => !!r.skin.fieldKit).join(", ")});`,
    `const int SK_ROT[${N}] = int[${N}](${rows.map((r) => r.skin.infection ?? 0).join(", ")});`,
    table("SK_CLOTH", (s) => s.cloth),
    table("SK_PANTS", (s) => s.pants),
    table("SK_VEST", (s) => s.vest),
    table("SK_STRAP", (s) => s.strap),
    table("SK_BOOT", (s) => s.boot),
    table("SK_GLOVE", (s) => s.glove),
    table("SK_PACK", (s) => s.packColor),
    table("SK_FACE", (s) => s.face),
    table("SK_CAMO_A", (s) => s.camoA),
    table("SK_CAMO_B", (s) => s.camoB),
    table("SK_GEAR", (s) => s.gear),
    table("SK_NECK", (s) => s.neck),
    table("SK_TORSO", (s) => s.torsoSize),
    ints("SK_STYLE", (s) => [s.head, s.torso, s.pack, s.camo]),
    ints("SK_STYLE2", (s) => [s.legCamo, s.rolled ? 1 : 0, s.knees ? 1 : 0, s.soft ? 1 : 0]),
  ].join("\n");
}

/** Expand `SKIN_PALETTE_TOKEN` inside any fragment shader source using the currently registered palette rows. */
export function resolveSkinPalette(src: string, rows?: readonly PaletteRow[]): string {
  return src.includes(SKIN_PALETTE_TOKEN) ? src.replaceAll(SKIN_PALETTE_TOKEN, skinPaletteGlsl(rows)) : src;
}

/** Return the fully expanded character-skin GLSL block for `rows` (defaults to the registered palette). */
export const skinGlsl = (rows?: readonly PaletteRow[]): string => resolveSkinPalette(SKIN_GLSL, rows);

export const SKIN_GLSL = /* glsl */ `
${defines("HEAD", HEAD)}
${defines("ROT", INFECTION)}
${defines("TORSO", TORSO)}
${defines("PACK", PACK)}
${defines("CAMO", CAMO)}
${SKIN_PALETTE_TOKEN}

vec3 TEAM;
/**
 * What the team colour gives off by itself (reflective ID cloth): a trace by day, more in the shade of a roof. The
 * night does not raise it: at night a marked body (the local player's, a friend's) keeps the day's trace, and anyone
 * else's gives off nothing — it is lit by the world alone (entity-soldier-light.ts soldierDress).
 */
vec3 TEAM_EMI;
/**
 * The palette row (its team look's first row + its skin). Its colours and
 * styles are read from the tables where they are used, not copied into
 * globals: kept live in registers through the whole shader, they cost every
 * pixel.
 */
int SKIN_K;
#define SKIN vec3(0.36, 0.21, 0.14)
#define CLOTH SK_CLOTH[SKIN_K]
#define PANTS SK_PANTS[SKIN_K]
#define VEST SK_VEST[SKIN_K]
#define STRAP SK_STRAP[SKIN_K]
#define BOOT SK_BOOT[SKIN_K]
#define GLOVE SK_GLOVE[SKIN_K]
#define PACK SK_PACK[SKIN_K]
/** The face as seen (skin, a balaclava, camo paint), the camo's overlay colours, the headgear's other colour, the neck. */
#define FACE SK_FACE[SKIN_K]
#define CAMO_A SK_CAMO_A[SKIN_K]
#define CAMO_B SK_CAMO_B[SKIN_K]
#define GEAR SK_GEAR[SKIN_K]
#define NECK SK_NECK[SKIN_K]
/** The torso's half extents (chest out, across, up the spine). */
#define TORSO_R SK_TORSO[SKIN_K]
#define HEADGEAR SK_STYLE[SKIN_K].x
#define TORSO_STYLE SK_STYLE[SKIN_K].y
#define PACK_STYLE SK_STYLE[SKIN_K].z
#define CAMO_TOP SK_STYLE[SKIN_K].w
#define CAMO_LEGS SK_STYLE2[SKIN_K].x
#define ROLLED (SK_STYLE2[SKIN_K].y != 0)
#define KNEES (SK_STYLE2[SKIN_K].z != 0)
/** Soft shoes (slim, laceless), and how much of the team's colour the shoulders wear. */
#define SOFT_SHOES (SK_STYLE2[SKIN_K].w != 0)
#define ROT_STYLE SK_ROT[SKIN_K]
#define INFECTED (ROT_STYLE != 0)
#define FIELD_KIT SK_FIELD[SKIN_K]
#define PATCH SK_PATCH[SKIN_K]
/** Bare bones (an actor's look: a skeleton): how thin its limbs, shoulders and hands are drawn (1: a body in its clothes). */
#define THIN SK_THIN[SKIN_K]
/** The sleeves' shade against the cloth (the raiders' a shade darker, the task force's lighter). */
#define SLEEVE SK_SLEEVE[SKIN_K]

/**
 * Dress the body in a palette row (its team look's first row + its skin: client/looks/team-looks.ts paletteRow), for
 * the shade of a roof it stands in by day (\`shade\`) and the share of its team colour's own trace it keeps (\`keep\`:
 * all of it by day).
 */
void palette(float row, float shade, float keep) {
  int team = clamp(int(row + 0.5), 0, PALETTE_ROWS - 1);
  // A suit worn over the kit (an armour's: client/looks/armour/suits.ts; uExtra[6].w, its row — 0: none) dresses the
  // body in its own row; the team's colour stays its side's.
  int suit = int(uExtra[6].w + 0.5);
  SKIN_K = suit > 0 ? min(suit, PALETTE_ROWS - 1) : team;
  TEAM = SK_TEAM[team];
  TEAM_EMI = TEAM * mix(0.025, 0.15, shade) * keep;
}

/** Each pattern's scale (round, along the cloth) and where its two layers start (A, B): tiger, woodland, snow, denim. */
const vec4 CAMO_SHAPE[5] = vec4[5](vec4(1.0), vec4(3.0, 11.0, 0.6, 0.64), vec4(7.0, 7.0, 0.56, 0.6), vec4(6.0, 6.0, 0.66, 0.5), vec4(3.0, 55.0, 0.64, 0.66));

/**
 * The suits' weaves (the armours'): \`CAMO_QUILT\`, padded channels round the cloth every 9 cm, each seam sunk and
 * stitched (a bomb suit); \`CAMO_HEX\`, a fine hexagonal weave (a stealth suit) — 1.9 cm cells, their ridges a shade
 * darker, a band of sheen running over them (lit by the world: it shows the suit is on, it gives off nothing). Fine
 * work fades out where it would be under a few pixels.
 */
vec3 weave(vec3 base, int kind, vec2 p) {
  if (kind == CAMO_QUILT) {
    float v = abs(fract(p.y * 11.0) - 0.5) * 2.0;
    float seam = 1.0 - smoothstep(0.0, 0.28, v);
    float stitch = seam * step(0.5, fract(p.x * 60.0)) * smoothstep(gEdgePx * 2.0, gEdgePx * 5.0, 0.017);
    return base * (1.0 - 0.38 * seam + 0.1 * smoothstep(0.4, 1.0, v)) * (1.0 + 0.5 * stitch);
  }
  vec2 q = p * 52.0;
  vec2 a = mod(q, vec2(1.0, 1.732)) - vec2(0.5, 0.866);
  vec2 b = mod(q - vec2(0.5, 0.866), vec2(1.0, 1.732)) - vec2(0.5, 0.866);
  vec2 c = abs(dot(a, a) < dot(b, b) ? a : b);
  float ridge = 1.0 - smoothstep(0.03, 0.09, 0.5 - max(dot(c, vec2(0.5, 0.866)), c.x));
  float fine = smoothstep(gEdgePx * 1.5, gEdgePx * 4.0, 0.019);
  float sheen = smoothstep(0.82, 1.0, sin(p.y * 7.0 + p.x * 3.0 - TIME * 1.7));
  return base * (1.0 - 0.32 * ridge * fine) * (1.0 + (0.35 + 1.6 * ridge * fine) * sheen);
}

/**
 * The cloth's pattern at p (a point on the cloth: round it, along it, roughly
 * metres): two layers of noise over the base colour, CAMO_A in blotches and
 * CAMO_B under them, shaped per kind — tiger stripe (long strokes round the
 * body, flecks), woodland, snow, denim (fine streaks down the leg); a suit's
 * weave (weave()).
 */
vec3 camo(vec3 base, int kind, vec2 p) {
  if (kind >= CAMO_HEX) return weave(base, kind, p);
  vec4 k = CAMO_SHAPE[kind];
  vec2 q = p * k.xy;
  vec3 c = mix(base, CAMO_B, smoothstep(k.w, k.w + 0.05, vnoise(q * 1.7 + 13.1)));
  return mix(c, CAMO_A, smoothstep(k.z, k.z + 0.05, vnoise(q)));
}

/** A point on the torso (its unit-sphere hit) as cloth coordinates for camo(). */
vec2 torsoCloth(vec3 q) { return vec2(atan(q.y, q.x) * 0.42, q.z * 0.36); }
`;
