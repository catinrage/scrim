/**
 * A flag's cloth (Capture the Flag: client/ctf/flag-cloth.ts places it, client/looks/ctf/looks.ts says how it looks):
 * a sheet hung by its top corner at the pole, flying along its heading and leaning from hanging toward flat on the air
 * (seen from overhead, a cloth that hangs is a line), with waves running down the fly as it billows — small at the
 * pole, where it is tied, larger toward the free end, crossing it a little aslant as a real cloth's folds do —, the
 * light and shadow moving over the folds with them (the normal carries their slope; a trough is a little darker). It
 * is dyed its team's colour, a stripe of bone down the middle of the fly, the fly cut in a swallowtail (the HUD's
 * flag: client/looks/ctf/looks.ts FLAG_ICON), a canvas sleeve along the pole; the weave and the sun's fading toward
 * the free end. The camera's ray is met with the cloth's plane, then twice more with its waves.
 *
 * uP[0]: the hoist's top corner x, y, z (m, world); the fly's heading (rad)
 * uP[1]: its length along the fly, its height (m); its lean (rad: 0 hangs, π/2 lies flat — on the air, or on the
 *        floor; negative leans it the other way); the waves' phase (rad)
 * uP[2]: the waves' height at the free end (m); how many waves the fly holds; where the fog of war judges it (x, y:
 *        its stand, its carrier, where it lies)
 * uP[3]: the field's colour (linear rgb); the swallowtail's notch (share of the length)
 * uExtra[0]: the stripe's colour (linear rgb), its width (share of the height)
 * The quad lies on the floor (z 0), covering the cloth as the camera sees it; it writes its depth.
 */
import { PROP_PRELUDE } from "./entity-props";

export const FLAG_CLOTH_FS = /* glsl */ `${PROP_PRELUDE}
vec3 gF;
vec3 gD;
vec3 gN;
vec3 gTop;
float gLen;
float gHigh;
float gAmp;
float gK;
float gPhase;

/** The waves' offset off the cloth's plane at (u along the fly, v down from its top edge), and its slope along each. */
float clothWave(float u, float v, out vec2 slope) {
  float r = clamp(u / gLen, 0.0, 1.0);
  // Tied at the pole: nothing there; the free end moves most.
  float env = gAmp * min(1.0, r * 2.6) * (0.55 + 0.45 * r);
  float s1 = gK * u - gPhase + 0.9 * v / gHigh;
  float s2 = 1.9 * gK * u - 1.37 * gPhase - 1.3 * v / gHigh + 1.7;
  float c1 = cos(s1);
  float c2 = cos(s2);
  slope = env * vec2(0.78 * gK * c1 + 0.418 * gK * c2, (0.702 * c1 - 0.286 * c2) / gHigh);
  return env * (0.78 * sin(s1) + 0.22 * sin(s2));
}

/** Where the ray meets the cloth lifted \`w\` off its plane: the height, or -1 (the ray along the plane). */
float clothHit(float w) {
  float a = dot(vec3(rayD, 1.0), gN);
  if (abs(a) < 1e-4) return -1.0;
  return (w - dot(vec3(rayO - gTop.xy, -gTop.z), gN)) / a;
}

void main() {
  setupRay();
  gTop = uP[0].xyz;
  float heading = uP[0].w;
  gLen = uP[1].x;
  gHigh = uP[1].y;
  float lean = uP[1].z;
  gPhase = uP[1].w;
  gAmp = uP[2].x;
  gK = TAU * uP[2].y / gLen;
  vec2 base = uP[2].zw;
  vec3 field = uP[3].rgb;
  float notch = uP[3].w;
  vec3 stripeCol = uExtra[0].rgb;
  float stripeW = uExtra[0].w;
  // The cloth's frame: along the fly, down its height (leaning sideways), and off its face.
  gF = vec3(cos(heading), sin(heading), 0.0);
  vec2 side = vec2(-gF.y, gF.x);
  gD = vec3(side * sin(lean), -cos(lean));
  gN = normalize(cross(gF, gD));
  // The plane, then twice with the waves where the ray met it last.
  vec2 slope;
  float z = clothHit(0.0);
  if (z < -0.5) discard;
  vec3 q = rayPoint(z) - gTop;
  float w = clothWave(dot(q, gF), dot(q, gD), slope);
  z = clothHit(w);
  q = rayPoint(z) - gTop;
  w = clothWave(dot(q, gF), dot(q, gD), slope);
  z = clothHit(w);
  q = rayPoint(z) - gTop;
  float u = dot(q, gF);
  float v = dot(q, gD);
  w = clothWave(u, v, slope);
  // Its edges: the pole's side, the top and bottom hems, the fly cut in a swallowtail, fraying a little as it moves.
  float au = clamp(fwidth(u), 1e-4, 0.05);
  float av = clamp(fwidth(v), 1e-4, 0.05);
  float h = clamp(v / gHigh, 0.0, 1.0);
  float fly = gLen * (1.0 - notch * (1.0 - abs(2.0 * h - 1.0))) + 0.008 * sin(v * 47.0 + gPhase * 1.3);
  float a = clamp(u / au + 0.5, 0.0, 1.0) * clamp((fly - u) / au + 0.5, 0.0, 1.0) * clamp(v / av + 0.5, 0.0, 1.0) * clamp((gHigh - v) / av + 0.5, 0.0, 1.0);
  if (a < 0.002) discard;
  // The dye: the field, the stripe, the sleeve the pole runs through; the weave; faded toward the free end.
  float r = clamp(u / gLen, 0.0, 1.0);
  float stripe = clamp((stripeW * 0.5 * gHigh - abs(v - 0.5 * gHigh)) / av + 0.5, 0.0, 1.0);
  vec3 alb = mix(field, stripeCol, stripe);
  float sleeve = clamp((0.045 - u) / au + 0.5, 0.0, 1.0);
  alb = mix(alb, stripeCol * 0.82, sleeve);
  alb *= 0.93 + 0.07 * vnoise(vec2(u, v) * 70.0);
  alb = mix(alb, alb * 1.18 + 0.02, 0.35 * r * r);
  // Lit on the face the camera sees: the folds' slope tilts it, a trough's hollow is a little darker.
  vec3 toEye = normalize(vec3(rayD, 1.0));
  vec3 n = normalize(gN - gF * slope.x - gD * slope.y);
  float facing = dot(gN, toEye) < 0.0 ? -1.0 : 1.0;
  n *= dot(n, toEye) < 0.0 ? -1.0 : 1.0;
  alb *= 0.8 + 0.2 * clamp(0.5 + 0.5 * facing * w / max(gAmp, 1e-3), 0.0, 1.0);
  // The hems: a stitched edge a shade darker.
  float hem = max(1.0 - clamp(v / 0.018, 0.0, 1.0), 1.0 - clamp((gHigh - v) / 0.018, 0.0, 1.0));
  alb *= 1.0 - 0.18 * hem;
  vec3 p = rayPoint(z);
  vec4 col = litLayer(alb, n, vec3(0.0), 0.05, 6.0, a, p);
  propOut(col, base, z);
}
`;
