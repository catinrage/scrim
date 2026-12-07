// @uniform uPower 0
// Sin City / Cel-Noir Ink Shader: crisp 4-tap edge outlines + stark high-contrast B&W while preserving vivid crimson/magenta!

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec4 scrimPost(vec2 uv, vec4 color) {
  float power = clamp(uPower.x > 0.001 ? uPower.x : 1.0, 0.0, 1.5);
  vec2 px = vec2(1.4) / max(uRes, vec2(1.0));

  float lN = luma(sampleScene(uv + vec2(0.0, px.y)).rgb);
  float lS = luma(sampleScene(uv - vec2(0.0, px.y)).rgb);
  float lE = luma(sampleScene(uv + vec2(px.x, 0.0)).rgb);
  float lW = luma(sampleScene(uv - vec2(px.x, 0.0)).rgb);
  float edge = length(vec2(lE - lW, lN - lS));

  // Crisp ink outline from luminance gradient
  float ink = smoothstep(0.09, 0.24, edge * (1.2 + power * 0.6));

  // High-contrast graphic novel monochrome
  float lum = luma(color.rgb);
  float noirLum = smoothstep(0.06, 0.92, lum);
  vec3 noir = vec3(noirLum);

  // Selective color isolation: keep strong crimson / magenta / cyan neon accents popping through
  float redPop = smoothstep(0.16, 0.42, color.r - max(color.g, color.b) * 0.82);
  float cyanPop = smoothstep(0.22, 0.48, min(color.g, color.b) - color.r * 0.85) * 0.55;
  float accent = clamp(max(redPop, cyanPop), 0.0, 1.0);
  vec3 graded = mix(noir, color.rgb * 1.28, accent);

  // Subtle comic halftone vignette
  vec2 centered = uv - 0.5;
  float vig = 1.0 - dot(centered, centered) * 0.85;
  vec3 outCol = graded * vig * (1.0 - ink * 0.88);

  return vec4(mix(color.rgb, outCol, clamp(power, 0.0, 1.0)), 1.0);
}
