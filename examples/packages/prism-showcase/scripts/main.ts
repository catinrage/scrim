import {
  after,
  audio,
  bot,
  dice,
  every,
  graphics,
  input,
  log,
  match,
  math,
  models,
  on,
  player,
  players,
  tables,
  ui,
  vfx,
  world,
  type AtmosphereOverride,
  type Json,
  type Player,
  type PostOverride,
} from "scrim";

interface Landmark {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly color: string;
}

interface PlayerFxState {
  preset: string;
  shader: string | null;
  shaderPower: number;
  saturation: number;
  contrast: number;
  bloom: number;
  pixelate: number;
  scanlines: number;
  vignette: number;
  grain: number;
  chromaticAberration: number;
  hueShift: number;
  camZoom: number;
  camRoll: number;
  combo: number;
  casts: number;
}

const DEFAULT_FX: PlayerFxState = {
  preset: "cyberpunk",
  shader: null,
  shaderPower: 1.0,
  saturation: 1.32,
  contrast: 1.12,
  bloom: 1.65,
  pixelate: 0,
  scanlines: 0.06,
  vignette: 0.24,
  grain: 0.06,
  chromaticAberration: 0.14,
  hueShift: 0,
  camZoom: 1.0,
  camRoll: 0,
  combo: 0,
  casts: 0,
};

const PRESET_ORDER = [
  "cyberpunk",
  "noir",
  "shader:cel-noir",
  "shader:sonar-pulse",
  "shader:vhs-crt",
  "ps1",
  "acid",
  "sepia",
  "normal",
] as const;

const PRESET_CONFIGS: Record<string, { post: PostOverride | null; shader: string | null; state: Partial<PlayerFxState> }> = {
  normal: {
    post: null,
    shader: null,
    state: { saturation: 1, contrast: 1, bloom: 1, pixelate: 0, scanlines: 0, vignette: 0, grain: 0, chromaticAberration: 0, hueShift: 0, camZoom: 1, camRoll: 0 },
  },
  cyberpunk: {
    post: {
      saturation: 1.32,
      contrast: 1.12,
      bloom: 1.65,
      shadowTint: "#102848",
      highlightTint: "#ff3b9a",
      splitToneStrength: 0.24,
      vignette: 0.24,
      grain: 0.06,
      chromaticAberration: 0.14,
      scanlines: 0.06,
      transition: 0.45,
    },
    shader: null,
    state: { saturation: 1.32, contrast: 1.12, bloom: 1.65, pixelate: 0, scanlines: 0.06, vignette: 0.24, grain: 0.06, chromaticAberration: 0.14, hueShift: 0 },
  },
  noir: {
    post: {
      saturation: 0,
      contrast: 1.48,
      brightness: -0.04,
      exposure: 1.08,
      grain: 0.28,
      vignette: 0.54,
      bloom: 1.25,
      transition: 0.45,
    },
    shader: null,
    state: { saturation: 0, contrast: 1.48, bloom: 1.25, pixelate: 0, scanlines: 0, vignette: 0.54, grain: 0.28, chromaticAberration: 0, hueShift: 0 },
  },
  ps1: {
    post: {
      saturation: 1.1,
      contrast: 1.22,
      pixelate: 5,
      posterize: 10,
      scanlines: 0.35,
      grain: 0.16,
      vignette: 0.36,
      bloom: 1.15,
      transition: 0.3,
    },
    shader: null,
    state: { saturation: 1.1, contrast: 1.22, bloom: 1.15, pixelate: 5, scanlines: 0.35, vignette: 0.36, grain: 0.16, chromaticAberration: 0, hueShift: 0 },
  },
  acid: {
    post: {
      saturation: 2.1,
      contrast: 1.25,
      hueShift: 125,
      bloom: 2.1,
      chromaticAberration: 0.45,
      vignette: 0.25,
      transition: 0.45,
    },
    shader: null,
    state: { saturation: 2.1, contrast: 1.25, bloom: 2.1, pixelate: 0, scanlines: 0, vignette: 0.25, grain: 0, chromaticAberration: 0.45, hueShift: 125 },
  },
  sepia: {
    post: {
      sepia: 0.88,
      contrast: 1.18,
      grain: 0.32,
      vignette: 0.48,
      bloom: 0.9,
      transition: 0.45,
    },
    shader: null,
    state: { saturation: 0.3, contrast: 1.18, bloom: 0.9, pixelate: 0, scanlines: 0, vignette: 0.48, grain: 0.32, chromaticAberration: 0, hueShift: 0 },
  },
  "shader:cel-noir": {
    post: { contrast: 1.08, bloom: 1.4, transition: 0.35 },
    shader: "cel-noir",
    state: { saturation: 0, contrast: 1.08, bloom: 1.4, pixelate: 0, scanlines: 0, vignette: 0.2, grain: 0.05, chromaticAberration: 0, hueShift: 0 },
  },
  "shader:sonar-pulse": {
    post: { contrast: 1.06, bloom: 1.75, transition: 0.35 },
    shader: "sonar-pulse",
    state: { saturation: 0.85, contrast: 1.06, bloom: 1.75, pixelate: 0, scanlines: 0.1, vignette: 0.2, grain: 0.04, chromaticAberration: 0.08, hueShift: 0 },
  },
  "shader:vhs-crt": {
    post: { contrast: 1.12, bloom: 1.5, grain: 0.14, transition: 0.35 },
    shader: "vhs-crt",
    state: { saturation: 1.1, contrast: 1.12, bloom: 1.5, pixelate: 0, scanlines: 0.45, vignette: 0.38, grain: 0.14, chromaticAberration: 0.25, hueShift: 0 },
  },
};

const ATMO_PRESETS: Record<string, { hour: number; moon: number; atmo: AtmosphereOverride | null; label: string }> = {
  twilight: {
    hour: 21.5,
    moon: 0.72,
    atmo: { fogColor: "#0c1b36", fogDensity: 0.18, sunTint: "#ff5ea8", ambientTint: "#3ac8ff", windX: 5, windY: 2, transition: 0.7 },
    label: "Neon Twilight",
  },
  midnight: {
    hour: 0.5,
    moon: 0.45,
    atmo: { fogColor: "#09081a", fogDensity: 0.28, sunTint: "#6f4dff", ambientTint: "#28408a", windX: 8, windY: -3, transition: 0.7 },
    label: "Deep Midnight",
  },
  golden: {
    hour: 18.2,
    moon: 0.3,
    atmo: { fogColor: "#4d2718", fogDensity: 0.14, sunTint: "#ffb347", ambientTint: "#ff7e5f", heat: 0.45, windX: 4, windY: 1, transition: 0.7 },
    label: "Solar Sunset",
  },
  noon: {
    hour: 13.0,
    moon: 0.1,
    atmo: { fogColor: "#c8dce8", fogDensity: 0.04, sunTint: "#fff4d9", ambientTint: "#9bc9eb", heat: 0.6, windX: 2, windY: 0, transition: 0.7 },
    label: "High Noon",
  },
};

function findOpenPoint(targetX: number, targetY: number): { x: number; y: number } {
  const m = world.map();
  const cx = Math.min(m.width - 2, Math.max(1, Math.floor(targetX)));
  const cy = Math.min(m.height - 2, Math.max(1, Math.floor(targetY)));
  for (let r = 0; r <= 10; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (r > 0 && Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx < 2 || ty < 2 || tx >= m.width - 2 || ty >= m.height - 2) continue;
        const tile = world.tile(tx, ty);
        if (tile && !tile.solid) return { x: tx + 0.5, y: ty + 0.5 };
      }
    }
  }
  return { x: m.width * 0.5, y: m.height * 0.5 };
}

function buildLandmarks(): Landmark[] {
  const m = world.map();
  const specs: readonly [string, string, number, number, string][] = [
    ["core", "PRISM CORE", m.width * 0.5, m.height * 0.5, "#22e6ff"],
    ["north", "VOID PYLON N", m.width * 0.5, m.height * 0.26, "#ff2e93"],
    ["south", "SOLAR NODE S", m.width * 0.5, m.height * 0.74, "#ffb72b"],
    ["west", "AETHER GATE W", m.width * 0.25, m.height * 0.5, "#9b5cff"],
    ["east", "NEON SPIRE E", m.width * 0.75, m.height * 0.5, "#38f5b8"],
  ];
  return specs.map(([id, label, x, y, color]) => {
    const pt = findOpenPoint(x, y);
    return { id, label, x: pt.x, y: pt.y, color };
  });
}

const LANDMARKS = buildLandmarks();
const playerFx = new Map<number, PlayerFxState>();
let arenaMode = "neon-grid";
let atmoMode = "twilight";
let botOrderLabel = "Free Roam";
let userLightSeq = 0;
let userRuneSeq = 0;
const telemetryLog: { readonly id: number; readonly text: string; readonly color: string }[] = [];
let logSeq = 0;

function pushTelemetry(text: string, color = "#22e6ff"): void {
  logSeq++;
  telemetryLog.unshift({ id: logSeq, text, color });
  if (telemetryLog.length > 14) telemetryLog.length = 14;
  tables.set("showcase", "feed", telemetryLog as unknown as Json);
}

function getFx(who: Player): PlayerFxState {
  let st = playerFx.get(who.id);
  if (!st) {
    st = { ...DEFAULT_FX };
    playerFx.set(who.id, st);
  }
  return st;
}

function syncPlayerFx(who: Player): void {
  const st = getFx(who);
  tables.setFor(who, "player_fx", "state", { ...st } as unknown as Json);
}

function syncShowcaseTable(): void {
  const m = world.map();
  tables.set("showcase", "arena", {
    arenaMode,
    atmoMode,
    atmoLabel: ATMO_PRESETS[atmoMode]?.label ?? atmoMode,
    botOrder: botOrderLabel,
    mapWidth: m.width,
    mapHeight: m.height,
    customModels: models.list(),
    landmarks: LANDMARKS.map((l) => ({ id: l.id, label: l.label, x: l.x, y: l.y, color: l.color })),
  } as unknown as Json);
}

function applyPlayerPreset(who: Player, presetId: string): void {
  const cfg = PRESET_CONFIGS[presetId];
  if (!cfg) return;
  const st = getFx(who);
  st.preset = presetId;
  st.shader = cfg.shader;
  Object.assign(st, cfg.state);
  graphics.setPostFor(who, cfg.post);
  if (cfg.shader) {
    graphics.setShaderFor(who, cfg.shader, { uPower: st.shaderPower });
  } else {
    graphics.setShaderFor(who, null);
  }
  if (presetId === "normal") {
    st.camZoom = 1.0;
    st.camRoll = 0;
    graphics.setCameraFor(who, null);
  }
  syncPlayerFx(who);
}

function applyPlayerSliders(who: Player, data: Record<string, unknown>): void {
  const st = getFx(who);
  const num = (k: string, lo: number, hi: number, fallback: number): number => {
    const v = data[k];
    if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
    return Math.max(lo, Math.min(hi, v));
  };
  st.saturation = num("saturation", 0, 2.5, st.saturation);
  st.contrast = num("contrast", 0.3, 2.2, st.contrast);
  st.bloom = num("bloom", 0, 3.0, st.bloom);
  st.pixelate = num("pixelate", 0, 14, st.pixelate);
  st.scanlines = num("scanlines", 0, 1, st.scanlines);
  st.vignette = num("vignette", 0, 1, st.vignette);
  st.grain = num("grain", 0, 1, st.grain);
  st.chromaticAberration = num("chromaticAberration", 0, 1, st.chromaticAberration);
  st.hueShift = num("hueShift", -180, 180, st.hueShift);
  st.camZoom = num("camZoom", 0.55, 1.85, st.camZoom);
  st.camRoll = num("camRoll", -12, 12, st.camRoll);
  st.shaderPower = num("shaderPower", 0, 1.5, st.shaderPower);

  graphics.setPostFor(who, {
    saturation: st.saturation,
    contrast: st.contrast,
    bloom: st.bloom,
    pixelate: st.pixelate,
    scanlines: st.scanlines,
    vignette: st.vignette,
    grain: st.grain,
    chromaticAberration: st.chromaticAberration,
    hueShift: st.hueShift,
    transition: 0.12,
  });
  graphics.setCameraFor(who, {
    zoom: st.camZoom,
    roll: st.camRoll,
    transition: 0.15,
  });
  if (st.shader) {
    graphics.setUniform("uPower", st.shaderPower, who);
  }
  syncPlayerFx(who);
}

function buildArenaShow(mode: string): void {
  arenaMode = mode;
  vfx.clear();
  if (mode === "clear" || mode === "blackout") {
    if (mode === "blackout") {
      match.setTimeOfDay(0.2, 0.08);
      graphics.setAtmosphere({ fogColor: "#04050c", fogDensity: 0.42, sunTint: "#101830", ambientTint: "#121a30", transition: 0.6 });
    }
    syncShowcaseTable();
    pushTelemetry(`Arena set to ${mode.toUpperCase()}`, "#9b5cff");
    return;
  }

  const core = LANDMARKS[0]!;
  const isStorm = mode === "ritual-storm";

  // Persistent pulsing 3D dynamic lights across Dust Yard
  for (let i = 0; i < LANDMARKS.length; i++) {
    const lm = LANDMARKS[i]!;
    vfx.addLight(`lm_${lm.id}`, {
      x: lm.x,
      y: lm.y,
      z: i === 0 ? 2.8 : 2.1,
      color: lm.color,
      radius: i === 0 ? 15 : 12,
      intensity: isStorm ? 6.5 : 4.8,
      flicker: isStorm ? 0.35 : 0.12,
      pulseSpeed: isStorm ? 4.5 + i : 1.4 + i * 0.35,
    });
    vfx.addDecal(`rune_${lm.id}`, {
      x: lm.x,
      y: lm.y,
      style: i === 0 ? "rune" : "ring",
      radius: i === 0 ? 3.8 : 2.4,
      color: lm.color,
      angle: i * 0.75,
    });
  }

  // Crackling overhead 3D beams linking the courtyard core to perimeter pylons
  for (let i = 1; i < LANDMARKS.length; i++) {
    const lm = LANDMARKS[i]!;
    vfx.addBeam(`tether_${lm.id}`, {
      x: core.x,
      y: core.y,
      z: 2.8,
      tx: lm.x,
      ty: lm.y,
      tz: 2.1,
      width: isStorm ? 0.28 : 0.16,
      color: lm.color,
      glow: isStorm ? 5.2 : 3.4,
      jitter: isStorm ? 0.42 : 0.16,
    });
  }

  syncShowcaseTable();
  pushTelemetry(`Dust Yard Arena: ${isStorm ? "RITUAL STORM" : "NEON GRID"} online`, "#22e6ff");
}

function applyAtmospherePreset(key: string): void {
  const preset = ATMO_PRESETS[key];
  if (!preset) return;
  atmoMode = key;
  match.setTimeOfDay(preset.hour, preset.moon);
  graphics.setAtmosphere(preset.atmo);
  syncShowcaseTable();
  pushTelemetry(`Atmosphere -> ${preset.label}`, "#ffb72b");
}

function castShowcaseVfx(who: Player, recipeId: string): void {
  if (!who.alive) return;
  const st = getFx(who);
  st.casts++;
  const ax = math.cos(who.aim);
  const ay = math.sin(who.aim);
  const tx = who.x + ax * 10;
  const ty = who.y + ay * 10;

  if (recipeId === "orbital-beam") {
    vfx.emit("orbital-beam", { x: tx, y: ty, z: 12, tx, ty, tz: 0.1, scale: 1.15 });
    audio.play("meteor", { x: tx, y: ty });
    graphics.shake(0.85, 0.45, who);
    graphics.flash("#ffb72b", 0.35, 0.3, who);
    ui.broadcast("vfx_fired", { id: recipeId, x: tx, y: ty, color: "#ffb72b", by: who.name });
    pushTelemetry(`${who.name} called ORBITAL BEAM`, "#ffb72b");
  } else if (recipeId === "void-lightning") {
    vfx.emit("void-lightning", { x: who.x, y: who.y, z: 1.2, tx, ty, tz: 0.8, scale: 1.1 });
    audio.play("thunder", { x: tx, y: ty });
    graphics.shake(0.55, 0.3, who);
    graphics.flash("#9b5cff", 0.28, 0.22, who);
    ui.broadcast("vfx_fired", { id: recipeId, x: tx, y: ty, color: "#9b5cff", by: who.name });
    pushTelemetry(`${who.name} cast VOID LIGHTNING`, "#9b5cff");
  } else if (recipeId === "cyber-ring") {
    vfx.emit("cyber-ring", { x: who.x, y: who.y, z: 0.5, scale: 1.25 });
    audio.play("field", { x: who.x, y: who.y });
    graphics.flash("#38f5b8", 0.2, 0.22, who);
    ui.broadcast("vfx_fired", { id: recipeId, x: who.x, y: who.y, color: "#38f5b8", by: who.name });
    pushTelemetry(`${who.name} deployed CYBER RING`, "#38f5b8");
  } else {
    vfx.emit("prism-nova", { x: who.x, y: who.y, z: 0.8, scale: 1.15 });
    audio.play("warp", { x: who.x, y: who.y });
    graphics.shake(0.65, 0.35, who);
    graphics.flash("#22e6ff", 0.3, 0.25, who);
    ui.broadcast("vfx_fired", { id: "prism-nova", x: who.x, y: who.y, color: "#22e6ff", by: who.name });
    pushTelemetry(`${who.name} detonated PRISM NOVA`, "#22e6ff");
  }
  syncPlayerFx(who);
}

function equipShowcaseWeapon(who: Player, itemId: string): void {
  if (!who.alive) return;
  if (itemId === "all") {
    who.give("solar-cannon");
    who.give("void-railgun");
    who.give("prism-katana");
    vfx.emit("cyber-ring", { x: who.x, y: who.y, z: 0.5, scale: 0.9 });
    audio.play("pickup", { x: who.x, y: who.y, to: who.id });
    pushTelemetry(`${who.name} equipped FULL 3D SDF ARSENAL`, "#38f5b8");
    return;
  }
  if (itemId === "prism-katana" || itemId === "void-railgun" || itemId === "solar-cannon") {
    who.give(itemId);
    vfx.emit("cyber-ring", { x: who.x, y: who.y, z: 0.5, scale: 0.75 });
    audio.play("pickup", { x: who.x, y: who.y, to: who.id });
    pushTelemetry(`${who.name} equipped 3D SDF "${itemId}"`, "#22e6ff");
  }
}

function commandAlliedBots(who: Player, order: string): void {
  const allies = players.ofTeam(who.team).filter((p) => p.isBot && p.alive);
  const core = LANDMARKS[0]!;
  if (order === "follow") {
    for (const b of allies) bot.follow(b.id, who.id, 3.2);
    botOrderLabel = `Escort ${who.name}`;
  } else if (order === "rush") {
    for (const b of allies) bot.moveTo(b.id, core.x, core.y, { sprint: true });
    botOrderLabel = "Rush Prism Core";
  } else if (order === "hold") {
    for (const b of allies) bot.hold(b.id, who.x, who.y, who.aim);
    botOrderLabel = "Hold Perimeter";
  } else {
    for (const b of allies) bot.clearOrder(b.id);
    botOrderLabel = "Free Roam";
  }
  syncShowcaseTable();
  pushTelemetry(`Squad Order -> ${botOrderLabel} (${allies.length} bots)`, "#38f5b8");
}

// Runtime VFX recipe defined dynamically from script (proving vfx.define alongside data/vfx.json!)
vfx.define("script-spark-burst", {
  layers: [
    {
      kind: "particles",
      count: 28,
      shape: "spark",
      speed: [3, 10],
      gravity: 5,
      drag: 2.5,
      life: [0.22, 0.58],
      sizeStart: 0.14,
      sizeEnd: 0.02,
      colorStart: "#ff2e93",
      colorEnd: "#22e6ff",
      emissive: 4.5,
      z: 1.0,
    },
    { kind: "light", color: "#ff2e93", radius: 8, intensity: 4.2, duration: 0.3, z: 1.2 },
  ],
});

// Boot the Dust Yard spectacle immediately
applyAtmospherePreset("twilight");
buildArenaShow("neon-grid");
graphics.setPost(PRESET_CONFIGS.cyberpunk!.post);
pushTelemetry("PRISM Showcase initialized on Dust Yard", "#22e6ff");
log("PRISM Showcase ready — custom 3D models:", models.list().join(", "));

// Periodic courtyard ambient pulse so Dust Yard always feels alive
every(5.5, () => {
  if (arenaMode !== "neon-grid" && arenaMode !== "ritual-storm") return;
  const pick = dice.pick(LANDMARKS);
  if (!pick) return;
  vfx.emit("cyber-ring", { x: pick.x, y: pick.y, z: 0.5, scale: 0.85, color: pick.color });
  ui.broadcast("vfx_fired", { id: "ambient", x: pick.x, y: pick.y, color: pick.color, by: pick.label });
});

function armPlayerShowcase(live: Player): void {
  if (!live.alive) return;
  if (!live.isBot) {
    live.strip();
    live.give("solar-cannon");
    live.give("void-railgun");
    live.give("prism-katana");
    const st = getFx(live);
    applyPlayerPreset(live, st.preset);
    vfx.emit("cyber-ring", { x: live.x, y: live.y, z: 0.5, scale: 0.9 });
  } else {
    live.strip();
    live.give(dice.chance(0.5) ? "solar-cannon" : "void-railgun");
    live.give("prism-katana");
  }
}

// Equip players who already spawned at tick 0 before this script finished loading
after(0.25, () => {
  for (const p of players.alive()) armPlayerShowcase(p);
});

on("spawn", (e) => {
  after(0.15, () => {
    const live = player(e.soldierId);
    if (live && live.alive) armPlayerShowcase(live);
  });
});

on("hit", (e) => {
  if (e.attackerId < 0 || e.attackerId === e.targetId) return;
  const attacker = player(e.attackerId);
  if (!attacker) return;
  const dmg = Math.max(1, Math.round(e.damage + e.armourDamage));
  if (!attacker.isBot) {
    ui.send(attacker, "hit_pop", {
      x: e.x,
      y: e.y,
      dmg,
      headshot: e.headshot === true,
      color: e.headshot ? "#ffb72b" : "#22e6ff",
    });
  }
  if (e.headshot) {
    vfx.emit("script-spark-burst", { x: e.x, y: e.y, z: 1.1, scale: 0.9 });
  }
});

on("death", (e) => {
  if (e.victimKind !== "soldier" || e.switched) return;
  const victim = player(e.victimId);
  const killer = e.killerId >= 0 ? player(e.killerId) : null;
  if (victim) {
    vfx.emit("prism-nova", { x: victim.x, y: victim.y, z: 0.8, scale: 0.8 });
    ui.broadcast("vfx_fired", { id: "kill", x: victim.x, y: victim.y, color: "#ff2e93", by: killer?.name ?? "World" });
  }
  if (killer && killer.id !== e.victimId) {
    const st = getFx(killer);
    st.combo++;
    if (!killer.isBot) {
      graphics.shake(0.4, 0.22, killer);
      graphics.flash("#22e6ff", 0.22, 0.2, killer);
      syncPlayerFx(killer);
    }
    ui.broadcast("kill_banner", {
      killer: killer.name,
      victim: victim?.name ?? "Target",
      headshot: e.headshot === true,
      combo: st.combo,
    });
    pushTelemetry(`${killer.name} eliminated ${victim?.name ?? "Target"}${e.headshot ? " [HEADSHOT]" : ""}`, "#ff2e93");
  }
});

// Surface UI -> Server authoritative handlers
ui.on("preset", (who, payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
  const id = String((payload as Record<string, unknown>).id ?? "");
  if (id in PRESET_CONFIGS) {
    applyPlayerPreset(who, id);
    pushTelemetry(`${who.name} switched vision -> ${id}`, "#22e6ff");
  }
});

ui.on("sliders", (who, payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
  applyPlayerSliders(who, payload as Record<string, unknown>);
});

ui.on("atmo", (_who, payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
  const id = String((payload as Record<string, unknown>).id ?? "");
  applyAtmospherePreset(id);
});

ui.on("vfx", (who, payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
  const id = String((payload as Record<string, unknown>).id ?? "prism-nova");
  castShowcaseVfx(who, id);
});

ui.on("arena", (_who, payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
  const mode = String((payload as Record<string, unknown>).mode ?? "neon-grid");
  buildArenaShow(mode);
});

ui.on("drop_light", (who, payload) => {
  if (!who.alive) return;
  const rec = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const color = typeof rec.color === "string" && /^#[0-9a-fA-F]{6}$/.test(rec.color) ? rec.color : "#22e6ff";
  userLightSeq = (userLightSeq % 8) + 1;
  vfx.addLight(`user_l_${userLightSeq}`, {
    x: who.x,
    y: who.y,
    z: 2.0,
    color,
    radius: 13,
    intensity: 5.8,
    flicker: 0.16,
    pulseSpeed: 2.4,
  });
  vfx.emit("cyber-ring", { x: who.x, y: who.y, z: 0.4, scale: 0.7, color });
  pushTelemetry(`${who.name} dropped 3D light (${color})`, color);
});

ui.on("drop_rune", (who, payload) => {
  if (!who.alive) return;
  const rec = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const color = typeof rec.color === "string" && /^#[0-9a-fA-F]{6}$/.test(rec.color) ? rec.color : "#ff2e93";
  userRuneSeq = (userRuneSeq % 12) + 1;
  vfx.addDecal(`user_r_${userRuneSeq}`, {
    x: who.x,
    y: who.y,
    style: "rune",
    radius: 3.2,
    color,
    angle: who.aim,
  });
  vfx.emit("script-spark-burst", { x: who.x, y: who.y, z: 0.6, color });
  pushTelemetry(`${who.name} inscribed ground rune`, color);
});

ui.on("equip", (who, payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
  equipShowcaseWeapon(who, String((payload as Record<string, unknown>).id ?? ""));
});

ui.on("bots", (who, payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
  commandAlliedBots(who, String((payload as Record<string, unknown>).order ?? "free"));
});

ui.on("juice", (who, payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
  const kind = String((payload as Record<string, unknown>).kind ?? "");
  if (kind === "shake") graphics.shake(1.1, 0.55, who);
  else if (kind === "flash") graphics.flash("#22e6ff", 0.55, 0.35, who);
});

// Quick bindable gameplay hotkeys (work even with Director Deck closed; KeyV avoids G = Drop Weapon!)
input.registerAction("prism_nova", { label: "Cast Prism Nova", defaultKey: "KeyV", cooldown: 0.6, listed: false }, (who) => {
  castShowcaseVfx(who, "prism-nova");
});

input.registerAction("cycle_vision", { label: "Cycle Visual Mode", defaultKey: "KeyH", cooldown: 0.3, listed: false }, (who) => {
  const st = getFx(who);
  const idx = PRESET_ORDER.indexOf(st.preset as (typeof PRESET_ORDER)[number]);
  const next = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length]!;
  applyPlayerPreset(who, next);
  who.centerPrint("VISION: " + next.toUpperCase());
});
