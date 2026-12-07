
interface LandmarkData {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly color: string;
}

interface ArenaState {
  readonly arenaMode?: string;
  readonly atmoMode?: string;
  readonly atmoLabel?: string;
  readonly botOrder?: string;
  readonly mapWidth?: number;
  readonly mapHeight?: number;
  readonly customModels?: readonly string[];
  readonly landmarks?: readonly LandmarkData[];
}

interface FeedEntry {
  readonly id: number;
  readonly text: string;
  readonly color: string;
}

interface PlayerFxState {
  preset?: string;
  shader?: string | null;
  shaderPower?: number;
  saturation?: number;
  contrast?: number;
  bloom?: number;
  pixelate?: number;
  scanlines?: number;
  vignette?: number;
  grain?: number;
  chromaticAberration?: number;
  hueShift?: number;
  camZoom?: number;
  camRoll?: number;
  combo?: number;
  casts?: number;
}

interface FloatingDamage {
  readonly x: number;
  readonly y: number;
  readonly dmg: number;
  readonly headshot: boolean;
  readonly color: string;
  readonly born: number;
}

interface RadarRipple {
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly born: number;
}

interface SliderDef {
  readonly key: keyof PlayerFxState;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit?: string;
}

const SLIDERS: readonly SliderDef[] = [
  { key: "saturation", label: "Saturation (0 = Grayscale)", min: 0, max: 2.4, step: 0.05 },
  { key: "contrast", label: "Contrast", min: 0.5, max: 2.0, step: 0.05 },
  { key: "bloom", label: "HDR Bloom", min: 0, max: 2.8, step: 0.05 },
  { key: "pixelate", label: "PS1 Pixelate", min: 0, max: 12, step: 1, unit: "px" },
  { key: "scanlines", label: "CRT Scanlines", min: 0, max: 1, step: 0.05 },
  { key: "vignette", label: "Vignette", min: 0, max: 1, step: 0.05 },
  { key: "grain", label: "Film Grain", min: 0, max: 0.8, step: 0.04 },
  { key: "chromaticAberration", label: "Chromatic Aberration", min: 0, max: 0.9, step: 0.04 },
  { key: "hueShift", label: "Hue Shift", min: -180, max: 180, step: 5, unit: "°" },
  { key: "camZoom", label: "Camera Zoom", min: 0.65, max: 1.65, step: 0.05, unit: "×" },
  { key: "camRoll", label: "Camera Roll", min: -10, max: 10, step: 0.5, unit: "°" },
  { key: "shaderPower", label: "GLSL Shader Strength", min: 0, max: 1.5, step: 0.05 },
];

const PRESET_CYCLE = [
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

let arenaState: ArenaState = { mapWidth: 64, mapHeight: 48, landmarks: [] };
let feedEntries: readonly FeedEntry[] = [];
let fxState: PlayerFxState = {
  preset: "cyberpunk",
  saturation: 1.32,
  contrast: 1.12,
  bloom: 1.65,
  pixelate: 0,
  scanlines: 0.06,
  vignette: 0.24,
  grain: 0.06,
  chromaticAberration: 0.14,
  hueShift: 0,
  camZoom: 1,
  camRoll: 0,
  shaderPower: 1,
  combo: 0,
  casts: 0,
};

let activeColor = "#22e6ff";
let cursorLocked = false;
let sliderSendTimer = 0;
let calloutHideTimer = 0;
const floatingDamages: FloatingDamage[] = [];
const radarRipples: RadarRipple[] = [];
const frameTimes: number[] = [];
let lastRaf = performance.now();

// DOM references
const worldLayer = document.getElementById("world-layer")!;
const brandIcon = document.getElementById("brand-icon") as HTMLImageElement;
const arenaMeta = document.getElementById("arena-meta")!;
const scoreA = document.getElementById("score-a")!;
const scoreB = document.getElementById("score-b")!;
const matchClock = document.getElementById("match-clock")!;
const visionBadge = document.getElementById("vision-badge")!;
const calloutBanner = document.getElementById("callout-banner")!;
const calloutKicker = document.getElementById("callout-kicker")!;
const calloutMain = document.getElementById("callout-main")!;
const radarCoords = document.getElementById("radar-coords")!;
const radarBots = document.getElementById("radar-bots")!;
const hpVal = document.getElementById("hp-val")!;
const hpBar = document.getElementById("hp-bar")!;
const arBar = document.getElementById("ar-bar")!;
const heldName = document.getElementById("held-name")!;
const ammoVal = document.getElementById("ammo-val")!;
const comboPill = document.getElementById("combo-pill")!;
const kdVal = document.getElementById("kd-val")!;
const castsVal = document.getElementById("casts-val")!;
const deck = document.getElementById("director-deck")!;
const toggleDeckBtn = document.getElementById("btn-toggle-deck")!;
const closeDeckBtn = document.getElementById("btn-close-deck")!;
const focusLockBtn = document.getElementById("btn-focus-lock")!;
const sliderList = document.getElementById("slider-list")!;
const feedBox = document.getElementById("feed-box")!;
const rosterBox = document.getElementById("roster-box")!;
const syncTableJson = document.getElementById("synctable-json")!;
const radarCanvas = document.getElementById("radar-canvas") as HTMLCanvasElement;
const radarCtx = radarCanvas.getContext("2d")!;
const sparkCanvas = document.getElementById("sparkline") as HTMLCanvasElement;
const sparkCtx = sparkCanvas.getContext("2d")!;

// Resolve sandboxed blob: SVG icon via ScrimUI.assetUrl
function syncBrandAsset(): void {
  const url = ScrimUI.assetUrl("icons/prism.svg");
  if (url && brandIcon.src !== url) brandIcon.src = url;
}

function showCallout(kicker: string, text: string): void {
  calloutKicker.textContent = kicker;
  calloutMain.textContent = text;
  calloutBanner.classList.remove("hidden");
  if (calloutHideTimer) window.clearTimeout(calloutHideTimer);
  calloutHideTimer = window.setTimeout(() => {
    calloutBanner.classList.add("hidden");
  }, 2400);
}

// Build live sliders dynamically
const sliderInputs = new Map<string, { input: HTMLInputElement; val: HTMLElement; def: SliderDef }>();
for (const def of SLIDERS) {
  const row = document.createElement("div");
  row.className = "sl-row";
  const top = document.createElement("div");
  top.className = "sl-top";
  const lbl = document.createElement("span");
  lbl.textContent = def.label;
  const val = document.createElement("span");
  val.className = "sl-val";
  top.append(lbl, val);

  const input = document.createElement("input");
  input.type = "range";
  input.min = String(def.min);
  input.max = String(def.max);
  input.step = String(def.step);
  const initVal = Number(fxState[def.key] ?? def.min);
  input.value = String(initVal);
  val.textContent = `${initVal.toFixed(def.step < 1 ? 2 : 0)}${def.unit ?? ""}`;

  input.addEventListener("input", () => {
    const num = Number(input.value);
    (fxState as Record<string, unknown>)[def.key] = num;
    val.textContent = `${num.toFixed(def.step < 1 ? 2 : 0)}${def.unit ?? ""}`;
    scheduleSliderSync();
  });

  row.append(top, input);
  sliderList.append(row);
  sliderInputs.set(def.key, { input, val, def });
}

function syncSliderDom(): void {
  for (const [key, entry] of sliderInputs) {
    const raw = (fxState as Record<string, unknown>)[key];
    if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
    entry.input.value = String(raw);
    entry.val.textContent = `${raw.toFixed(entry.def.step < 1 ? 2 : 0)}${entry.def.unit ?? ""}`;
  }
}

function scheduleSliderSync(): void {
  if (sliderSendTimer) return;
  sliderSendTimer = window.setTimeout(() => {
    sliderSendTimer = 0;
    ScrimUI.send("sliders", {
      saturation: fxState.saturation ?? 1,
      contrast: fxState.contrast ?? 1,
      bloom: fxState.bloom ?? 1,
      pixelate: fxState.pixelate ?? 0,
      scanlines: fxState.scanlines ?? 0,
      vignette: fxState.vignette ?? 0,
      grain: fxState.grain ?? 0,
      chromaticAberration: fxState.chromaticAberration ?? 0,
      hueShift: fxState.hueShift ?? 0,
      camZoom: fxState.camZoom ?? 1,
      camRoll: fxState.camRoll ?? 0,
      shaderPower: fxState.shaderPower ?? 1,
    });
  }, 55);
}

// Deck collapse & cursor capture toggle
function setDeckOpen(open: boolean): void {
  deck.classList.toggle("collapsed", !open);
  toggleDeckBtn.classList.toggle("active", open);
  if (!open && cursorLocked) {
    cursorLocked = false;
    focusLockBtn.classList.remove("locked");
    focusLockBtn.textContent = "CURSOR: AUTO";
    ScrimUI.setInteractive(false);
  }
}

toggleDeckBtn.addEventListener("click", () => setDeckOpen(deck.classList.contains("collapsed")));
closeDeckBtn.addEventListener("click", () => setDeckOpen(false));
focusLockBtn.addEventListener("click", () => {
  cursorLocked = !cursorLocked;
  focusLockBtn.classList.toggle("locked", cursorLocked);
  focusLockBtn.textContent = cursorLocked ? "CURSOR: LOCKED" : "CURSOR: AUTO";
  ScrimUI.setInteractive(cursorLocked);
});

// Tabs
document.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll<HTMLElement>(".tab-pane").forEach((p) => p.classList.toggle("active", p.dataset.pane === tab));
  });
});

// Presets, atmosphere, VFX, arena, armory, bots, swatches
document.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const id = btn.dataset.preset!;
    ScrimUI.send("preset", { id });
    showCallout("VISION MODE", id.replace("shader:", "GLSL // ").toUpperCase());
  });
});

document.querySelectorAll<HTMLButtonElement>("[data-atmo]").forEach((btn) => {
  btn.addEventListener("click", () => ScrimUI.send("atmo", { id: btn.dataset.atmo! }));
});

document.querySelectorAll<HTMLButtonElement>("[data-vfx]").forEach((btn) => {
  btn.addEventListener("click", () => ScrimUI.send("vfx", { id: btn.dataset.vfx! }));
});

document.querySelectorAll<HTMLButtonElement>("[data-arena]").forEach((btn) => {
  btn.addEventListener("click", () => ScrimUI.send("arena", { mode: btn.dataset.arena! }));
});

document.querySelectorAll<HTMLButtonElement>("[data-equip]").forEach((btn) => {
  btn.addEventListener("click", () => ScrimUI.send("equip", { id: btn.dataset.equip! }));
});

document.querySelectorAll<HTMLButtonElement>("[data-bots]").forEach((btn) => {
  btn.addEventListener("click", () => ScrimUI.send("bots", { order: btn.dataset.bots! }));
});

document.querySelectorAll<HTMLButtonElement>("[data-juice]").forEach((btn) => {
  btn.addEventListener("click", () => ScrimUI.send("juice", { kind: btn.dataset.juice! }));
});

document.querySelectorAll<HTMLButtonElement>(".swatch").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeColor = btn.dataset.color ?? "#22e6ff";
    document.querySelectorAll(".swatch").forEach((s) => s.classList.toggle("active", s === btn));
  });
});

document.getElementById("btn-drop-light")!.addEventListener("click", () => ScrimUI.send("drop_light", { color: activeColor }));
document.getElementById("q-drop-light")!.addEventListener("click", () => ScrimUI.send("drop_light", { color: activeColor }));
document.getElementById("btn-drop-rune")!.addEventListener("click", () => ScrimUI.send("drop_rune", { color: activeColor }));
document.getElementById("q-cycle-vision")!.addEventListener("click", () => {
  const cur = fxState.preset ?? "cyberpunk";
  const idx = PRESET_CYCLE.indexOf(cur as (typeof PRESET_CYCLE)[number]);
  const next = PRESET_CYCLE[(idx + 1) % PRESET_CYCLE.length]!;
  ScrimUI.send("preset", { id: next });
  showCallout("VISION MODE", next.replace("shader:", "GLSL // ").toUpperCase());
});

// Sync Tables subscriptions
function renderFeedAndTables(): void {
  feedBox.innerHTML = "";
  for (const item of feedEntries) {
    const div = document.createElement("div");
    div.className = "feed-item";
    div.style.setProperty("--fc", item.color || "#22e6ff");
    div.textContent = item.text;
    feedBox.append(div);
  }
  syncTableJson.textContent = JSON.stringify({ showcase: arenaState, player_fx: fxState }, null, 2);
}

ScrimUI.tables.subscribe("showcase", (_t, data) => {
  if (data.arena && typeof data.arena === "object" && !Array.isArray(data.arena)) {
    arenaState = data.arena as unknown as ArenaState;
    arenaMeta.textContent = `DUST YARD · ${(arenaState.atmoLabel ?? "NEON TWILIGHT").toUpperCase()}`;
    radarBots.textContent = `BOTS: ${(arenaState.botOrder ?? "FREE ROAM").toUpperCase()}`;
    document.querySelectorAll<HTMLButtonElement>("[data-atmo]").forEach((b) => b.classList.toggle("active", b.dataset.atmo === arenaState.atmoMode));
    document.querySelectorAll<HTMLButtonElement>("[data-arena]").forEach((b) => b.classList.toggle("active", b.dataset.arena === arenaState.arenaMode));
  }
  if (Array.isArray(data.feed)) {
    feedEntries = data.feed as unknown as FeedEntry[];
  }
  renderFeedAndTables();
});

ScrimUI.tables.subscribe("player_fx", (_t, data) => {
  if (data.state && typeof data.state === "object" && !Array.isArray(data.state)) {
    fxState = data.state as unknown as PlayerFxState;
    const preset = fxState.preset ?? "cyberpunk";
    visionBadge.textContent = preset.replace("shader:", "GLSL · ").toUpperCase();
    comboPill.textContent = `COMBO ×${fxState.combo ?? 0}`;
    castsVal.textContent = String(fxState.casts ?? 0);
    document.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((b) => b.classList.toggle("active", b.dataset.preset === preset));
    syncSliderDom();
    renderFeedAndTables();
  }
});

// Server -> Client typed events
ScrimUI.on<{ x: number; y: number; dmg: number; headshot: boolean; color: string }>("hit_pop", (p) => {
  if (!p || typeof p.x !== "number" || typeof p.y !== "number") return;
  floatingDamages.push({ x: p.x, y: p.y, dmg: p.dmg ?? 1, headshot: p.headshot === true, color: p.color || "#22e6ff", born: performance.now() });
  if (floatingDamages.length > 24) floatingDamages.shift();
});

ScrimUI.on<{ id: string; x: number; y: number; color: string; by: string }>("vfx_fired", (p) => {
  if (!p || typeof p.x !== "number" || typeof p.y !== "number") return;
  radarRipples.push({ x: p.x, y: p.y, color: p.color || "#22e6ff", born: performance.now() });
  if (radarRipples.length > 18) radarRipples.shift();
});

ScrimUI.on<{ killer: string; victim: string; headshot: boolean; combo: number }>("kill_banner", (p) => {
  if (!p) return;
  showCallout(p.headshot ? `HEADSHOT · COMBO ×${p.combo}` : `ELIMINATION · COMBO ×${p.combo}`, `${p.killer}  ▶  ${p.victim}`);
});

// Format clock mm:ss
function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

// 60fps Canvas2D Tactical Radar + Sparkline + 3D World-Space Projections
let lastRosterDom = 0;

function drawRadar(now: number): void {
  const w = radarCanvas.width;
  const h = radarCanvas.height;
  const mw = arenaState.mapWidth || 64;
  const mh = arenaState.mapHeight || 48;
  const sx = w / mw;
  const sy = h / mh;

  radarCtx.clearRect(0, 0, w, h);

  // Tactical grid
  radarCtx.strokeStyle = "rgba(34, 230, 255, 0.11)";
  radarCtx.lineWidth = 1;
  for (let gx = 8; gx < mw; gx += 8) {
    radarCtx.beginPath();
    radarCtx.moveTo(gx * sx, 0);
    radarCtx.lineTo(gx * sx, h);
    radarCtx.stroke();
  }
  for (let gy = 8; gy < mh; gy += 8) {
    radarCtx.beginPath();
    radarCtx.moveTo(0, gy * sy);
    radarCtx.lineTo(w, gy * sy);
    radarCtx.stroke();
  }

  // Rotating radar sweep
  const angle = (now * 0.0014) % (Math.PI * 2);
  const cx = w * 0.5;
  const cy = h * 0.5;
  radarCtx.save();
  radarCtx.translate(cx, cy);
  radarCtx.rotate(angle);
  const grad = radarCtx.createLinearGradient(0, 0, 95, 0);
  grad.addColorStop(0, "rgba(34, 230, 255, 0.25)");
  grad.addColorStop(1, "rgba(34, 230, 255, 0)");
  radarCtx.fillStyle = grad;
  radarCtx.beginPath();
  radarCtx.moveTo(0, 0);
  radarCtx.arc(0, 0, 125, -0.28, 0.28);
  radarCtx.closePath();
  radarCtx.fill();
  radarCtx.restore();

  // Landmarks & tethers
  const lms = arenaState.landmarks ?? [];
  if (lms.length > 1) {
    const core = lms[0]!;
    radarCtx.strokeStyle = "rgba(155, 92, 255, 0.35)";
    radarCtx.lineWidth = 1;
    for (let i = 1; i < lms.length; i++) {
      const lm = lms[i]!;
      radarCtx.beginPath();
      radarCtx.moveTo(core.x * sx, core.y * sy);
      radarCtx.lineTo(lm.x * sx, lm.y * sy);
      radarCtx.stroke();
    }
  }
  for (const lm of lms) {
    radarCtx.strokeStyle = lm.color;
    radarCtx.lineWidth = 1.5;
    radarCtx.beginPath();
    radarCtx.arc(lm.x * sx, lm.y * sy, 4.5, 0, Math.PI * 2);
    radarCtx.stroke();
  }

  // Live VFX impact ripples
  for (let i = radarRipples.length - 1; i >= 0; i--) {
    const rp = radarRipples[i]!;
    const age = (now - rp.born) / 1400;
    if (age >= 1) {
      radarRipples.splice(i, 1);
      continue;
    }
    radarCtx.strokeStyle = rp.color;
    radarCtx.globalAlpha = 1 - age;
    radarCtx.lineWidth = 2;
    radarCtx.beginPath();
    radarCtx.arc(rp.x * sx, rp.y * sy, 4 + age * 28, 0, Math.PI * 2);
    radarCtx.stroke();
    radarCtx.globalAlpha = 1;
  }

  // Fog-of-war-safe roster contacts
  const self = ScrimUI.self();
  const roster = ScrimUI.roster();
  for (const p of roster) {
    if (!p.alive || typeof p.x !== "number" || typeof p.y !== "number") continue;
    const isMe = self && p.id === self.id;
    const isAlly = self ? p.team === self.team : p.team === 0;
    radarCtx.fillStyle = isMe ? "#38f5b8" : isAlly ? "#22e6ff" : "#ff2e93";
    radarCtx.beginPath();
    radarCtx.arc(p.x * sx, p.y * sy, isMe ? 4.2 : 3.0, 0, Math.PI * 2);
    radarCtx.fill();
  }

  // Self facing cone
  if (self && self.alive) {
    radarCtx.strokeStyle = "rgba(56, 245, 184, 0.7)";
    radarCtx.lineWidth = 1.5;
    radarCtx.beginPath();
    radarCtx.moveTo(self.x * sx, self.y * sy);
    radarCtx.lineTo(self.x * sx + Math.cos(self.angle) * 14, self.y * sy + Math.sin(self.angle) * 14);
    radarCtx.stroke();
  }

  // Bottom energy waveform equalizer
  const bars = 26;
  const bw = (w - 12) / bars;
  for (let i = 0; i < bars; i++) {
    const amp = 0.25 + 0.75 * Math.abs(Math.sin(now * 0.004 + i * 0.45) * Math.cos(now * 0.002 + i * 0.2));
    const bh = 3 + amp * 12;
    radarCtx.fillStyle = i % 2 === 0 ? "rgba(34, 230, 255, 0.45)" : "rgba(255, 46, 147, 0.4)";
    radarCtx.fillRect(6 + i * bw, h - bh - 2, bw - 2, bh);
  }
}

function drawSparkline(dt: number): void {
  const fps = dt > 0 ? Math.min(240, 1000 / dt) : 60;
  frameTimes.push(fps);
  if (frameTimes.length > 52) frameTimes.shift();

  const w = sparkCanvas.width;
  const h = sparkCanvas.height;
  sparkCtx.clearRect(0, 0, w, h);
  sparkCtx.strokeStyle = "#22e6ff";
  sparkCtx.lineWidth = 1.5;
  sparkCtx.beginPath();
  for (let i = 0; i < frameTimes.length; i++) {
    const x = (i / 51) * w;
    const y = h - Math.min(1, frameTimes[i]! / 180) * (h - 6) - 3;
    if (i === 0) sparkCtx.moveTo(x, y);
    else sparkCtx.lineTo(x, y);
  }
  sparkCtx.stroke();
}

function renderWorldProjections(now: number): void {
  const frag = document.createDocumentFragment();
  const self = ScrimUI.self();
  const roster = ScrimUI.roster();

  // 1. Dust Yard 3D-projected landmark beacons
  for (const lm of arenaState.landmarks ?? []) {
    const pt = ScrimUI.worldToScreen(lm.x, lm.y, 2.3);
    if (!pt.visible) continue;
    const el = document.createElement("div");
    el.className = "w-beacon";
    el.style.left = `${pt.x.toFixed(1)}px`;
    el.style.top = `${pt.y.toFixed(1)}px`;
    el.style.setProperty("--bc", lm.color);
    el.textContent = `◆ ${lm.label}`;
    frag.append(el);
  }

  // 2. Live 3D-projected floating player tags (visible players only)
  for (const p of roster) {
    if (!p.alive || (self && p.id === self.id)) continue;
    if (typeof p.x !== "number" || typeof p.y !== "number") continue;
    const pt = ScrimUI.worldToScreen(p.x, p.y, 1.75);
    if (!pt.visible) continue;
    const isEnemy = self ? p.team !== self.team : false;
    const dist = self ? Math.hypot(p.x - self.x, p.y - self.y) : 0;
    const tag = document.createElement("div");
    tag.className = `w-tag${isEnemy ? " enemy" : ""}`;
    tag.style.left = `${pt.x.toFixed(1)}px`;
    tag.style.top = `${pt.y.toFixed(1)}px`;
    const dot = document.createElement("span");
    dot.className = "w-dot";
    const txt = document.createElement("span");
    txt.textContent = `${p.name} · ${dist.toFixed(0)}m`;
    tag.append(dot, txt);
    frag.append(tag);
  }

  // 3. Animated 3D floating damage numbers
  for (let i = floatingDamages.length - 1; i >= 0; i--) {
    const d = floatingDamages[i]!;
    const age = (now - d.born) / 950;
    if (age >= 1) {
      floatingDamages.splice(i, 1);
      continue;
    }
    const pt = ScrimUI.worldToScreen(d.x, d.y, 1.4 + age * 1.45);
    if (!pt.visible) continue;
    const pop = document.createElement("div");
    pop.className = `w-dmg${d.headshot ? " crit" : ""}`;
    pop.style.left = `${pt.x.toFixed(1)}px`;
    pop.style.top = `${pt.y.toFixed(1)}px`;
    pop.style.color = d.color;
    pop.style.opacity = String(Math.max(0, 1 - age * age));
    pop.textContent = d.headshot ? `★ -${d.dmg}` : `-${d.dmg}`;
    frag.append(pop);
  }

  worldLayer.replaceChildren(frag);
}

function tickFrame(now: number): void {
  const dt = now - lastRaf;
  lastRaf = now;

  syncBrandAsset();

  const m = ScrimUI.match();
  scoreA.textContent = String(m.scores[0] ?? 0);
  scoreB.textContent = String(m.scores[1] ?? 0);
  matchClock.textContent = fmtClock(m.time);

  const self = ScrimUI.self();
  if (self) {
    hpVal.textContent = String(Math.max(0, Math.round(self.hp)));
    hpBar.style.width = `${Math.max(0, Math.min(100, (self.hp / Math.max(1, self.hpMax)) * 100))}%`;
    arBar.style.width = `${Math.max(0, Math.min(100, self.armour))}%`;
    heldName.textContent = (self.held ?? "UNARMED").replace(/-/g, " ").toUpperCase();
    ammoVal.textContent = `${self.ammo} / ${self.reserve >= 900 ? "∞" : self.reserve}`;
    kdVal.textContent = `${self.kills} / ${self.deaths}`;
    radarCoords.textContent = `${self.x.toFixed(1)}, ${self.y.toFixed(1)}`;
  }

  drawRadar(now);
  drawSparkline(dt);
  renderWorldProjections(now);

  if (now - lastRosterDom > 450) {
    lastRosterDom = now;
    const roster = ScrimUI.roster();
    rosterBox.innerHTML = "";
    for (const p of roster) {
      const row = document.createElement("div");
      row.className = "roster-row";
      row.innerHTML = `<span>${p.name}</span><span>${p.kills}K / ${p.deaths}D</span>`;
      row.style.color = p.team === 0 ? "#7eeeff" : "#ff8dc4";
      rosterBox.append(row);
    }
  }

  requestAnimationFrame(tickFrame);
}

requestAnimationFrame(tickFrame);
