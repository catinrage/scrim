# Graphics, VFX & Audio Reference

Import `graphics`, `vfx`, `audio`, and `effects` from `"scrim"`. All visuals replicate deterministically through Scrim's WebGL2 renderer and WebAudio engine.

```ts
import { graphics, vfx, audio, effects } from "scrim";
```

---

## Post-Processing, Atmosphere, Camera & Custom Shaders (`graphics`)

Precedence order for scoped overrides: **Player (`*For`) > Team (`*Team`) > Match-wide**. Passing `null` clears that scope cleanly.

### Methods

| Method | Signature | Description |
| --- | --- | --- |
| `graphics.setPost(spec)` | `(spec: PostOverride \| null) => void` | Sets or clears match-wide colour grading & screen post-processing. |
| `graphics.setPostFor(who, spec)` | `(who: Player, spec: PostOverride \| null) => void` | Sets or clears per-player post-processing (e.g. night vision, low-HP desaturation, boss arena tint). |
| `graphics.setPostTeam(team, spec)` | `(team: number, spec: PostOverride \| null) => void` | Sets or clears team-wide post-processing. |
| `graphics.setAtmosphere(spec)` | `(spec: AtmosphereOverride \| null) => void` | Sets or clears match-wide fog, sun/ambient lighting tints, heat shimmer, and wind. |
| `graphics.setCamera(spec)` | `(spec: CameraOverride \| null) => void` | Sets or clears match-wide 2D/2.5D camera framing (zoom, offsets, axis locks, entity follow). |
| `graphics.setCameraFor(who, spec)` | `(who: Player, spec: CameraOverride \| null) => void` | Sets or clears per-player camera framing. |
| `graphics.shake(intensity, duration?, who?)` | `(intensity: number, duration?: number, who?: Player \| number) => boolean` | Triggers a one-shot camera shake (`who`: omitted = everyone, `Player` = one player, `number` = team index). |
| `graphics.flash(color, amount?, duration?, who?)` | `(color: string, amount?: number, duration?: number, who?: Player \| number) => boolean` | Triggers a one-shot full-screen colour flash (`"#rrggbb"`, `amount: 0..1`). |
| `graphics.setShader(shaderId, uniforms?)` | `(shaderId: string \| null, uniforms?: ShaderUniforms) => void` | Activates or clears a validated package GLSL post shader from `shaders/<id>.frag` match-wide. |
| `graphics.setShaderFor(who, shaderId, uniforms?)` | `(who: Player, shaderId: string \| null, uniforms?: ShaderUniforms) => void` | Activates or clears a package GLSL post shader for one player. |
| `graphics.setUniform(name, value, who?)` | `(name: string, value: number \| readonly number[], who?: Player) => void` | Updates a single uniform (`float`, `vec2`, `vec3`, or `vec4`; up to 16 uniforms total) on the active shader. |

### `PostOverride` Fields (All Optional, Clamped to Safe Bounds)

| Field | Type / Range | Default | Effect |
| --- | --- | --- | --- |
| `saturation` | `number` (`0..2.5`) | `1` | `0` = grayscale, `>1` = vivid. |
| `contrast` | `number` (`0.2..2.5`) | `1` | Contrast curve multiplier. |
| `brightness` | `number` (`-0.8..0.8`) | `0` | Additive brightness offset. |
| `exposure` | `number` (`0.2..3.0`) | `1` | Exposure multiplier. |
| `tint` / `tintStrength` | `"#rrggbb"` / `0..1` | — / `0` | Full-screen colour tint and blend strength. |
| `shadowTint` / `highlightTint` / `splitToneStrength` | `"#rrggbb"` / `"#rrggbb"` / `0..1` | — / `0` | Dual-tone cinematic shadow/highlight colour grading. |
| `hueShift` | `number` (`-180..180`) | `0` | Hue rotation in degrees. |
| `sepia` / `invert` | `number` (`0..1`) | `0` | Sepia or colour inversion blend. |
| `posterize` | `number` (`0` or `2..32`) | `0` | Quantizes colour bands (`0` = off). |
| `pixelate` | `number` (`0` or `2..16`) | `0` | Retro pixel block size in screen pixels (`0` = off). |
| `scanlines` | `number` (`0..1`) | `0` | CRT scanline overlay strength. |
| `vignette` / `grain` / `chromaticAberration` / `blur` | `number` (`0..1`) | `0` | Additional lens/film post-processing effects. |
| `bloom` | `number` (`0..3`) | `1` | HDR bloom intensity multiplier. |
| `transition` | `number` (seconds) | `0.25` | Smooth interpolation duration into this override. |

### `AtmosphereOverride` Fields

| Field | Type / Range | Description |
| --- | --- | --- |
| `fogColor` | `"#rrggbb"` | Atmospheric fog colour. |
| `fogDensity` | `number` (`0..1`) | Fog thickness. |
| `sunTint` | `"#rrggbb"` | Directional sunlight colour tint. |
| `ambientTint` | `"#rrggbb"` | Sky/ground ambient fill tint. |
| `heat` | `number` (`0..1`) | Heat shimmer distortion strength. |
| `windX`, `windY` | `number` (`-20..20`) | Wind velocity vector in m/s (drives smoke, particles, and rain). |
| `transition` | `number` (seconds) | Smooth blend duration (default `0.25`). |

### `CameraOverride` Fields

| Field | Type / Range | Description |
| --- | --- | --- |
| `zoom` | `number` (`0.45..2.2`) | Zoom factor (`>1` zooms in, `<1` zooms out for RTS/arena views). |
| `offsetX`, `offsetY` | `number` (`-30..30`) | World-space camera offset in metres. |
| `roll` | `number` (`-15..15`) | Camera roll in degrees. |
| `lockX`, `lockY` | `number` | Locks camera to a fixed world X or Y coordinate (metres) for fixed-arena/side-view games. |
| `followEntity` | `number` | Follows world entity ID instead of local soldier (`-1` clears). |
| `followSoldier` | `number` | Follows another soldier ID (`-1` clears). |
| `lookAhead` | `boolean` | Set `false` to disable cursor look-ahead for crisp RTS/board-game framing. |
| `transition` | `number` (seconds) | Smooth blend duration (default `0.25`). |

---

## Custom VFX, Dynamic Lights, Beams & Decals (`vfx`)

| Method | Signature | Description |
| --- | --- | --- |
| `vfx.define(id, recipe)` | `(id: string, recipe: { layers: VfxLayerSpec[] }) => boolean` | Registers a custom multi-layer VFX recipe (1..8 layers). |
| `vfx.emit(id, options)` | `(id: string, options: VfxEmitOptions) => boolean` | Plays a registered VFX recipe at `(x, y, z?)` with optional `tx/ty/tz`, `scale` (`0.1..12`), `color`, `angle`, and `to` or `team` recipient filter. |
| `vfx.addLight(id, spec)` | `(id: string, spec: DynamicLightSpec) => boolean` | Creates or updates a persistent 3D point or spot light (`x`, `y`, `z?`, `color`, `radius`, `intensity?`, `coneAngle?`, `coneDir?`, `flicker?`, `pulseSpeed?`, `duration?`, `team?`). |
| `vfx.removeLight(id)` | `(id: string) => boolean` | Removes dynamic light `id`. |
| `vfx.addBeam(id, spec)` | `(id: string, spec: PersistentBeamSpec) => boolean` | Creates or updates a persistent 3D beam/tether (`x`, `y`, `z?`, `tx`, `ty`, `tz?`, `width?`, `color?`, `glow?`, `jitter?`, `duration?`, `team?`). |
| `vfx.removeBeam(id)` | `(id: string) => boolean` | Removes beam `id`. |
| `vfx.addDecal(id, spec)` | `(id: string, spec: PersistentDecalSpec) => boolean` | Creates or updates a persistent ground decal (`x`, `y`, `style: "scorch" \| "rune" \| "ring" \| "crack" \| "splat"`, `radius`, `color?`, `angle?`, `duration?`, `team?`). |
| `vfx.removeDecal(id)` | `(id: string) => boolean` | Removes ground decal `id`. |
| `vfx.clear()` | `() => void` | Removes all script-created persistent lights, beams, and decals. |

### `VfxLayerSpec` Layer Kinds (for `vfx.define`)

| `kind` | Key Fields |
| --- | --- |
| `"particles"` | `count` (`1..64`), `shape` (`"spark" \| "orb" \| "smoke" \| "ring" \| "shard" \| "streak"`), `speed: [min, max]`, `life: [min, max]`, `sizeStart`, `sizeEnd`, `colorStart`, `colorEnd?`, `spread?`, `gravity?`, `drag?`, `emissive?` (`0..8`), `z?`, `zSpeed?: [min, max]`, `radius?` |
| `"shock"` | `radius`, `strength?`, `duration?`, `color?` |
| `"light"` | `color`, `radius`, `intensity?`, `duration?`, `z?`, `flicker?` |
| `"beam"` | `width`, `color`, `colorEnd?`, `glow?`, `jitter?`, `duration?` |
| `"decal"` | `style` (`"scorch" \| "rune" \| "ring" \| "crack" \| "splat"`), `radius`, `color`, `duration?` |

---

## Bundled Sound & Effect Cues (`audio`, `effects`)

```ts
audio.play(id: SoundId, options: MediaOptions): boolean;
effects.emit(id: EffectId, options: MediaOptions): boolean;
```

### `MediaOptions`

| Field | Type | Description |
| --- | --- | --- |
| `x`, `y` | `number` | World coordinates in metres (*required*). |
| `z` | `number?` | Optional elevation in metres. |
| `to` | `number?` | Restrict to a single soldier ID (`-1` = everyone; mutually exclusive with `team`). |
| `team` | `number?` | Restrict to one team index (mutually exclusive with `to`). |
| `volume` | `number?` | Sound volume (`0..1`). |
| `scale` | `number?` | Effect scale multiplier (`0.1..12`). |
| `color` | `string?` | Hex tint override (`"#rrggbb"`). |
| `tx`, `ty` | `number?` | Endpoint coordinates for line effects (`"trail"`, `"beam"`). |

### All 30 Built-In `SoundId`s

`"pickup"`, `"dryfire"`, `"bounce"`, `"explode"`, `"scope"`, `"toggle"`, `"warp"`, `"charge"`, `"gust"`, `"thunder"`, `"frost"`, `"ignite"`, `"flare"`, `"bell"`, `"scream"`, `"hedge"`, `"sun"`, `"dark"`, `"veil"`, `"leech"`, `"armour"`, `"raise"`, `"meteor"`, `"call"`, `"field"`, `"taser"`, `"water"`, `"shatter"`, `"sting"`, `"boom"`

### All 14 Built-In `EffectId`s

`"sparks"`, `"smokePuff"`, `"ring"`, `"burst"`, `"blink"`, `"shockwave"`, `"motes"`, `"aura"`, `"shield"`, `"embers"`, `"trail"`, `"beam"`, `"telegraph"`, `"sigil"`
