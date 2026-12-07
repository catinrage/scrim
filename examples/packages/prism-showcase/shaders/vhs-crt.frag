// @uniform uPower 0
// Curved CRT & VHS Glitch Shader: barrel curvature, tracking tear, RGB chromatic split, and phosphor scanlines!

vec4 scrimPost(vec2 uv, vec4 color) {
  float power = clamp(uPower.x > 0.001 ? uPower.x : 1.0, 0.0, 1.5);

  // Subtle CRT glass barrel curvature
  vec2 cc = uv - 0.5;
  float r2 = dot(cc, cc);
  vec2 curved = uv + cc * r2 * (0.14 * power);

  // Periodic VHS tracking jitter band sweeping vertically
  float bandPos = fract(uTime * 0.22);
  float bandMask = exp(-abs(curved.y - bandPos) * 28.0);
  float tear = sin(curved.y * 120.0 + uTime * 28.0) * bandMask * 0.009 * power;
  vec2 sampleUv = vec2(curved.x + tear, curved.y);

  // Chromatic RGB channel separation (3 taps)
  float ca = (0.0024 + bandMask * 0.0055) * power;
  float r = sampleScene(sampleUv + vec2(ca, 0.0)).r;
  float g = sampleScene(sampleUv).g;
  float b = sampleScene(sampleUv - vec2(ca, 0.0)).b;
  vec3 col = vec3(r, g, b);

  // Phosphor scanlines + fine aperture grille
  float scan = 0.84 + 0.16 * sin(curved.y * uRes.y * 1.4);
  float grille = 0.94 + 0.06 * sin(curved.x * uRes.x * 2.0);
  col *= mix(1.0, scan * grille, clamp(power, 0.0, 1.0));

  // Warm VHS bloom lift & bezel vignette
  col += sampleBloom(sampleUv).rgb * 0.18 * power;
  float inBounds = step(0.0, curved.x) * step(curved.x, 1.0) * step(0.0, curved.y) * step(curved.y, 1.0);
  float vig = clamp(1.0 - r2 * 1.15, 0.0, 1.0);
  vec3 outCol = col * vig * inBounds;

  return vec4(mix(color.rgb, outCol, clamp(power, 0.0, 1.0)), 1.0);
}
