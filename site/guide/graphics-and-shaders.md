# Post-Processing, Atmosphere & Custom GLSL Shaders

Transform the entire visual mood of your game — noir comic ink, CRT horror, crimson blood-moon fog, holographic sonar, or dramatic per-player damage flashes — using `graphics.*` and optional custom WebGL2 fragment shaders in `shaders/*.frag`.

## Colour Grading & Screen Effects (`graphics.setPost`)

Overrides smoothly interpolate over `transition` seconds (default `0.25` s) and follow strict precedence: **player (`setPostFor`) > team (`setPostTeam`) > match (`setPost`)**.

```ts
import { graphics } from "scrim";

// Cyberpunk neon grade match-wide:
graphics.setPost({
  saturation: 1.35,
  contrast: 1.15,
  shadowTint: "#141d38",
  highlightTint: "#ff44aa",
  splitToneStrength: 0.45,
  vignette: 0.35,
  bloom: 1.5,
  transition: 0.6,
});

// Low-HP desaturated tunnel vision for one player:
graphics.setPostFor(p, {
  saturation: 0.2,
  vignette: 0.65,
  chromaticAberration: 0.35,
  blur: 0.15,
  transition: 0.2,
});

// One-shot impact feedback (shake + flash; respects accessibility Reduce Flashes setting):
graphics.shake(0.65, 0.35, p);
graphics.flash("#ff2244", 0.45, 0.25, p);

// Clear override back to normal:
graphics.setPostFor(p, null);
```

## Atmosphere, Fog & Time of Day

```ts
import { graphics, match } from "scrim";

// Set midnight with full moonlight:
match.setTimeOfDay(23.0, 0.85);

// Add eerie emerald fog, ambient tint, and wind drift:
graphics.setAtmosphere({
  fogColor: "#14382c",
  fogDensity: 0.42,
  ambientTint: "#66ffd0",
  sunTint: "#88ffaa",
  windX: 4.5,
  windY: -1.8,
  transition: 1.0,
});
```

## Custom GLSL Post-Processing Shaders (`shaders/*.frag`)

Drop any `.frag` file into your package's `shaders/` folder. Scrim automatically validates the GLSL ES 3.00 subset and wraps your `vec4 scrimPost(vec2 uv, vec4 color)` function into the WebGL2 post pipeline.

### Built-In Uniforms & Samplers Available in Every Shader

- `uTime` (`float`) — Match render clock in seconds
- `uRes` (`vec2`) — Viewport resolution in pixels
- `sampleScene(vec2 uv)` (`vec4`) — Sample the lit HDR scene texture
- `sampleBloom(vec2 uv)` (`vec4`) — Sample the bloom buffer
- Custom uniforms declared via `// @uniform uName <default>` comments (sent from server via `graphics.setShader` / `graphics.setUniform`, as `vec4` where `.x` is scalar)

### Example: `shaders/sonar-pulse.frag`

```glsl
// @uniform uPower 0

float lum3(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec4 scrimPost(vec2 uv, vec4 color) {
  float power = clamp(uPower.x > 0.001 ? uPower.x : 1.0, 0.0, 1.5);
  vec2 aspect = vec2(uRes.x / max(uRes.y, 1.0), 1.0);
  float dist = length((uv - vec2(0.5)) * aspect);

  float radius = fract(uTime * 0.38) * 1.15;
  float ring = exp(-abs(dist - radius) * 34.0);

  vec2 px = vec2(1.5) / max(uRes, vec2(1.0));
  float eX = abs(lum3(sampleScene(uv + vec2(px.x, 0.0)).rgb) - lum3(sampleScene(uv - vec2(px.x, 0.0)).rgb));
  float eY = abs(lum3(sampleScene(uv + vec2(0.0, px.y)).rgb) - lum3(sampleScene(uv - vec2(0.0, px.y)).rgb));
  float edge = smoothstep(0.05, 0.22, eX + eY);

  vec3 darkBase = color.rgb * vec3(0.42, 0.62, 0.78);
  vec3 sonarCol = vec3(0.12, 0.94, 0.98) * (ring * 0.85 + edge * 1.45);
  return vec4(mix(color.rgb, darkBase + sonarCol, clamp(power, 0.0, 1.0)), 1.0);
}
```

### Activating Shaders from TypeScript

```ts
import { graphics } from "scrim";

// Activate match-wide with custom uniform:
graphics.setShader("sonar-pulse", { uPower: 1.0 });

// Activate for one player only (e.g. recon scanner active):
graphics.setShaderFor(p, "sonar-pulse", { uPower: 1.2 });

// Update a uniform smoothly:
graphics.setUniform("uPower", 0.5, p);

// Disable:
graphics.setShaderFor(p, null);
```
