/**
 * Lightweight Tier 1 custom post-processing colour grade & screen-effect fragment shader.
 *
 * Runs as an optional secondary pass AFTER `composite` ONLY when a custom post override, camera roll,
 * or custom atmospheric fog tint is active. Strictly straight-line (zero loops, zero helper calls) so
 * ANGLE/FXC compile cost stays tiny (~0.2 s, far below the 4.5 s shader budget).
 */
export const CUSTOM_GRADE_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uTime;
uniform vec4 uGradeA; // saturation, contrast, brightness, exposure
uniform vec4 uGradeB; // tint.rgb, tintStrength
uniform vec4 uGradeC; // shadowTint.rgb, splitToneStrength
uniform vec4 uGradeD; // highlightTint.rgb, hueCos
uniform vec4 uGradeE; // hueSin, sepia, invert, posterize
uniform vec4 uGradeF; // pixelate, scanlines, vignette, grain
uniform vec4 uGradeG; // chromaticAberration, blur, rollCos, rollSin
uniform vec4 uGradeH; // fogColor.rgb, fogDensity
in vec2 vUv;
out vec4 outColor;

void main() {
  vec2 uv = vUv;

  // Camera roll with aspect-correct zoom-to-fit so rotated edges never clip black.
  float rCos = uGradeG.z;
  float rSin = uGradeG.w;
  if (abs(rSin) > 0.0001) {
    float aspect = uRes.x / max(uRes.y, 1.0);
    float fit = 1.0 / (abs(rCos) + abs(rSin) * max(aspect, 1.0 / aspect));
    vec2 centered = (uv - 0.5) * vec2(aspect, 1.0) * fit;
    uv = vec2(centered.x * rCos - centered.y * rSin, centered.x * rSin + centered.y * rCos) / vec2(aspect, 1.0) + 0.5;
  }

  // Pixelation UV snap (PS1/retro block grid).
  float pix = uGradeF.x;
  if (pix >= 1.5) {
    uv = (floor(uv * uRes / pix) * pix + 0.5 * pix) / uRes;
  }
  uv = clamp(uv, vec2(0.0), vec2(1.0));

  // Chromatic aberration & lightweight 4-tap unrolled blur.
  float ca = uGradeG.x;
  vec3 col;
  if (ca > 0.001) {
    vec2 off = (uv - 0.5) * (ca * 0.014);
    col = vec3(
      texture(uScene, clamp(uv + off, vec2(0.0), vec2(1.0))).r,
      texture(uScene, uv).g,
      texture(uScene, clamp(uv - off, vec2(0.0), vec2(1.0))).b
    );
  } else {
    col = texture(uScene, uv).rgb;
  }

  float blur = uGradeG.y;
  if (blur > 0.001) {
    vec2 stepUv = (1.0 / max(uRes, vec2(1.0))) * (blur * 4.5);
    vec3 sum = col;
    sum += texture(uScene, clamp(uv + vec2(stepUv.x, stepUv.y), vec2(0.0), vec2(1.0))).rgb;
    sum += texture(uScene, clamp(uv + vec2(-stepUv.x, stepUv.y), vec2(0.0), vec2(1.0))).rgb;
    sum += texture(uScene, clamp(uv + vec2(stepUv.x, -stepUv.y), vec2(0.0), vec2(1.0))).rgb;
    sum += texture(uScene, clamp(uv + vec2(-stepUv.x, -stepUv.y), vec2(0.0), vec2(1.0))).rgb;
    col = mix(col, sum * 0.2, blur);
  }

  // Exposure, brightness, contrast.
  col *= uGradeA.w;
  col += uGradeA.z;
  col = (col - 0.5) * uGradeA.y + 0.5;

  // Hue rotation around the luminance axis (1,1,1)/sqrt(3).
  float hCos = uGradeD.w;
  float hSin = uGradeE.x;
  if (abs(hSin) > 0.0001 || hCos < 0.9999) {
    vec3 axis = vec3(0.57735027);
    col = col * hCos + cross(axis, col) * hSin + axis * dot(axis, col) * (1.0 - hCos);
  }

  // Saturation (0 = pure Rec.709 luma grayscale).
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, uGradeA.x);

  // Sepia tone.
  float sepAmt = uGradeE.y;
  if (sepAmt > 0.001) {
    vec3 sep = vec3(
      dot(col, vec3(0.393, 0.769, 0.189)),
      dot(col, vec3(0.349, 0.686, 0.168)),
      dot(col, vec3(0.272, 0.534, 0.131))
    );
    col = mix(col, sep, sepAmt);
  }

  // Shadow / highlight split-toning.
  float splitAmt = uGradeC.w;
  if (splitAmt > 0.001) {
    float lum = clamp(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
    vec3 splitCol = mix(uGradeC.rgb, uGradeD.rgb, smoothstep(0.15, 0.85, lum));
    col = mix(col, col * splitCol * 1.35 + (splitCol - 0.5) * 0.1, splitAmt);
  }

  // Colour tint.
  float tintAmt = uGradeB.w;
  if (tintAmt > 0.001) {
    col = mix(col, col * uGradeB.rgb, tintAmt);
  }

  // Custom atmospheric fog veil (works even on clear weather).
  float fogDens = uGradeH.w;
  if (fogDens > 0.001) {
    float edge = smoothstep(0.0, 1.15, length(vUv - 0.5) * 1.41421356);
    float fogAmt = clamp(fogDens * (0.28 + 0.52 * edge), 0.0, 0.88);
    col = mix(col, uGradeH.rgb, fogAmt);
  }

  // Posterize levels.
  float levels = uGradeE.w;
  if (levels >= 1.5) {
    col = floor(clamp(col, 0.0, 1.0) * levels + 0.5) / levels;
  }

  // Invert.
  float invAmt = uGradeE.z;
  if (invAmt > 0.001) {
    col = mix(col, 1.0 - clamp(col, 0.0, 1.0), invAmt);
  }

  // CRT scanlines.
  float scan = uGradeF.y;
  if (scan > 0.001) {
    float wave = 0.5 + 0.5 * sin(gl_FragCoord.y * 3.14159265);
    col *= 1.0 - scan * 0.42 * (1.0 - wave);
  }

  // Screen grain.
  float grainAmt = uGradeF.w;
  if (grainAmt > 0.001) {
    float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    col += n * grainAmt * 0.22;
  }

  // Screen-edge vignette.
  float vig = uGradeF.z;
  if (vig > 0.001) {
    float vd = length((vUv - 0.5) * vec2(1.15, 1.0));
    col *= 1.0 - vig * smoothstep(0.32, 0.92, vd) * 0.85;
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
