/**
 * Light through smoke (smoke-lights round, docs/tracks/smoke-lights.md): the
 * GLSL twin of client/smoke-light.ts (the CPU reference and the tests).
 *
 *  - SMOKE_LIGHT_ROWS (the occlusion pass, glsl/occlusion.ts): one texel of a
 *    light's smoke rows per fragment (`smokeRowTexel`): along its angle from
 *    the light, where the ray first enters and last leaves the clouds its
 *    reach touches (the CPU's mask, uLightD.w), and the smoke crossed at ten
 *    steps between them — the veil's volume: the cloud's density with its
 *    soft rim, less the holes carved through it (a tunnel dug from inside
 *    shut at its root). Requires HEADER, WORLD, SMOKE_VEIL, SMOKE_CARVE_SIGHT.
 *  - SMOKE_LIGHT_READ (inside LIGHTING, before pointLights): `lightSmoke(i, p)`,
 *    how much of light i's light reaches p through the smoke: the rows read at
 *    p's angle (the sampler blends the two nearest angles), the path's full
 *    layer counted whole, the fading band above it in part, nothing above;
 *    1 for a light that touches no smoke (one uniform test). `gLightVeil`:
 *    the scene sets it to the smoke veil over the point it shades, so a
 *    light's pool under a cloud is hidden from the camera as a body is.
 *  - SMOKE_LIGHT_GLOW (inside LIGHTING, after pointLights): `smokeGlow(p)`,
 *    the light the smoke over p scatters toward the camera — the beam lighting
 *    the cloud, strongest where it enters it; the scene adds it × (1 − veil).
 *
 * Free without smoke: SMOKE_LIT (uSmokeLit.x, lights with smoke rows) is 0.
 */
import { rowStep, SMOKE_LIGHT } from "../../client/smoke-light";
import { VEIL } from "../../client/smoke-veil";
import { OCC_ANGLES, OCC_TEX_ROWS, SMOKE_ROW0, SMOKE_ROW_TEXELS } from "../occlusion-layout";

const f = (v: number): string => v.toFixed(4);

const DEFINES = /* glsl */ `
#define SMOKE_LIT int(uSmokeLit.x)
#define SL_SAMPLES ${SMOKE_LIGHT.samples}
#define SL_SPREAD ${f(SMOKE_LIGHT.spread)}
#define SL_ROW0 ${SMOKE_ROW0}
#define SL_TEXELS ${SMOKE_ROW_TEXELS}
`;

export const SMOKE_LIGHT_ROWS = /* glsl */ `${DEFINES}
#define SL_SUBSTEPS ${SMOKE_LIGHT.substeps}

/** Where step k (0..SL_SAMPLES) of a smoke row lies, as a share of s0..s1 (client/smoke-light.ts rowStep). */
float slStep(int k) { return pow(float(k) / float(SL_SAMPLES), SL_SPREAD); }

/** How open cloud \`cloud\`'s holes among \`holes\` (bits of uCarve) leave it at q: the veil's veilHoles. */
float slHoles(int cloud, vec2 q, uint holes) {
  float open = 0.0;
  for (int k = 0; k < CARVE_COUNT; k++) {
    if ((holes & (1u << uint(k))) == 0u) continue;
    vec4 B = uCarveB[k];
    if (int(B.y + 0.5) != cloud) continue;
    vec4 A = uCarveA[k];
    vec2 w = A.zw - A.xy;
    float t = clamp(dot(q - A.xy, w) / max(dot(w, w), 1e-10), 0.0, 1.0);
    open = max(open, clamp((B.x - length(q - A.xy - w * t)) / VEIL_EDGE + 0.5, 0.0, 1.0) * carveRoot(k, q));
  }
  return open;
}

/** The smoke's density at p over the clouds in \`mask\` (bits of uSmoke): each its profile × density where it floods, less its holes. */
float slDensity(vec2 p, uint mask, uint holes) {
  float d = 0.0;
  for (int c = 0; c < SMOKE_COUNT; c++) {
    if ((mask & (1u << uint(c))) == 0u) continue;
    vec4 S = uSmoke[c];
    float r = length(p - S.xy) / S.z;
    if (r >= VEIL_OUTER) continue;
    float rho = S.w * (1.0 - smoothstep(VEIL_INNER, VEIL_OUTER, r)) * floodAt(c, p);
    if (holes != 0u && rho > 0.0) rho *= 1.0 - slHoles(c, p, holes);
    d += rho;
  }
  return d;
}

/**
 * Texel \`texel\` (0: s0, s1, τ1, τ2; 1: τ3..τ6; 2: τ7..τ10) of light i's smoke row toward the unit
 * direction dir (client/smoke-light.ts smokeRow): zero when the ray meets none of its clouds.
 */
vec4 smokeRowTexel(int i, int texel, vec2 dir) {
  vec4 L = uLightA[i];
  uint mask = uint(uLightD[i].w + 0.5);
  float s0 = 1e9;
  float s1 = -1e9;
  for (int c = 0; c < SMOKE_COUNT; c++) {
    if ((mask & (1u << uint(c))) == 0u) continue;
    vec4 S = uSmoke[c];
    float R = S.z * VEIL_OUTER;
    vec2 fo = L.xy - S.xy;
    float b = dot(fo, dir);
    float disc = b * b - (dot(fo, fo) - R * R);
    if (disc <= 0.0) continue;
    float sq = sqrt(disc);
    float a = max(-b - sq, 0.0);
    float e = min(-b + sq, L.w);
    if (e <= a) continue;
    s0 = min(s0, a);
    s1 = max(s1, e);
  }
  if (s1 <= s0) return vec4(0.0);
  // The holes this ray can pass through (their soft rim within reach of its line): the rest are 0 on it.
  uint holes = 0u;
  for (int k = 0; k < CARVE_COUNT; k++) {
    vec4 B = uCarveB[k];
    if (B.x <= 0.0 || (mask & (1u << uint(int(B.y + 0.5)))) == 0u) continue;
    vec4 A = uCarveA[k];
    float da = (A.x - L.x) * dir.y - (A.y - L.y) * dir.x;
    float db = (A.z - L.x) * dir.y - (A.w - L.y) * dir.x;
    float gap = da * db <= 0.0 ? 0.0 : min(abs(da), abs(db));
    if (gap < B.x + VEIL_EDGE * 0.5) holes |= 1u << uint(k);
  }
  float len = s1 - s0;
  int last = texel == 0 ? 2 : texel == 1 ? 6 : 10;
  float acc = 0.0;
  vec4 outT = vec4(0.0);
  for (int k = 0; k < last; k++) {
    float from = s0 + len * slStep(k);
    float h = len * (slStep(k + 1) - slStep(k)) / float(SL_SUBSTEPS);
    for (int j = 0; j < SL_SUBSTEPS; j++) acc += slDensity(L.xy + dir * (from + (float(j) + 0.5) * h), mask, holes) * h;
    // Step k's total goes to its slot: texel 0 holds steps 1–2 in z, w; texel 1 steps 3–6; texel 2 steps 7–10. A lane
    // select, never outT[slot]: with the flood's uSmokeFloodB[…][l.y & 3] in the same shader, ANGLE's D3D11 output
    // defines its vec4 index helper twice, FXC rejects the pixel shader and the occlusion pass never draws on Windows
    // (no light's wall shadow, no fog of war). tests/shader-dynamic-index.test.ts.
    outT = mix(outT, vec4(acc), equal(ivec4(k + 2 - texel * 4), ivec4(0, 1, 2, 3)));
  }
  return texel == 0 ? vec4(s0, s1, outT.z, outT.w) : outT;
}
`;

export const SMOKE_LIGHT_READ = /* glsl */ `${DEFINES}
#define SL_K ${f(SMOKE_LIGHT.extinction)}
#define SL_DIFFUSE ${f(SMOKE_LIGHT.diffuse)}
#define SL_DIFFUSE_K ${f(SMOKE_LIGHT.extinction / SMOKE_LIGHT.diffuseReach)}
#define SL_FULL ${f(VEIL.full)}
#define SL_TOP ${f(VEIL.top)}
#define SL_FADE ${f(SMOKE_LIGHT.fade)}
#define SL_TEX_ROWS ${OCC_TEX_ROWS.toFixed(1)}
#define SL_ANGLES ${OCC_ANGLES.toFixed(1)}
/** Where steps 2 and 6 lie (shares of s0..s1): a point short of them needs only the row's first texel, or its first two. */
#define SL_STEP2 ${rowStep(2).toFixed(7)}
#define SL_STEP6 ${rowStep(6).toFixed(7)}

/**
 * The veil over the point being lit, for the point lights (1: none). The scene sets it to the smoke
 * veil over what it shades, so the light a lamp throws under a cloud is hidden as the body there is.
 */
float gLightVeil = 1.0;

/** Where step k of a row lies, as a share of s0..s1: (k / SL_SAMPLES)^1.5 (client/smoke-light.ts rowStep; the spread is 1.5). */
float slStepAt(float k) { float x = k / float(SL_SAMPLES); return x * sqrt(x); }

/** The smoke the row \`t\` (τ at its steps, t[0] = 0) over the span (s0, s1) says the level ray crossed by s (client/smoke-light.ts rowTau). */
float slTau(vec2 span, float t[SL_SAMPLES + 1], float s) {
  if (s <= span.x) return 0.0;
  if (s >= span.y) return t[SL_SAMPLES];
  float f = (s - span.x) / (span.y - span.x);
  int k = min(SL_SAMPLES - 1, int(pow(f, 0.6666667) * float(SL_SAMPLES)));
  float p0 = slStepAt(float(k));
  return mix(t[k], t[k + 1], (f - p0) / (slStepAt(float(k + 1)) - p0));
}

/** Where along the path from height h0 rising dz (0..1) it runs between heights lo and hi. */
vec2 slBand(float h0, float dz, float lo, float hi) {
  if (abs(dz) < 1e-4) return vec2(0.0, h0 >= lo && h0 < hi ? 1.0 : 0.0);
  float a = clamp((lo - h0) / dz, 0.0, 1.0);
  float b = clamp((hi - h0) / dz, 0.0, 1.0);
  return vec2(min(a, b), max(a, b));
}

/**
 * Metres of full-density smoke on the path from light i to p (client/smoke-light.ts rowDepth): its
 * smoke rows at p's angle; the stretch in the full layer whole, the fading band above it SL_FADE of it.
 */
float smokeDepth(int i, vec3 p) {
  // A line light (a beam) glows in the smoke round it: its rows are its middle's, not along it (none taken).
  if (uLightC[i].w < -3.0) return 0.0;
  vec4 A = uLightA[i];
  vec2 v = p.xy - A.xy;
  float d = length(v);
  if (d < 1e-3) return 0.0;
  float u = atan(v.y, v.x) / TAU + 0.5;
  float row = float(SL_ROW0 + SL_TEXELS * i) + 0.5;
  vec4 a = textureLod(uOcclusion, vec2(u, row / SL_TEX_ROWS), 0.0);
  if (a.y <= a.x + 1e-4 || d <= a.x) return 0.0;
  float g = uLightD[i].z;
  float dz = p.z - A.z;
  vec2 full = slBand(A.z, dz, -1e3, g + SL_FULL);
  vec2 fade = slBand(A.z, dz, g + SL_FULL, g + SL_TOP);
  // Only the texels the path reaches into: most points lit are near where the light enters the smoke.
  float reach = (max(full.y > full.x ? full.y : 0.0, fade.y > fade.x ? fade.y : 0.0) * d - a.x) / (a.y - a.x);
  vec4 b = reach > SL_STEP2 ? textureLod(uOcclusion, vec2(u, (row + 1.0) / SL_TEX_ROWS), 0.0) : vec4(0.0);
  vec4 c = reach > SL_STEP6 ? textureLod(uOcclusion, vec2(u, (row + 2.0) / SL_TEX_ROWS), 0.0) : vec4(0.0);
  float t[SL_SAMPLES + 1] = float[SL_SAMPLES + 1](0.0, a.z, a.w, b.x, b.y, b.z, b.w, c.x, c.y, c.z, c.w);
  // The row read at the bands' four ends, through one slTau (FXC inlines each call site: one copy, not four).
  vec4 ends = vec4(full.y, full.x, fade.y, fade.x) * d;
  vec4 at = vec4(0.0);
  for (int k = 0; k < 4 + LOOP_ZERO; k++) {
    float v = slTau(a.xy, t, k == 0 ? ends.x : k == 1 ? ends.y : k == 2 ? ends.z : ends.w);
    at = mix(at, vec4(v), equal(ivec4(0, 1, 2, 3), ivec4(k)));
  }
  float tau = 0.0;
  if (full.y > full.x) tau += at.x - at.y;
  if (fade.y > fade.x) tau += SL_FADE * (at.z - at.w);
  return tau * sqrt(1.0 + dz * dz / (d * d));
}

/** How much of light i's light reaches p through the smoke on its way (a surface: the floor, a wall, a body): 1 in the clear. */
float lightSmoke(int i, vec3 p) {
  if (uLightD[i].y < 0.5) return 1.0;
  return exp(-SL_K * smokeDepth(i, p));
}

/**
 * How much of light i's light lights the smoke itself at p (client/smoke-light.ts glowTransmit): the
 * unscattered beam, and the light scattered on inside the cloud, which fades slower and softly.
 */
float lightSmokeGlow(int i, vec3 p) {
  if (uLightD[i].y < 0.5) return 1.0;
  float d = smokeDepth(i, p);
  float beam = exp(-SL_K * d);
  return beam + SL_DIFFUSE * (exp(-SL_DIFFUSE_K * d) - beam);
}
`;

export const SMOKE_LIGHT_GLOW = /* glsl */ `
#define SL_GLOW vec3(${f(SMOKE_LIGHT.glow * 0.8)}, ${f(SMOKE_LIGHT.glow * 0.79)}, ${f(SMOKE_LIGHT.glow * 0.77)})
/** Where the glow over a point is taken, at most (m over the clouds' ground): the top of the full layer, as high as the cloud's puffs sit. */
#define SL_GLOW_Z ${f(VEIL.full)}
#define SL_GLOW_MAX ${f(SMOKE_LIGHT.glowMax)}

/** The smoke's light with its knee (client/smoke-light.ts glowKnee): itself when faint, never above SL_GLOW_MAX. */
vec3 glowKnee(vec3 l) { return l * inversesqrt(1.0 + l * l / (SL_GLOW_MAX * SL_GLOW_MAX)); }

/**
 * Light i's light on the smoke at q, scattered every way (HDR, no surface to face): its colour by its
 * falloff, cone, shadow row and the smoke on its way (lightSmokeGlow).
 */
vec3 slLight(int i, vec3 q) {
  vec3 toL = lightFrom(i, q) - q;
  float d = length(toL);
  float R = lightReach(i);
  if (d > R) return vec3(0.0);
  float u = d / R;
  float fall = (1.0 - u * u) * (1.0 - u * u) / (1.0 + d * d * uLightD[i].x) * coneAt(i, -toL / max(d, 1e-4));
  if (fall <= 0.0) return vec3(0.0);
  fall *= lightShadow(i, q);
  if (fall <= 0.0) return vec3(0.0);
  return uLightB[i].rgb * fall * lightSmokeGlow(i, q);
}

/** The lights on the smoke at w that cross no smoke (HDR, scattered every way): a cloud's puffs take them per corner. */
vec3 smokeLampsAt(vec3 w) {
  vec3 sum = vec3(0.0);
  int count = min(LIGHT_COUNT, MAX_LIGHTS);
  // Only the lights its cell of the view lists (common.ts lightBin): the ones whose reach may touch it.
  ivec4 bin = lightBin(w.xy);
  for (int slot = 0; slot < LIGHT_BIN_SLOTS + LOOP_ZERO; slot++) {
    int i = (bin[slot >> 2] >> (6 * (slot & 3))) & 63;
    if (i >= count) break;
    if (uLightD[i].y < 0.5) sum += slLight(i, w);
  }
  return sum;
}

/**
 * How far either side of its aim a cone light reaches across the floor plan (rad; client/smoke-light.ts coneSpan is the same): its
 * edge's half-angle a, widened by its pitch p — asin(sin a / cos p) —, or all round once its cone takes in the floor
 * straight below it (p + a past square).
 */
float coneSpan(vec4 C) {
  float lc = length(C.xy);
  float sa = sqrt(max(1.0 - C.w * C.w, 0.0));
  return C.w * lc > sqrt(max(1.0 - lc * lc, 0.0)) * sa ? asin(min(sa / max(lc, 1e-4), 1.0)) : PI;
}

/** Below this (HDR) a light's glow on a puff is not worth lighting it by per fragment. */
#define SL_CULL 0.004

/**
 * Which lights crossing smoke can light a puff at c, z up, whose quad reaches \`reach\` m round it (bit i:
 * light i): within its reach, with the quad's disc reaching into a cone's, and giving it a glow worth
 * seeing — at most what the quad's point nearest the light gets through the smoke on the way there (deep
 * in a cloud most puffs get none of a beam that entered it metres away). The fragments light the puff by
 * those only (smokeLampsIn).
 */
uint smokeLampMask(vec2 c, float z, float reach) {
  uint mask = 0u;
  int count = min(LIGHT_COUNT, MAX_LIGHTS);
  for (int i = 0; i < count; i++) {
    if (uLightD[i].y < 0.5) continue;
    vec4 A = uLightA[i];
    vec2 v = c - A.xy;
    float dist = length(v);
    if (dist > A.w + reach) continue;
    vec4 C = uLightC[i];
    if (C.w > -1.0 && dist > reach && acos(clamp(dot(v / dist, C.xy / max(length(C.xy), 1e-4)), -1.0, 1.0)) - asin(reach / dist) > coneSpan(C)) continue;
    // The quad's point nearest where the light shines on it from (a line light's nearest point).
    vec3 lp = lightFrom(i, vec3(c, z));
    vec2 w = c - lp.xy;
    float wl = length(w);
    vec3 q = vec3(lp.xy + w * (max(wl - reach, 0.0) / max(wl, 1e-4)), z);
    float d = length(lp - q);
    float u = min(d / lightReach(i), 1.0);
    float most = dot(uLightB[i].rgb, vec3(0.3, 0.5, 0.2)) * (1.0 - u * u) * (1.0 - u * u) / (1.0 + d * d * uLightD[i].x);
    if (most * lightSmokeGlow(i, q) < SL_CULL) continue;
    mask |= 1u << uint(i);
  }
  return mask;
}

/** The lights in \`mask\` (smokeLampMask) on the smoke at w, each dimmed by the smoke on its way (HDR, per fragment). */
vec3 smokeLampsIn(vec3 w, uint mask) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < MAX_LIGHTS && mask != 0u; i++) {
    uint bit = 1u << uint(i);
    if ((mask & bit) == 0u) continue;
    mask &= ~bit;
    sum += slLight(i, w);
  }
  return sum;
}

/**
 * The smoke's lumps over p (about 1): the cloud's glow between its puffs is as uneven as the puffs
 * themselves (smoke-look.ts: the same fine lumps drifting on the wind), not a smooth sheet with the
 * clean edges of the volume the light is computed through.
 */
float smokeLumps(vec2 p) {
  vec2 q = p * 0.95 - uEnv.xy * TIME * 0.25 + vec2(TIME * 0.05, 0.0);
  return 0.55 + 0.9 * (vnoise(q) * 0.65 + vnoise(q * 2.3 + 7.1) * 0.35);
}

/**
 * The light every lamp, flashlight and flash throws on the smoke over p, scattered toward the camera
 * (HDR; the scene adds it × (1 − the veil)): each light taken at the smoke over p at its own height, at
 * most the top of the full layer, where the cloud's puffs sit, so the glow between them matches their own
 * light — the beam lighting the cloud where it enters, a lamp inside one lighting a ball of it.
 */
vec3 smokeGlow(vec3 p) {
  vec3 sum = vec3(0.0);
  int count = min(LIGHT_COUNT, MAX_LIGHTS);
  // Only the lights its cell of the view lists (common.ts lightBin): the ones whose reach may touch it.
  ivec4 bin = lightBin(p.xy);
  for (int slot = 0; slot < LIGHT_BIN_SLOTS + LOOP_ZERO; slot++) {
    int i = (bin[slot >> 2] >> (6 * (slot & 3))) & 63;
    if (i >= count) break;
    if (uLightD[i].y < 0.5) continue;
    sum += slLight(i, vec3(p.xy, clamp(uLightA[i].z, p.z, uLightD[i].z + SL_GLOW_Z)));
  }
  return glowKnee(sum) * SL_GLOW;
}
`;
