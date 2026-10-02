/**
 * A column of light as a volume (light and shadow: sunlight called down; render/column.ts draws it, the frame's
 * `columns`): a shaft from where it lands up into the sky, and its footprint.
 *
 * It is drawn as COLUMN_SLICES horizontal sheets stacked up it, each a quad over its disc at its height, depth-tested
 * against the scene and added to what is there (light adds: never a body, the picture's coverage untouched). Seen
 * from above the sheets part with the perspective — the higher, the further out from the middle of the screen —, so
 * the shaft leans away from the eye as the walls do and is read as coming down from the sky; looked up along, at the
 * middle of the screen, they pile onto each other into one blinding disc.
 *
 *  - **The shaft**: each sheet a soft-edged disc, brightest along its axis, with a thin bright ring at its wall (the
 *    rings run into each other up the shaft, so its two edges show as lines), faint at its foot, fullest some way up
 *    and gone at its top (no end is seen); rays in it — streaks round its axis that hold their place up the shaft —
 *    and dust: fine motes that glint as they sink through it.
 *  - **The footprint** (the lowest sheet, wider): a white-hot heart, a rim that flickers and spits, ripples of light
 *    running out through it, and the pool it throws on the ground round it.
 *
 * Per column (uniforms): uColA its centre xy, its radius now (m), where it lands (m: the floor, a roof) · uColB the
 * shaft's light (HDR), how strong it is now (0..1: coming down, fading) · uColC its footprint's heart (HDR), how
 * high the shaft is drawn (m) · uColD its seed, how much dust (0..1), how much of its footprint is added (0..1: less
 * under the sun), 0.
 */
import { HEADER, NOISE } from "./common";

/** Sheets up the shaft (the lowest is the footprint), and how far past the column's radius a sheet's quad reaches. */
export const COLUMN_SLICES = 26;
export const COLUMN_REACH = 1.25;
/** The footprint's quad reaches this far (× the radius): its pool of light on the ground. */
export const COLUMN_FOOT_REACH = 3.2;
/** A sheet's share of the shaft's light (so the whole of it, looked up along, is COLUMN_SLICES × this). */
export const COLUMN_SHEET = 0.055;

const f = (v: number): string => v.toFixed(4);

export const COLUMN_VS = /* glsl */ `${HEADER}
layout(location = 0) in vec2 aCorner;
uniform vec4 uColA;
uniform vec4 uColC;
out vec2 vOff;
flat out float vH;
void main() {
  float R = max(uColA.z, 0.02);
  bool foot = gl_InstanceID == 0;
  float h = foot ? 0.0 : float(gl_InstanceID) / ${COLUMN_SLICES - 1}.0;
  vec2 off = aCorner * R * (foot ? ${f(COLUMN_FOOT_REACH)} : ${f(COLUMN_REACH)});
  vOff = off;
  vH = h;
  gl_Position = projectWorld(uColA.xy + off, uColA.w + (foot ? 0.04 : 0.12 + h * uColC.w));
}
`;

export const COLUMN_FS = /* glsl */ `${HEADER}
${NOISE}
in vec2 vOff;
flat in float vH;
uniform vec4 uColA;
uniform vec4 uColB;
uniform vec4 uColC;
uniform vec4 uColD;
out vec4 outColor;

/** Noise round the circle of directions (\`u\` 0..1 once round, \`k\` features a turn) and along \`v\`: no seam where the angle wraps. */
float turnNoise(float u, float k, float v) {
  float a = vnoise(vec2(u * k, v));
  float b = vnoise(vec2((u - 1.0) * k, v));
  return mix(a, b, smoothstep(0.7, 1.0, u));
}

void main() {
  float R = max(uColA.z, 0.02);
  float strength = uColB.w;
  float r = length(vOff) / R;
  float t = TIME;
  float seed = uColD.x;
  float turn = atan(vOff.y, vOff.x) / TAU + 0.5;
  vec3 col;
  if (vH <= 0.0) {
    // The footprint: its heart, its flickering rim, the ripples running out through it, its pool on the ground.
    float inside = 1.0 - smoothstep(0.9, 1.03, r);
    float heart = exp(-r * r * 2.6);
    float flick = 0.55 + 0.45 * turnNoise(turn, 28.0, t * 3.4 + seed * 9.0);
    float rim = exp(-pow((r - 0.97) / 0.085, 2.0)) * flick;
    float spit = exp(-pow((r - 1.08) / 0.12, 2.0)) * smoothstep(0.62, 0.9, turnNoise(turn, 44.0, t * 5.0 + seed * 3.0));
    float wave = 0.5 + 0.5 * sin(r * 15.0 - t * 8.0 + vnoise(vOff * 2.6 + vec2(t * 0.7, seed * 5.0)) * 5.0);
    float pool = exp(-max(r - 0.9, 0.0) * 1.9) * (1.0 - smoothstep(${f(COLUMN_FOOT_REACH * 0.7)}, ${f(COLUMN_FOOT_REACH)}, r));
    col = (uColC.rgb * (heart * 1.25 + rim * 0.8 + spit * 0.5) + uColB.rgb * (inside * (0.3 + 0.3 * wave) + pool * 0.16)) * uColD.z;
  } else {
    if (r >= 1.0) discard;
    // A slice of the shaft: its body, brightest along its axis; its wall — a thin bright ring, so the shaft's two
    // edges show as lines where the sheets' rings run into each other —; its rays; the dust sinking through it.
    float body = 1.0 - smoothstep(0.8, 1.0, r);
    float axis = 0.45 + 0.55 * (1.0 - r * r);
    float wall = exp(-pow((r - 0.9) / 0.075, 2.0));
    float ray = turnNoise(turn, 13.0, seed * 5.0 + vH * 0.6 + t * 0.04);
    float rays = 0.3 + 0.7 * ray * ray * 1.6;
    // Faint where it stands on its footprint (which blazes by itself), fullest some way up, gone at its top.
    float thin = 3.2 * vH * pow(1.0 - vH, 1.4) + 0.08 * (1.0 - vH);
    // (Fine: a mote is a few centimetres across — a glitter in the shaft, not a pattern on it.)
    float mote = vnoise(vOff * 18.0 + vec2(seed * 17.0 + vH * 31.0, t * 0.9 + vH * 13.0));
    float dust = smoothstep(0.8, 0.97, mote) * 2.4 * uColD.y;
    col = uColB.rgb * thin * ${f(COLUMN_SHEET)} * (body * (axis * rays + dust) + wall * 0.55);
  }
  outColor = vec4(col * strength, 0.0);
}
`;
