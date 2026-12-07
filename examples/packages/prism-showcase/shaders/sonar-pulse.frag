// @uniform uPower 0
// Tactical Holographic Sonar Pulse: sweeping radial cyan/emerald wave with illuminated edge detection!

float lum3(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec4 scrimPost(vec2 uv, vec4 color) {
  float power = clamp(uPower.x > 0.001 ? uPower.x : 1.0, 0.0, 1.5);
  vec2 aspect = vec2(uRes.x / max(uRes.y, 1.0), 1.0);
  vec2 delta = (uv - vec2(0.5)) * aspect;
  float dist = length(delta);

  // Expanding sonar wavefront
  float wave = fract(uTime * 0.38);
  float radius = wave * 1.15;
  float ring = exp(-abs(dist - radius) * 34.0);
  float trail = smoothstep(radius - 0.34, radius, dist) * step(dist, radius) * 0.45;
  float pulse = clamp(ring + trail, 0.0, 1.0);

  // 4-tap structural edge highlight
  vec2 px = vec2(1.5) / max(uRes, vec2(1.0));
  float eX = abs(lum3(sampleScene(uv + vec2(px.x, 0.0)).rgb) - lum3(sampleScene(uv - vec2(px.x, 0.0)).rgb));
  float eY = abs(lum3(sampleScene(uv + vec2(0.0, px.y)).rgb) - lum3(sampleScene(uv - vec2(0.0, px.y)).rgb));
  float edge = smoothstep(0.05, 0.22, eX + eY);

  // Subtle holographic scan grid
  vec2 gridUv = fract(uv * vec2(48.0, 28.0));
  float grid = (step(0.95, gridUv.x) + step(0.95, gridUv.y)) * 0.08;

  // Deep tactical slate base + glowing cyan/emerald pulse
  vec3 darkBase = color.rgb * vec3(0.42, 0.62, 0.78);
  vec3 sonarCol = vec3(0.12, 0.94, 0.98) * (ring * 0.85 + edge * (0.35 + pulse * 1.45) + grid * (0.4 + pulse));
  vec3 bloom = sampleBloom(uv).rgb * vec3(0.2, 0.95, 1.0) * 0.45;

  vec3 finalCol = darkBase + sonarCol + bloom;
  return vec4(mix(color.rgb, finalCol, clamp(power, 0.0, 1.0)), 1.0);
}
