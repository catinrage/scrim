/**
 * The soldier's skins in GLSL (soldier track): the tables of every look,
 * generated from client/rig/skins.ts (the one table the settings menu shows
 * too), `palette()` that dresses a body in its team's skin (uP[0].z team,
 * uP[2].z skin), and the cloth patterns (`camo`). Every body in a draw takes
 * one path through the parts (entity-soldier-parts.ts, -heads.ts), picked by
 * the style numbers set here: the branches are uniform per draw, so a skin
 * costs what its own parts cost.
 */
import { paletteRows, TEAM_LOOKS } from "../../client/looks/team-looks";
import { CAMO, HEAD, PACK, TORSO, type Rgb, type SkinLook } from "../../client/rig/skins";

/** Every palette row: each team look's kits, looks in registry order (client/looks/team-looks.ts). */
const ALL_SKINS: readonly SkinLook[] = paletteRows().map((r) => r.skin);
/** The raiders' and the task force's looks, the first two: the shader still picks between them by team (for now). */
const [RAIDERS_LOOK, FORCE_LOOK] = TEAM_LOOKS.all;
const SKINS_PER_TEAM = RAIDERS_LOOK!.skins.length;
const TEAM_COLOR: readonly Rgb[] = [RAIDERS_LOOK!.color, FORCE_LOOK!.color];

const n = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const vec3 = (c: Rgb): string => `vec3(${n(c[0])}, ${n(c[1])}, ${n(c[2])})`;
const table = (name: string, pick: (s: SkinLook) => Rgb): string => `const vec3 ${name}[${ALL_SKINS.length}] = vec3[${ALL_SKINS.length}](${ALL_SKINS.map((s) => vec3(pick(s))).join(", ")});`;
const ints = (name: string, pick: (s: SkinLook) => readonly number[]): string =>
  `const ivec4 ${name}[${ALL_SKINS.length}] = ivec4[${ALL_SKINS.length}](${ALL_SKINS.map((s) => `ivec4(${pick(s).join(", ")})`).join(", ")});`;
const defines = (prefix: string, ids: Readonly<Record<string, number>>): string =>
  Object.entries(ids)
    .map(([k, v]) => `#define ${prefix}_${k.toUpperCase()} ${v}`)
    .join("\n");

export const SKIN_GLSL = /* glsl */ `
${defines("HEAD", HEAD)}
${defines("TORSO", TORSO)}
${defines("PACK", PACK)}
${defines("CAMO", CAMO)}
#define SKINS_PER_TEAM ${SKINS_PER_TEAM}
${table("SK_CLOTH", (s) => s.cloth)}
${table("SK_PANTS", (s) => s.pants)}
${table("SK_VEST", (s) => s.vest)}
${table("SK_STRAP", (s) => s.strap)}
${table("SK_BOOT", (s) => s.boot)}
${table("SK_GLOVE", (s) => s.glove)}
${table("SK_PACK", (s) => s.packColor)}
${table("SK_FACE", (s) => s.face)}
${table("SK_CAMO_A", (s) => s.camoA)}
${table("SK_CAMO_B", (s) => s.camoB)}
${table("SK_GEAR", (s) => s.gear)}
${table("SK_NECK", (s) => s.neck)}
${table("SK_TORSO", (s) => s.torsoSize)}
${ints("SK_STYLE", (s) => [s.head, s.torso, s.pack, s.camo])}
${ints("SK_STYLE2", (s) => [s.legCamo, s.rolled ? 1 : 0, s.knees ? 1 : 0, 0])}

vec3 TEAM;
/** What the team colour gives off by itself (reflective ID cloth): a trace by day, more at night. */
vec3 TEAM_EMI;
/** Team 0 (the raiders; their sleeves a shade darker than the cloth, the task force's a shade lighter). */
bool RAIDER;
/**
 * The look (team × SKINS_PER_TEAM + skin). Its colours and styles are read
 * from the tables where they are used, not copied into globals: kept live in
 * registers through the whole shader, they cost every pixel.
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

/** Dress the body: its team (0 raiders, 1 task force) and which of the team's skins it wears. */
void palette(float team, float skin, float night) {
  RAIDER = team < 0.5;
  SKIN_K = (RAIDER ? 0 : SKINS_PER_TEAM) + clamp(int(skin + 0.5), 0, SKINS_PER_TEAM - 1);
  TEAM = RAIDER ? ${vec3(TEAM_COLOR[0]!)} : ${vec3(TEAM_COLOR[1]!)};
  TEAM_EMI = TEAM * mix(0.025, 0.15, night);
}

/** Each pattern's scale (round, along the cloth) and where its two layers start (A, B): tiger, woodland, snow, denim. */
const vec4 CAMO_SHAPE[5] = vec4[5](vec4(1.0), vec4(3.0, 11.0, 0.6, 0.64), vec4(7.0, 7.0, 0.56, 0.6), vec4(6.0, 6.0, 0.66, 0.5), vec4(3.0, 55.0, 0.64, 0.66));

/**
 * The cloth's pattern at p (a point on the cloth: round it, along it, roughly
 * metres): two layers of noise over the base colour, CAMO_A in blotches and
 * CAMO_B under them, shaped per kind — tiger stripe (long strokes round the
 * body, flecks), woodland, snow, denim (fine streaks down the leg).
 */
vec3 camo(vec3 base, int kind, vec2 p) {
  vec4 k = CAMO_SHAPE[kind];
  vec2 q = p * k.xy;
  vec3 c = mix(base, CAMO_B, smoothstep(k.w, k.w + 0.05, vnoise(q * 1.7 + 13.1)));
  return mix(c, CAMO_A, smoothstep(k.z, k.z + 0.05, vnoise(q)));
}

/** A point on the torso (its unit-sphere hit) as cloth coordinates for camo(). */
vec2 torsoCloth(vec3 q) { return vec2(atan(q.y, q.x) * 0.42, q.z * 0.36); }
`;
