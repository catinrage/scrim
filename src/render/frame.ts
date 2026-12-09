/**
 * FrameView: everything the renderer needs for one frame. The client's
 * FrameBuilder fills it from the sim state and the client systems; the
 * renderer never sees the sim. Fields for later milestones exist now (M0
 * leaves them at rest) so tracks fill them without changing the contract.
 */
import type { RGB } from "../core/math";
import type { EntityShaderId } from "./glsl/entities";

export interface CameraView {
  x: number;
  y: number;
  /** Tiles visible vertically on the floor plane. */
  viewHeight: number;
  /** Camera height above the floor (controls wall perspective). */
  height: number;
}

/** Sun, sky and environment (world+light track; see client/sky.ts). */
export interface SkyView {
  /** Unit vector toward the sun (z up). */
  sunDir: readonly [number, number, number];
  /** Sun radiance (HDR). */
  sunColor: RGB;
  /** Penumbra softness factor for the sun shadow (M1). */
  sunSoftness: number;
  /** Hemisphere ambient: sky from above, warm sand bounce from below. */
  skyColor: RGB;
  groundColor: RGB;
  /** Fraction of sky light that still reaches covered floors (0..1). */
  coveredAmbient: number;
  /** Ambient-occlusion strength from the wall-distance field (0..1). */
  aoStrength: number;
  /** Hours, 0..24 (12 noon, ~18 golden hour, 0 midnight). */
  timeOfDay: number;
  /** Wind for palms, dust and smoke drift (m/s) and a 0..1 gust factor. */
  windX: number;
  windY: number;
  gust: number;
  /** Global heat shimmer 0..1 (noon). */
  heat: number;
  /**
   * Props that cast sun shadows (palms, barrels, the well, lamp poles), nearest
   * the camera first, up to MAX_CASTERS (world+light track, M1).
   */
  casters?: readonly CasterView[];
}

/**
 * Something standing on the floor that casts a sun shadow: a vertical body
 * (cylinder) and, for palms, a crown of fronds at its top. LIGHTING's
 * sunShadow() reads them, so the shadow falls on floors, walls, bodies and
 * smoke alike.
 */
export interface CasterView {
  x: number;
  y: number;
  /** Top of the body (m); a palm's crown height. */
  top: number;
  /** Radius of the vertical body (trunk, barrel, well ring) (m). */
  radius: number;
  /** 0 = a plain cylinder, 1 = a palm (trunk + crown). */
  kind: 0 | 1;
  /** Crown radius (m, palms only). */
  crown: number;
  /** Stable per-prop random in [0, 1) (frond layout). */
  seed: number;
  /** Current sway of the crown (rad), so the shadow moves with the fronds. */
  sway: number;
}

/** A point or cone light. Up to MAX_LIGHTS per frame, culled by the client. */
export interface LightView {
  x: number;
  y: number;
  /** Height above the floor (m). */
  z: number;
  /** HDR colour × intensity. */
  color: RGB;
  radius: number;
  /**
   * Its cone: the x and y of its unit axis (their length the cosine of its pitch down: the shaders take z from them,
   * core/light-cone.ts) and the cosines of its core's and its soft edge's half-angles. Omni: coneOuter <= -1.
   */
  coneX: number;
  coneY: number;
  coneInner: number;
  coneOuter: number;
  /** Occlusion row that holds this light's shadow reach, or -1 for no shadow (M1). */
  shadowRow: number;
  /** Distance² falloff coefficient (frame-uniforms LIGHT_FALLOFF when missing; fix round). */
  falloff?: number;
  /**
   * The smoke clouds its reach touches (bits of FrameView.smokes; 0 or missing: none), marked by the
   * FrameBuilder (client/smoke-light.ts markSmokeLights): only such a light gets smoke rows, and its
   * light is dimmed by the smoke on its way (smoke-lights round).
   */
  smokeMask?: number;
  /** The ground its clouds stand on (m; the highest of them): the smoke's layer starts there. */
  smokeGround?: number;
  // appended (Phase 4: the laser rifle's beam)
  /**
   * A line light (a beam): it shines from the whole segment from (x, y, z) − line to (x, y, z) + line, `radius` m round
   * it less the half length |line| (so `radius` is its whole reach from its middle, what the culls and the shadow
   * row take); omni, no cone. Its shadow row is its middle's (frame-uniforms.ts packs it into uLightC,
   * glsl/common.ts `lightFrom`).
   */
  line?: readonly [number, number, number];
  /** True for static map scenery lamps (streetlights, floodlights, lanterns) that illuminate Fog-Masked Fill margins. */
  scenery?: boolean;
}

/** Line of sight / fog of war (M6). */
export interface FogView {
  /** 0 = off (everything visible), 1 = on. */
  enabled: number;
  eyeX: number;
  eyeY: number;
  eyeZ: number;
  /** How much darker / greyer / cooler the unseen world is (0..1). */
  outsideDim: number;
  desaturate: number;
  cool: number;
  /** Soft forward focus cone: aim angle, cos of the half-angle, and dimming behind. */
  aim: number;
  focusCos: number;
  focusDim: number;
  // appended (the gadgets playtest)
  /**
   * The eye's own view while the camera shows far more than its soldier sees in play (the mortar's targeting view):
   * its play screen as the sim judges team sight (client/visibility.ts `bound`), centre and half extents (m) — nothing
   * outside it is seen (uEyeView). Absent or null: no bound but the eye's sight.
   */
  view?: { readonly x: number; readonly y: number; readonly halfWidth: number; readonly halfHeight: number } | null;
  /** Extra living allies' eyes that also carve out the GPU fog of war (up to MAX_SHARED_EYES). */
  sharedEyes?: readonly SharedEyeView[];
}

/** One living ally's eye in shared-vision mode (FogView.sharedEyes). */
export interface SharedEyeView { x: number; y: number; z: number; view?: { readonly x: number; readonly y: number; readonly halfWidth: number; readonly halfHeight: number } | null; }

/**
 * A smoke cloud as sight sees it (radius and density from sim/smoke.ts). Up to
 * MAX_SMOKES, filled by the FrameBuilder from the sim state: the eye's
 * occlusion row and fog of war (M6) treat dense smoke as a wall; the visible
 * cloud itself is lit particles (effects track).
 */
export interface SmokeView {
  x: number;
  y: number;
  radius: number;
  density: number;
  /**
   * Holes carved through it now (feedback round, sim/smoke-carve.ts): the
   * eye's row sees down them as the sim's line of sight does, and the cloud's
   * smoke is cut there. At most MAX_CARVES over all clouds (the FrameBuilder
   * keeps the newest).
   */
  carves?: readonly CarveView[];
  // appended (the playtest round: smoke stays out of walls, sim/areas/flood.ts)
  /** The tiles it fills (never past a wall): absent, its whole disc. */
  flood?: FloodView;
  // appended (light and shadow: darkness — sim/areas/swallow.ts)
  /**
   * It swallows light (its area's `swallows`): every light's row ends where its ray has crossed as much of it as sight
   * sees into smoke (render/glsl/occlusion.ts: the sim's `lightLine`), and it takes no light itself — no smoke rows,
   * no glow (client/smoke-light.ts smokeMask).
   */
  swallows?: boolean;
  /** Drawn as a volume of darkness (render/dark.ts, its area's look: client/looks/area-looks.ts `DarkLook`); absent: not. */
  dark?: DarkView;
}

/**
 * Darkness as the renderer draws it (render/dark.ts, glsl/dark.ts): a low dome of black over the cloud it belongs to
 * (a FrameView.smokes entry: its centre, radius, density, flood and holes are that cloud's), drawn in sheets up it.
 */
export interface DarkView {
  /** The ground it stands on (m), its own random (its lumps and tendrils) and its age (s). */
  ground: number;
  seed: number;
  age: number;
  /** The little of the sun and the sky its top gives back (albedo: no lamp lights it). */
  tint: RGB;
  /** The glow along the rim of a hole a searing light burns through it (HDR). */
  ember: RGB;
  /** How far its tendrils reach past its rim (a share of its radius) and how fast they crawl (1/s). */
  tendrils: number;
  crawl: number;
  /** The light it eats round itself: how far past its rim (a share of its radius) and how much of it (0..1). */
  halo: number;
  dim: number;
  /** The glow of its own in the veins over its crests (in the sun's units: what shows of them at night). */
  veins: number;
}

/**
 * A column of light as the renderer draws it (render/column.ts, glsl/column.ts): a shaft from where it lands up into
 * the sky, and its footprint.
 */
export interface ColumnView {
  x: number;
  y: number;
  /** Its radius now (m), and where it lands (m: the floor, a block's top, a roof). */
  radius: number;
  ground: number;
  /** How strong it is now (0..1: coming down, fading). */
  strength: number;
  /** The shaft's light and its footprint's heart (HDR), how high the shaft is drawn (m), how much dust shows in it (0..1). */
  shaft: RGB;
  heart: RGB;
  height: number;
  dust: number;
  /** Its own random (its rays, its flicker). */
  seed: number;
  /** How much of its footprint is added (0..1; absent: all of it): less under the sun, which is on the ground already. */
  foot?: number;
}

/**
 * The tiles a cloud fills (sim/areas/flood.ts `Flood`): a window `w` × `h` of
 * the map's tiles from (x0, y0), `rows[j]` holding bit i for tile
 * (x0 + i, y0 + j); at most FLOOD_SIDE (15) across.
 */
export interface FloodView {
  x0: number;
  y0: number;
  w: number;
  h: number;
  rows: readonly number[];
}

/**
 * A hole through a smoke cloud (a bullet's tunnel, a blast's disc) as it is
 * this frame: a capsule round the axis a–b (a = b for a blast) whose open
 * radius is `radius` (sim/smoke-carve.ts carveRadius), and how far it has
 * filled back in (`fill` 0 fresh .. 1 closed).
 */
export interface CarveView {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  radius: number;
  fill: number;
}

/** A screen-warping ring (explosion shockwave) or heat-haze blob. Up to MAX_SHOCKS. */
export interface ShockView {
  x: number;
  y: number;
  /** Current front radius (ring) or blob radius (haze), metres. */
  radius: number;
  width: number;
  strength: number;
  /** 0 = ring, 1 = heat haze. */
  kind: 0 | 1;
  // appended (a scream's ripple: client/systems/arcana/scream-fx.ts)
  /**
   * A ring cut down to a fan: the way its middle points (rad) and its half angle (rad, under a quarter turn) — the
   * picture bends along the ring inside the fan alone, soft past its edges. Absent (either): the whole ring.
   */
  angle?: number;
  arc?: number;
}

export interface PostParams {
  exposure: number;
  bloom: number;
  chromatic: number;
  grain: number;
  vignette: number;
  /** Fade to black 0..1. */
  fade: number;
  /** Additive full-screen flash: rgb, amount. */
  flash: [number, number, number, number];
  /** Flashbang whiteout 0..1, and how much of the captured afterimage shows (M4). */
  whiteout: number;
  afterimage: number;
  /** The whiteout as a darkening (1) instead of white (0): the player's weaker flashes (client/post.ts `flashGain`). */
  darkGlare?: number;
  /** Set for one frame to capture the current image as the afterimage. */
  captureAfterimage: boolean;
  /**
   * Damage vignette pulse 0..1, and the direction toward the damage source as a
   * world angle (atan2(dy, dx), y down). The camera never rotates, so 0 lights
   * the right edge of the screen and PI / 2 the bottom.
   */
  damage: number;
  damageDir: number;
  /** Low-HP desaturation 0..1. */
  lowHp: number;
  /**
   * Sniper scope mask 0..1, its radius (fraction of screen height) and centre in
   * normalised screen coordinates (0..1, y DOWN, as Camera.worldToScreen returns).
   */
  scope: number;
  scopeRadius: number;
  scopeX: number;
  scopeY: number;
  /**
   * Damage arcs on the screen edge, one per recent blow from a different
   * direction (up to MAX_ARCS; effects track). `damage` / `damageDir` stay the
   * strongest one.
   */
  arcs?: DamageArc[];
  /**
   * The line of fire through the scope mask (fix round): a dim lane from the
   * shooter's screen point (0..1, y down) to the circle, `scopeLane` wide on
   * each side (fraction of screen height; 0 or missing: none), so a body in
   * the way reads before the shot hits it.
   */
  scopeFromX?: number;
  scopeFromY?: number;
  scopeLane?: number;
  /** Scoped and moving: how blurred the view through the scope is (0 sharp .. 1 fully blurred). */
  scopeBlur?: number;
  // appended (the binoculars)
  /**
   * The mask's shape: 0 (or missing) a rifle scope's circle and reticle; 1 binoculars — two circles of `scopeRadius`
   * side by side round the aim (glsl/post.ts BINOCULAR_SPREAD), no reticle.
   */
  scopeShape?: number;
  // appended (Phase 6: equipment; P7d: status looks — client/systems/kit-view.ts)
  /** Night vision, 0 off .. 1 on: the green phosphor view (glsl/post.ts nightVision); `nvFlare` its warm-up flare. */
  nv?: number;
  nvFlare?: number;
  /** A gas mask worn, 0 .. 1: the view through its two eyes, a little narrower. */
  mask?: number;
  /** The local player's statuses on screen, 0..1: on fire (a hot edge), gassed (a sickly blur and tears), a wound's pulse. */
  burn?: number;
  gas?: number;
  bleed?: number;
  /** The bloom's bright pass (1 when absent); night vision lowers it so lights bloom hard. */
  bloomThreshold?: number;
  // appended (the sandbox tools: the moonlight, client/systems/sky.ts)
  /** Night vision's extra gain (1 when absent): a moonless night is amplified back to a full moon's picture. */
  nvGain?: number;
  // appended (Phase 7: the drone's feed — client/systems/drone-view.ts, glsl/post.ts droneFeed)
  /**
   * Looking through a drone's camera, 0 .. 1: its feed's look (sensor noise, a video's colour split, scanlines);
   * `feedStatic` the link's breakup (0 clear .. 1 all snow); `feedGain` the camera's gain lifting the night (× 1 +
   * it); `feedCut` a cut's flash of snow (the link lost, the feed coming up).
   */
  feed?: number;
  feedStatic?: number;
  feedGain?: number;
  feedCut?: number;
  // appended (thermal goggles — client/systems/kit-view.ts, drone-view.ts; glsl/post.ts thermalView)
  /**
   * The thermal view, 0 off .. 1 on: heat, not light (FrameView.heat, drawn by render/heat.ts); `thermalFlare` its
   * calibration's flat grey flash as it comes on.
   */
  thermal?: number;
  thermalFlare?: number;
  // appended (the shell's pause menu, SH.6 — ui/game-ui.ts; render/bloom.ts `heldLevels`, glsl/post.ts)
  /**
   * The frame held behind a menu, 0 .. 1: out of focus and dimmed, by the post chain itself — the bloom's chain carries
   * the whole frame then, not its bright parts, and the composite shows that instead of the sharp scene.
   */
  hold?: number;
  // appended (Battle Royale shrinking zone, M17: glsl/post.ts uZone)
  /** Active Battle Royale safe zone circle (world metres): shaded haze outside and glowing boundary ring. */
  zone?: { readonly x: number; readonly y: number; readonly radius: number };
  // appended (fair 16:9 viewport framing: client/view-box.ts, glsl/post.ts uPlayBox)
  /**
   * Centered 16:9 playable box in normalised screen UVs (half-extents 0..0.5) when a match renders to a non-16:9
   * framebuffer: "fill" dims static outer margins and hardware-clips dynamic entities/particles to the 16:9 box;
   * "fit" draws dark matte bars as a GPU fallback if CSS framing is absent.
   */
  playBox?: { readonly halfU: number; readonly halfV: number; readonly mode: "fit" | "fill" };
}

/** A red arc on the edge of the screen toward where a blow came from. */
export interface DamageArc {
  /** World angle toward the source (atan2(dy, dx), y down). */
  angle: number;
  /** 0..1. */
  amount: number;
}

export interface EntityDraw {
  shader: EntityShaderId;
  x: number;
  y: number;
  /** Height of the quad above the floor (m): drawn with perspective at that height. */
  z: number;
  rot: number;
  /** Half extents of the quad (m). */
  hw: number;
  hh: number;
  /** Four vec4 parameter slots (16 floats) → uP[4]. */
  params: Float32Array;
  /** Optional extra vec4 array → uExtra[16] (rig joints, etc.), at most 64 floats. */
  extra?: Float32Array;
  /** Additive entities are drawn after alpha-blended ones. */
  additive?: boolean;
  /** Draw order within the blend group (low first). */
  order: number;
  /**
   * Writes its depth (alpha-blended entities only; the shader writes gl_FragDepth and discards empty
   * pixels), so particles below it — brass, a dropped magazine, droplets on the floor — are hidden
   * under it instead of drawn over it. Soldiers, dummies and dropped weapons set it.
   */
  depth?: boolean;
  /**
   * Overhead (alpha-blended only; the overhead round): a canopy over what moves under it — a palm's crown, an
   * awning, the faint roof layer, a lantern hung under a roof. Drawn after the particles below it (render/renderer.ts
   * drawWorld), so a tracer, a muzzle flash or blood mist under it is covered by it as a soldier is.
   */
  overhead?: boolean;
  /**
   * Aloft: above everything under it (a drone in the air, over every block, roof and canopy). Drawn last — after the
   * overhead layer and every particle, before the weather (render/renderer.ts drawWorld), blended as it is (additive
   * or not) — and depth-tested at its own height (a model's fringe too: ModelPlace.aloft), so nothing under it covers it.
   */
  aloft?: boolean;
  /** The sim entity it draws, where a view may leave it out (FrameView.hide: a portal's window, the portal it looks out of). */
  entityId?: number;
  /** Cosmetic instance scale and opacity (1 by default), including the body's surface passes. */
  visualScale?: number;
  opacity?: number;
  /** True for static map scenery (props, roofs) that renders into Fog-Masked Fill outer margins while gameplay entities clip to 16:9. */
  scenery?: boolean;
}

/** Instanced particles: 12 floats each — pos (x, y, z, size), colour (rgb, alpha), vel (vx, vy, stretch, kind). */
export interface ParticleBatch {
  count: number;
  data: Float32Array;
  /**
   * The first `low` particles fly below the overhead layer (canopies, roofs), drawn before it; the rest above
   * every canopy drawn this frame, drawn after it (a shell at its apex). Missing: all of them are low.
   */
  low?: number;
}

/** A decal to splat into the world decal map this frame (M3: effects track). */
export interface DecalStamp {
  x: number;
  y: number;
  radius: number;
  rot: number;
  /** DECAL_KIND (render/decals.ts). */
  kind: number;
  color: RGB;
  alpha: number;
  seed: number;
  /**
   * Height of the surface it marks (m): only tiles whose ground is at that
   * height take it, so a blast at the foot of a wall does not scorch the
   * wall's top. Omitted: every tile under it (effects track, appended).
   */
  z?: number;
  /**
   * A mark on a wall face (the face atlas, render/face-decals.ts) instead of
   * the floor map. x, y, z are then a point just in front of it, where the fog
   * of war judges it (effects track, appended).
   */
  face?: FaceMark;
  /** The shape's parameters by kind (render/decal-layout.ts: the burn marks), at most four (appended). */
  p?: readonly number[];
}

/**
 * Where a face stamp goes and its shape, in face metres: u across the face
 * from its tile's edge (0..1, the way x or y grows), z up from the floor.
 */
export interface FaceMark {
  /** The solid tile, and which of its faces (render/face-layout.ts FACE_SIDE: −x, +x, −y, +y). */
  tx: number;
  ty: number;
  side: number;
  /** The part of the face drawn. */
  u0: number;
  z0: number;
  u1: number;
  z1: number;
  /** The shape's parameters by kind (render/glsl/face-decals.ts), at most FACE_PARAMS. */
  p: readonly number[];
  /**
   * Drying: darken what lies under the same shape by the stamp's colour (a
   * multiply) instead of drawing it. It never takes a slot: a face that lost
   * its slot meanwhile is left alone.
   */
  dry?: boolean;
}

/**
 * The weather as the renderer draws it (weather round, client/systems/weather.ts;
 * appended): the sky's mix, what lies on the ground, the air's extinction and
 * the eye's sight limit (the sim's visibility rule), the lightning, the drift
 * of the mist's and the blowing sand's patterns, and how many raindrops,
 * snowflakes and splashes to draw (render/weather.ts).
 */
export interface WeatherView {
  /** How hard it rains / snows, the ground mist, thunder (0..1 each). */
  rain: number;
  snow: number;
  mist: number;
  storm: number;
  /** What the air hides (1/m): the visual haze, from the same number as the visibility rule. */
  extinction: number;
  /** Damp surfaces, standing water, lying snow (0..1 each). */
  wet: number;
  puddles: number;
  snowCover: number;
  /** How far the eye sees (m): EYE_SIGHT_MAX, or less in mist, rain and snow (the sim's rules.visibility). */
  sight: number;
  /** Blowing sand and blowing snow (0..1). */
  dust: number;
  blowingSnow: number;
  /** Lightning now (0 none, 1 a near strike at its brightest) and a unit vector toward it (z up). */
  flash: number;
  flashDirX: number;
  flashDirY: number;
  flashDirZ: number;
  /** Cloud cover 0..1. */
  overcast: number;
  /** How far the mist's pattern and the blowing sand's have drifted on the wind (m). */
  mistDriftX: number;
  mistDriftY: number;
  sandDriftX: number;
  sandDriftY: number;
  /** Raindrops, snowflakes and splashes to draw this frame (0: that pass is skipped). */
  drops: number;
  flakes: number;
  splashes: number;
}

export interface FrameView {
  /** Seconds (sim time, interpolated); drives shader animation. */
  time: number;
  /** Seconds since the last rendered frame (scaled by slow motion). */
  dt: number;
  camera: CameraView;
  sky: SkyView;
  fog: FogView;
  lights: readonly LightView[];
  shocks: readonly ShockView[];
  smokes: readonly SmokeView[];
  entities: readonly EntityDraw[];
  /** Additive particles: sparks, tracers, flashes, embers (`low` of them under the overhead layer). */
  glow: ParticleBatch;
  /** Alpha particles lit by the scene lighting: smoke, dust, blood mist, debris. */
  lit: ParticleBatch;
  decals: readonly DecalStamp[];
  /** Wipe the decal map before stamping (set for one frame after a sandbox restart). */
  clearDecals: boolean;
  post: PostParams;
  /** The weather (weather round, appended); absent: clear, calm and dry. */
  weather?: WeatherView;
  // appended (the portal gun: render/portal-views.ts)
  /** Portals' windows on screen this frame (at most MAX_WINDOWS): each renders its own view first, then lies on the floor. */
  windows?: readonly WindowView[];
  /** An entity this view leaves out (EntityDraw.entityId): a window's view does not show the portal it looks out of. */
  hide?: number;
  // appended (the fix round: heat melts the snow — client/snow-melt.ts, render/melt.ts)
  /** The heat melting the lying snow: the regrowth clock and this frame's new stamps; absent: none. */
  melt?: MeltView;
  // appended (the gas round: render/gas.ts, client/systems/area-gas.ts)
  /** Toxic clouds drawn as thin volumes; absent or empty: none. */
  gases?: readonly GasView[];
  // appended (thermal goggles — client/systems/thermal.ts, render/heat.ts)
  /** What is hot this frame, as the thermal view sees it (drawn only while `post.thermal` is up); absent: nothing. */
  heat?: readonly HeatStamp[];
  // appended (the freeze grenade — client/systems/area-frost.ts, render/frost.ts)
  /** Frost on the ground and the foot of the walls; absent or empty: none. */
  frosts?: readonly FrostView[];
  // appended (light and shadow — client/systems/arcana/column-fx.ts, render/column.ts)
  /** Columns of light drawn as volumes; absent or empty: none. */
  columns?: readonly ColumnView[];
  // appended (grass that grows: client/systems/grass.ts, render/grass.ts)
  /** The blades on the grass tiles in view and what bends them; absent or no tiles: none drawn. */
  grass?: GrassView;
  // appended (scriptable Tier 1 & Tier 4 post-processing: render/custom-post.ts, client/systems/script-graphics.ts)
  /** Script-driven colour grade, screen effects, roll, and fog tint; absent when inactive. */
  customPost?: CustomPostView;
  /** Script-driven atmospheric override snapshot for inspection/rendering; absent when inactive. */
  customAtmosphere?: CustomAtmosphereView;
  /** Validated Tier 4 custom fragment shader pass; absent when inactive. */
  customShader?: CustomShaderView;
}

/**
 * Grass as the renderer draws it (render/grass.ts, glsl/grass.ts; client/systems/grass.ts fills it): blades on each
 * grass tile in view, bent by the wind and by the field (client/grass-field.ts) of what pressed through them.
 */
export interface GrassView {
  /** The grass tiles in view: x, y, which neighbours are grass (bits 1 -x, 2 +x, 4 -y, 8 +y), 0 — `count` of them. */
  tiles: Float32Array;
  count: number;
  /** The bend field: `w` × `h` cells, `res` a metre from the map's corner, RGBA8 each (client/grass-field.ts). */
  field: Uint8Array;
  w: number;
  h: number;
  res: number;
  /** Bumped when the field was made again or wiped: it is uploaded whole. */
  version: number;
}

/**
 * Frost on the ground as the renderer draws it (render/frost.ts, glsl/frost.ts): feathery ice spreading out from where
 * a freeze grenade burst, over the floor it floods and up the foot of the walls at its edge, sparkling; melting back
 * to wet ground.
 */
export interface FrostView {
  /** Its heart (where it burst), how far it spreads (m) and its age (s). */
  x: number;
  y: number;
  reach: number;
  age: number;
  /** The ground it lies on (m) and its own random. */
  ground: number;
  seed: number;
  /** The rime's colour (albedo), and how much of it is left (1 whole .. 0 melted). */
  color: RGB;
  left: number;
  /** How long it takes to spread (s), how high it climbs a wall (m), how much it sparkles (0..1), how wet the ground is where it was (0..1). */
  creep: number;
  climb: number;
  sparkle: number;
  wet: number;
  /** The floor tiles it covers (never past a wall). */
  flood: FloodView;
  /** The wall faces at its edge it climbs: six corners a face, four floats a corner (x, y, z, side: 0 −x, 1 +x, 2 −y, 3 +y). */
  faces: Float32Array;
  // appended (surfaces: the rime round a sheet of ice)
  /** How much it keeps to its rim, 0..1 (absent: 0 — all over): its feathers round its outer third only, its heart left bare. */
  fringe?: number;
}

/**
 * A toxic cloud as the renderer draws it (render/gas.ts, glsl/gas.ts): a thin, lit volume over the ground it stands
 * on — its sim extent now (centre, radius, density: swelling, thinning over its last seconds), only where it floods.
 */
export interface GasView {
  x: number;
  y: number;
  radius: number;
  /** 0..1: how thick it is now (the sim's density by its age). */
  density: number;
  /** The ground under it (m), its own random (its lumps) and its age (s: its swirl). */
  ground: number;
  seed: number;
  age: number;
  /** Its colour (the albedo of its haze) and opacity (optical depth per m of full-density gas). */
  color: RGB;
  opacity: number;
  /** The tiles it fills (never past a wall); absent: its whole disc. */
  flood?: FloodView;
  // appended (the freeze grenade: its vapour is drawn as gas is)
  /** How high it reaches (m; absent: the gas's GAS_TOP), how fast it rolls outward from its heart (m/s at its rim; absent: 0) and how fast it turns round it (rad/s; absent: the gas's). */
  top?: number;
  roll?: number;
  swirl?: number;
}

/**
 * Something hot, for the thermal view (client/thermal-heat.ts; render/heat.ts draws it, glsl/post.ts thermalView reads
 * it): a disc at (x, y) of radius `r` m — or a capsule from (x, y) to (x2, y2), `r` m round the line — seen `z` m up,
 * `heat` hot at its core (on the view's scale: a living body ~0.7, a fire 1.3 and more; below 0 cooler than the world:
 * gas), easing to nothing at `r`. `body`: its heat shows on what is drawn there (a body, a gun, a hull: the scene's
 * coverage) with a faint halo round it; else on everything (the ground, a fire, a footprint).
 */
export interface HeatStamp {
  x: number;
  y: number;
  x2: number;
  y2: number;
  z: number;
  r: number;
  heat: number;
  body: boolean;
  /** Second endpoint's height (m; absent: `z`) and radius (m; absent: `r`), for 3D tapered body limbs. */
  z2?: number;
  r2?: number;
}

/**
 * A heat mark on the lying snow (client/snow-melt.ts): a disc at (x, y) of radius `r` m — or, where (x2, y2) is
 * elsewhere, a strip from (x, y) to (x2, y2), `r` m either side of the line — bare `melt` (1: bare now; more stays
 * bare that many regrowths less one before the snow comes back), less towards its edge (render/melt-layout.ts).
 */
export interface MeltStamp {
  x: number;
  y: number;
  x2: number;
  y2: number;
  r: number;
  melt: number;
}

/** The melt map's input for a frame (render/melt.ts, the scene's snow: glsl/weather-surface.ts). */
export interface MeltView {
  /** The regrowth clock: units of regrowth the snowfall has brought (render/melt-layout.ts). */
  clock: number;
  /** Anything melted since the map was last cleared: 0 skips reading it. */
  any: boolean;
  /** Wipe the map first (the snow is all gone: old patches must not show under a new fall). */
  clear: boolean;
  /** New heat this frame. */
  stamps: MeltStamp[];
  // appended (surfaces: frost and water stamped on the ground — client/frost-stamps.ts)
  /** The frost clock (render/melt-layout.ts `stepFrostClock`: a unit every FROST_FADE s of game time); absent: 0. */
  frostClock?: number;
  /** Frost or water lies on the map (a stamp laid a little while ago): the scene reads the map's second channel, under any sky. */
  frostAny?: boolean;
  /** This frame's frost: each a disc (or a strip) of ice `melt` whole at its middle (0..1), laid again every frame while it lasts. */
  frost?: MeltStamp[];
  /** This frame's water: each a disc `melt` deep at its middle (0..WATER_DEEP: damp, wet, standing), laid again every frame. */
  water?: MeltStamp[];
  /** Wipe the frost and water first (nothing has lain for a while: the frost clock starts again from 0). */
  frostWipe?: boolean;
}

/**
 * A portal's window (the portal gun, appended; render/portal-views.ts): a
 * half ellipse on the floor in front of this end, `reach` out and `wide`
 * either side, ringed by a swirling rim in its colour. A live window (`view`)
 * shows the view round the other end of a linked pair — rendered first into a
 * small target of its own (its camera over the other end's window, its fog of
 * war's eye where that end looks out, its own lights): what is `u` along and
 * `w` out from the other end shows `u` along and `w` out from this one. One
 * without (a lone portal, or past the frame's budget of live ones) swirls with
 * energy instead, as a live one does where its view does not show.
 */
export interface WindowView {
  view?: FrameView;
  /** This end: the centre of its opening on the face, and the face's outward normal (±1 on one axis). */
  x: number;
  y: number;
  nx: number;
  ny: number;
  /** The other end, the same way. */
  fromX: number;
  fromY: number;
  fromNx: number;
  fromNy: number;
  /** Its size (m). */
  reach: number;
  wide: number;
  /** Its rim's colour and the deep colour at its edge (HDR, linear). */
  rim: RGB;
  core: RGB;
  /** How far it has opened (0..1: a portal opens and closes over a moment) and how much of the view shows (0..1). */
  open: number;
  shows: number;
  /** Its swirl's own phase. */
  seed: number;
}

/** Tier 1 scriptable post-processing colour grade, screen effects, roll, and fog veil (render/custom-post.ts). */
export interface CustomPostView {
  saturation: number;
  contrast: number;
  brightness: number;
  exposure: number;
  tint: RGB;
  tintStrength: number;
  shadowTint: RGB;
  highlightTint: RGB;
  splitToneStrength: number;
  hueShift: number;
  sepia: number;
  invert: number;
  posterize: number;
  pixelate: number;
  scanlines: number;
  vignette: number;
  grain: number;
  chromaticAberration: number;
  blur: number;
  bloom: number;
  /** Camera roll in radians. */
  roll: number;
  fogColor: RGB;
  fogDensity: number;
}

/** Tier 1 scriptable atmosphere override applied to sky/weather/fog (client/systems/script-graphics.ts). */
export interface CustomAtmosphereView {
  fogColor?: RGB;
  fogDensity?: number;
  sunTint?: RGB;
  ambientTint?: RGB;
  heat?: number;
  windX?: number;
  windY?: number;
}

/** Tier 4 validated custom fragment shader pass descriptor (render/custom-post.ts). */
export interface CustomShaderView {
  readonly id: string;
  readonly uniforms: Readonly<Record<string, number | readonly number[]>>;
  readonly enabled: boolean;
}
