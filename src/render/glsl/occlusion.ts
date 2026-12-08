/**
 * The occlusion-row pass (PLAN §3 "Light", "Line of sight"): one fragment per
 * texel of an OCC_ANGLES × OCC_ROWS target (layout in occlusion-layout.ts).
 * Each texel walks the tile grid from its row's origin along its angle (a
 * DDA, one step per tile crossed) and writes how far the ray gets; a light's
 * row is cut by the frame's props too (casterCut), the eye's by the thin
 * posts among them (stemCut: palm trunks, the floodlight's pole).
 *
 * client/sight.ts is the CPU reference of exactly this walk (the fog of war
 * for client systems, and the tests); keep the two in step. Owned by the
 * world+light track. Requires HEADER and WORLD.
 *
 * Above the occlusion rows, the lights' smoke rows (smoke-lights round,
 * glsl/smoke-light.ts smokeRowTexel; client/smoke-light.ts is their CPU
 * reference): written only for the lights the CPU found touching smoke.
 */
import { HEADER, WORLD } from "./common";
import { EYE_SIGHT_MAX, OCC_ANGLES, OCC_FAR, SHARED_EYE_ROW0, SIGHT_STEPS, SMOKE_SEE_INTO } from "../occlusion-layout";
import { SMOKE_BLOCKS_SIGHT } from "../../sim/smoke";
import { SMOKE_CARVE_SIGHT } from "./smoke-carve";
import { SMOKE_LIGHT_ROWS } from "./smoke-light";
import { SMOKE_VEIL } from "./smoke-veil";
import { EYE_HEIGHT } from "../../sim/types";

export const OCCLUSION_FS = /* glsl */ `${HEADER}
${WORLD}
#define OCC_ANGLES ${OCC_ANGLES.toFixed(1)}
#define OCC_FAR ${OCC_FAR.toFixed(1)}
#define EYE_SIGHT_MAX ${EYE_SIGHT_MAX.toFixed(1)}
#define SMOKE_SEE_INTO ${SMOKE_SEE_INTO.toFixed(3)}
#define SMOKE_BLOCKS ${SMOKE_BLOCKS_SIGHT.toFixed(3)}
#define SIGHT_STEPS ${SIGHT_STEPS}
#define SHARED_EYE_ROW0 ${SHARED_EYE_ROW0}
// Thin posts for sight: casters at least as tall as a standing eye (the sim's stems), crouched or not.
#define STEM_H ${EYE_HEIGHT.toFixed(3)}
${SMOKE_CARVE_SIGHT}
${SMOKE_VEIL}
${SMOKE_LIGHT_ROWS}

out vec4 outColor;

/** How far the eye's row marches (m): EYE_SIGHT_MAX, less in mist, rain and snow (client/visibility.ts eyeSight). */
float eyeSightMax() {
  float s = uWeather2.w;
  return s > 0.0 ? min(s, EYE_SIGHT_MAX) : EYE_SIGHT_MAX;
}

/**
 * Walk from o along the unit direction d for at most maxD metres, from a
 * light (or the eye) hardH above the floor. Solids at least that tall stop
 * the ray (0: every solid), all but the origin's own tile; lower ones, the
 * origin's own tile included, are a low run it passes over, and a later
 * run that starts inside the first one's shadow on the floor (before
 * far · hardH / (hardH − height)) joins it. Returns (hard reach, start and
 * end of the low run, its tallest height). client/sight.ts marchReach().
 */
vec4 marchRow(vec2 o, vec2 d, float maxD, float hardH) {
  ivec2 t = ivec2(floor(o));
  ivec2 stp = ivec2(d.x > 0.0 ? 1 : -1, d.y > 0.0 ? 1 : -1);
  vec2 ad = abs(d);
  vec2 tDelta = vec2(ad.x > 1e-7 ? 1.0 / ad.x : 1e9, ad.y > 1e-7 ? 1.0 / ad.y : 1e9);
  vec2 tMax = vec2(
    ad.x > 1e-7 ? (d.x > 0.0 ? float(t.x) + 1.0 - o.x : o.x - float(t.x)) * tDelta.x : 1e9,
    ad.y > 1e-7 ? (d.y > 0.0 ? float(t.y) + 1.0 - o.y : o.y - float(t.y)) * tDelta.y : 1e9
  );
  float s = 0.0;
  float hard = maxD;
  float nearS = -1.0;
  float farS = -1.0;
  float height = 0.0;
  bool open = false;
  for (int i = 0; i < SIGHT_STEPS + LOOP_ZERO; i++) {
    float exitS = min(tMax.x, tMax.y);
    float h = heightAt(t);
    if (h > 0.0 && h >= hardH) {
      if (i > 0) { hard = s; break; }
    } else if (h > 0.0) {
      if (nearS < 0.0) { nearS = s; open = true; }
      else if (!open && s < farS * hardH / (hardH - height)) open = true;
      if (open) {
        farS = min(exitS, maxD);
        height = max(height, h);
      }
    } else {
      open = false;
    }
    if (exitS >= maxD) break;
    if (tMax.x < tMax.y) { s = tMax.x; tMax.x += tDelta.x; t.x += stp.x; }
    else { s = tMax.y; tMax.y += tDelta.y; t.y += stp.y; }
  }
  hard = min(hard, maxD);
  if (nearS < 0.0 || nearS >= hard) return vec4(hard, hard, hard, 0.0);
  return vec4(hard, nearS, min(farS, hard), height);
}

/**
 * Shorten the eye's reach where the ray crosses a dense smoke cloud, by the
 * sim's rule (sim/los.ts): SMOKE_SEE_INTO past where it enters the cloud,
 * unless its chord through the cloud is no longer than that. Holes carved
 * through a cloud are not dense, nor is its disc past a wall (its flood,
 * glsl/smoke-flood.ts): only the smoke between them counts (carvedReach,
 * glsl/smoke-carve.ts). \`clouds\`: the ones that count (bits of uSmoke) —
 * all of them for the eye; for a light, those that swallow light (darkness:
 * sim/areas/swallow.ts \`lightLine\`, client/sight.ts lightCut).
 */
float smokeCut(vec2 o, vec2 d, float reach, uint clouds) {
  int n = min(SMOKE_COUNT, MAX_SMOKES);
  bool carved = CARVE_COUNT > 0;
  for (int i = 0; i < n; i++) {
    vec4 c = uSmoke[i];
    if ((clouds & (1u << uint(i))) == 0u || c.w < SMOKE_BLOCKS || c.z <= 0.0) continue;
    vec2 f = o - c.xy;
    float b = dot(f, d);
    float k = dot(f, f) - c.z * c.z;
    float disc = b * b - k;
    if (disc <= 0.0) continue;
    float sq = sqrt(disc);
    float enter = max(-b - sq, 0.0);
    if (-b + sq - enter <= SMOKE_SEE_INTO) continue;
    if (carved || uSmokeFloodA[i].z > 0.5) {
      if (enter < reach) reach = min(reach, carvedReach(i, o, d, enter, min(-b + sq, reach)));
      continue;
    }
    reach = min(reach, enter + SMOKE_SEE_INTO);
  }
  return reach;
}

/**
 * Props (the frame's casters: base xy, top, radius) cut a light's row as
 * solids do: one at least as tall as the light (a palm's trunk, a pole)
 * stops it where the ray meets it; a lower one (a barrel, the well) becomes
 * the low run when it comes before the tiles' own. client/sight.ts
 * casterCut() is the CPU reference.
 */
vec4 casterCut(vec2 o, vec2 d, float hl, vec4 m) {
  int n = min(int(uWorld.x), MAX_CASTERS);
  for (int i = 0; i < n; i++) {
    vec4 c = uCasterA[i];
    vec2 f = o - c.xy;
    float k = dot(f, f) - c.w * c.w;
    float b = dot(f, d);
    if (k <= 0.0 || b >= 0.0) continue;
    float disc = b * b - k;
    if (disc <= 0.0) continue;
    float sq = sqrt(disc);
    float enter = -b - sq;
    if (enter >= m.x) continue;
    if (c.z >= hl) {
      m.x = enter;
      if (m.w <= 0.0 || m.y >= enter) m = vec4(enter, enter, enter, 0.0);
      else m.z = min(m.z, enter);
    } else if (m.w <= 0.0 || enter < m.y) {
      m = vec4(m.x, enter, min(-b + sq, m.x), c.z);
    }
  }
  return m;
}

/**
 * The eye's reach cut at the props at least as tall as it standing on the
 * open floor — a palm's trunk, the floodlight's pole: the sim's thin posts
 * (GameMap.stems), which stop its line of sight. client/sight.ts stemCut().
 */
float stemCut(vec2 o, vec2 d, float hl, float reach) {
  int n = min(int(uWorld.x), MAX_CASTERS);
  for (int i = 0; i < n; i++) {
    vec4 c = uCasterA[i];
    if (c.z < hl || heightAt(ivec2(floor(c.xy))) > 0.0) continue;
    vec2 f = o - c.xy;
    float k = dot(f, f) - c.w * c.w;
    float b = dot(f, d);
    if (k > 0.0 && b >= 0.0) continue;
    float disc = b * b - k;
    if (disc <= 0.0) continue;
    reach = min(reach, max(0.0, -b - sqrt(disc)));
  }
  return reach;
}

void main() {
  int row = int(gl_FragCoord.y);
  float a = gl_FragCoord.x / OCC_ANGLES * TAU - PI;
  vec2 d = vec2(cos(a), sin(a));
  if (row >= SHARED_EYE_ROW0) {
    int k = row - SHARED_EYE_ROW0;
    if (uEye.w <= 0.0 || k >= min(int(uFog2.w + 0.5), MAX_SHARED_EYES)) {
      outColor = vec4(OCC_FAR, OCC_FAR, OCC_FAR, 0.0);
      return;
    }
    vec4 se = uSharedEye[k];
    vec4 m = marchRow(se.xy, d, eyeSightMax(), se.z);
    float hard = smokeCut(se.xy, d, stemCut(se.xy, d, STEM_H, m.x), 0xffffffffu);
    outColor = m.w <= 0.0 || m.y >= hard ? vec4(hard, hard, hard, 0.0) : vec4(hard, m.y, min(m.z, hard), m.w);
    return;
  }
  if (row >= SL_ROW0) {
    // A light's smoke rows: only for a light whose reach touches a cloud (the CPU's cull, uLightD.y).
    int j = row - SL_ROW0;
    int i = j / SL_TEXELS;
    outColor = i < min(LIGHT_COUNT, MAX_LIGHTS) && uLightD[i].y > 0.5 ? smokeRowTexel(i, j - i * SL_TEXELS, d) : vec4(0.0);
    return;
  }
  if (row == 0) {
    if (uEye.w <= 0.0) { outColor = vec4(OCC_FAR, OCC_FAR, OCC_FAR, 0.0); return; }
    // The eye's row is a light's row from eye height (the sim's line of sight; uEye.z, lower crouched), its reach cut
    // by thin posts and dense smoke, and no farther than the weather lets anyone see (uWeather2.w: the sim's
    // rules.visibility, as the bots).
    vec4 m = marchRow(uEye.xy, d, eyeSightMax(), uEye.z);
    float hard = smokeCut(uEye.xy, d, stemCut(uEye.xy, d, STEM_H, m.x), 0xffffffffu);
    outColor = m.w <= 0.0 || m.y >= hard ? vec4(hard, hard, hard, 0.0) : vec4(hard, m.y, min(m.z, hard), m.w);
    return;
  }
  int i = row - 1;
  if (i >= min(LIGHT_COUNT, MAX_LIGHTS) || abs(uLightB[i].w - float(row)) > 0.5) {
    outColor = vec4(OCC_FAR, OCC_FAR, OCC_FAR, 0.0);
    return;
  }
  vec4 L = uLightA[i];
  vec4 m = casterCut(L.xy, d, L.z, marchRow(L.xy, d, max(L.w, 0.1), L.z));
  // A light's row ends where a darkness swallows it (uSmokeLit.y: the clouds that swallow light; the sim's
  // \`lightLine\`): the eye's own cut, over those clouds alone.
  uint dark = uint(uSmokeLit.y + 0.5);
  if (dark != 0u) {
    float hard = smokeCut(L.xy, d, m.x, dark);
    m = m.w <= 0.0 || m.y >= hard ? vec4(hard, hard, hard, 0.0) : vec4(hard, m.y, min(m.z, hard), m.w);
  }
  outColor = m;
}
`;
