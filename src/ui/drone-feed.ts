/**
 * The drone feed's HUD (docs/tracks/drone.md), in the HUD's language over the feed's picture (the camera look is the
 * post's: glsl/post.ts `droneFeed`) — what a drone's ground station shows its pilot:
 *
 * - the frame: a viewfinder's corner marks, the REC dot blinking with the flight's timecode, the camera's name;
 * - the compass tape across the top (the heading it faces), the height ladder down the left (its height, and the one
 *   it holds), its battery, its link (bars, and how far back its pilot is) and its speed on the right;
 * - under it: the point straight down (a small cross) and where a grenade let go of now would strike — a reticle
 *   there, the fall's line and its seconds; what the clamp holds (its grenades, lit), and whether it may drop;
 * - its pilot (a diamond, "PILOT" and the distance; an arrow at the edge when off screen); a bracket round each enemy
 *   its camera sees (spotted for the team);
 * - its warnings, amber or red, and the keys; its camera's chip (N cycles it): CAM, NV lit green, THERM white-hot.
 *
 * It flickers a little as the link breaks up. Hidden while there is no feed.
 */
import { fromHtml, part, Writer } from "./dom";
import type { DroneFeedModel } from "./drone-feed-model";

const MARKUP = `
<div class="drone-feed" aria-hidden="true" hidden>
  <canvas class="df-canvas" data-ui="canvas"></canvas>
  <div class="df-rec"><span class="df-nv" data-ui="nv">CAM</span><span class="df-dot"></span><span class="df-rec-label">REC</span><span class="df-time" data-ui="time">00:00</span></div>
  <p class="df-cam" data-ui="cam"></p>
  <div class="df-side">
    <div class="df-row">
      <span class="df-label">Batt</span>
      <span class="df-bar"><i data-ui="batt-fill"></i></span>
      <span class="df-value" data-ui="batt">100</span><span class="df-unit">%</span>
    </div>
    <div class="df-row df-row--sub"><span class="df-label"></span><span class="df-sub" data-ui="batt-time">1:15 left</span></div>
    <div class="df-row">
      <span class="df-label">Link</span>
      <span class="df-bars" data-ui="bars"><i></i><i></i><i></i><i></i><i></i></span>
      <span class="df-value" data-ui="dist">0</span><span class="df-unit">m</span>
    </div>
    <div class="df-row df-row--sub"><span class="df-label"></span><span class="df-sub" data-ui="reach">reach 60 m</span></div>
    <div class="df-row">
      <span class="df-label">Hull</span>
      <span class="df-bar df-bar--hull"><i data-ui="hull-fill"></i></span>
      <span class="df-value df-value--small" data-ui="hull">100</span><span class="df-unit">%</span>
    </div>
    <div class="df-row">
      <span class="df-label">Spd</span>
      <span class="df-value df-value--small" data-ui="speed">0.0</span><span class="df-unit">m/s</span>
    </div>
  </div>
  <div class="df-alt"><span class="df-value" data-ui="alt">10.0</span><span class="df-unit">m</span><span class="df-label">Alt</span></div>
  <div class="df-payload">
    <span class="df-label">Payload</span>
    <span class="df-bombs" data-ui="bombs"></span>
    <span class="df-state" data-ui="drop"></span>
  </div>
  <p class="df-warn" data-ui="warn"></p>
  <p class="df-lost" data-ui="lost">Signal lost</p>
  <p class="df-keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fly <span class="df-sep"></span><kbd class="kbd-wide">Wheel</kbd> height <span class="df-sep"></span><kbd class="kbd-wide">LMB</kbd> drop <span class="df-sep"></span><kbd>N</kbd> NV · thermal <span class="df-sep"></span><kbd>E</kbd> back to soldier</p>
</div>`;

const AMBER = "255, 179, 92";
const HOT = "255, 220, 170";
const TEXT = "243, 230, 211";
const BLOOD = "255, 59, 74";
const GREEN = "140, 230, 150";
/** The grenade glyph in the payload row (an egg with its fuze). */
/** The camera chip's word by mode (N cycles them). */
const CAMERA_WORD: Readonly<Record<DroneFeedModel["camera"], string>> = { off: "CAM", nv: "NV", thermal: "THERM" };

const BOMB = `<svg viewBox="0 0 14 20" aria-hidden="true"><path d="M5.2 1h3.6v2.4H5.2z"/><ellipse cx="7" cy="11.4" rx="5.4" ry="7.2"/></svg>`;

export class DroneFeedView {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};
  private readonly bars: HTMLElement[];
  private shown = false;
  private bombsFor = "";
  /** The hull last frame, and when it was last struck (the row's flash). */
  private hull = 1;
  private struck = -Infinity;

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    this.canvas = part<HTMLCanvasElement>(this.root, "canvas");
    this.g = this.canvas.getContext("2d");
    for (const name of ["time", "cam", "batt-fill", "batt", "batt-time", "bars", "dist", "reach", "hull-fill", "hull", "speed", "alt", "bombs", "drop", "warn", "nv"]) this.p[name] = part(this.root, name);
    this.bars = [...this.p.bars!.querySelectorAll("i")] as HTMLElement[];
  }

  /** Draw the HUD for `m` over a `width` × `height` view at `time` (null: hide it; `lost`: the link just cut, its card). */
  render(m: DroneFeedModel | null, width: number, height: number, time: number, lost = false): void {
    this.root.classList.toggle("is-lost", lost);
    if (!m && lost) {
      if (!this.shown) {
        this.root.hidden = false;
        this.shown = true;
      }
      this.root.style.opacity = "1";
      this.g?.clearRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }
    if (!m) {
      if (this.shown) {
        this.root.hidden = true;
        this.shown = false;
      }
      return;
    }
    if (!this.shown) {
      this.root.hidden = false;
      this.shown = true;
    }
    // It comes up with the feed, and flickers as the link breaks up.
    const flicker = m.static > 0.25 && Math.sin(time * 47) * Math.sin(time * 13) > 1 - m.static * 0.9 ? 0.45 : 1;
    this.root.style.opacity = (Math.min(1, m.up * 1.4) * flicker).toFixed(3);
    this.panels(m, time);
    this.paint(m, width, height, time);
  }

  dispose(): void {
    this.root.remove();
  }

  private panels(m: DroneFeedModel, time: number): void {
    const w = this.w;
    const p = this.p;
    const t = Math.floor(m.time);
    w.text(p.time!, `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`);
    w.text(p.cam!, `Cam 1 · ${m.name}`);
    const batt = Math.round(m.battery * 100);
    w.text(p.batt!, String(batt));
    p["batt-fill"]!.style.transform = `scaleX(${Math.max(0, Math.min(1, m.battery)).toFixed(3)})`;
    const s = Math.max(0, Math.ceil(m.batterySeconds));
    w.text(p["batt-time"]!, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} left`);
    this.root.classList.toggle("is-low", m.battery < 0.2);
    for (let i = 0; i < this.bars.length; i++) this.bars[i]!.classList.toggle("is-on", i < m.bars);
    this.root.classList.toggle("is-weak", m.signal < 0.45);
    w.text(p.dist!, String(Math.round(m.pilotDist)));
    w.text(p.reach!, `reach ${Math.round(m.reach)} m`);
    w.text(p.speed!, m.speed.toFixed(1));
    w.text(p.hull!, String(Math.round(m.hull * 100)));
    p["hull-fill"]!.style.transform = `scaleX(${Math.max(0, Math.min(1, m.hull)).toFixed(3)})`;
    // Struck: the hull's row flashes.
    if (m.hull < this.hull - 1e-6) this.struck = time;
    this.hull = m.hull;
    this.root.classList.toggle("is-struck", time - this.struck < 0.35);
    w.text(p.alt!, m.alt.toFixed(1));
    const bombs = `${m.bombs}/${m.bombsMax}`;
    if (bombs !== this.bombsFor) {
      this.bombsFor = bombs;
      p.bombs!.innerHTML = Array.from({ length: m.bombsMax }, (_, i) => `<span class="df-bomb${i < m.bombs ? " is-armed" : ""}">${BOMB}</span>`).join("");
    }
    w.text(p.drop!, m.bombs <= 0 ? "Empty" : m.ready ? "Ready" : "Arming");
    this.root.classList.toggle("is-ready", m.ready);
    w.text(p.warn!, m.warnings.join("  ·  "));
    this.root.classList.toggle("has-warn", m.warnings.length > 0);
    this.root.classList.toggle("is-rec", Math.floor(time * 1.4) % 2 === 0);
    // Its camera's mode (N): the chip's word, lit green for night vision, white-hot for thermal.
    this.root.classList.toggle("is-nv", m.camera === "nv");
    this.root.classList.toggle("is-thermal", m.camera === "thermal");
    w.text(p.nv!, CAMERA_WORD[m.camera]);
  }

  private paint(m: DroneFeedModel, width: number, height: number, time: number): void {
    const g = this.g;
    if (!g) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const cw = Math.round(width * dpr);
    const ch = Math.round(height * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    corners(g, width, height);
    compass(g, m.heading, width / 2, 54, Math.min(440, width * 0.36));
    ladder(g, m, 46, height / 2, Math.min(300, height * 0.44));
    for (const t of m.targets) bracket(g, t.x, t.y, t.r, t.dist, time);
    for (const f of m.falling) falling(g, f.x, f.y, f.hit.x, f.hit.y, f.t, time);
    reticle(g, m, time);
    pilotMark(g, m, time);
  }
}

/** A viewfinder's corner marks, inset from the frame. */
function corners(g: CanvasRenderingContext2D, w: number, h: number): void {
  const inset = 26;
  const len = 34;
  g.strokeStyle = `rgba(${TEXT}, 0.55)`;
  g.lineWidth = 1.5;
  g.beginPath();
  for (const [x, y, sx, sy] of [
    [inset, inset, 1, 1],
    [w - inset, inset, -1, 1],
    [inset, h - inset, 1, -1],
    [w - inset, h - inset, -1, -1],
  ] as const) {
    g.moveTo(x + sx * len, y);
    g.lineTo(x, y);
    g.lineTo(x, y + sy * len);
  }
  g.stroke();
}

/** The compass tape: ticks every 5°, figures every 30°, the cardinals, the heading boxed under its middle. */
function compass(g: CanvasRenderingContext2D, heading: number, cx: number, y: number, span: number): void {
  const deg = span / 120;
  g.save();
  g.beginPath();
  g.rect(cx - span / 2, y - 22, span, 34);
  g.clip();
  g.font = "500 11px Jost, system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "bottom";
  const from = Math.floor((heading - 62) / 5) * 5;
  for (let d = from; d <= heading + 62; d += 5) {
    const x = cx + (d - heading) * deg;
    const fade = 1 - Math.min(1, Math.abs(d - heading) / 62) ** 2;
    const n = ((d % 360) + 360) % 360;
    const major = n % 30 === 0;
    g.strokeStyle = `rgba(${TEXT}, ${(major ? 0.8 : 0.4) * fade})`;
    g.lineWidth = major ? 1.4 : 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y - (major ? 9 : n % 15 === 0 ? 6 : 4));
    g.stroke();
    if (!major) continue;
    const card = CARDINAL[n];
    g.fillStyle = card ? `rgba(${HOT}, ${0.95 * fade})` : `rgba(${TEXT}, ${0.7 * fade})`;
    g.font = card ? "600 13px Jost, system-ui, sans-serif" : "500 10.5px Jost, system-ui, sans-serif";
    g.fillText(card ?? String(n), x, y - 11);
  }
  g.restore();
  // The heading, boxed, under a caret.
  g.fillStyle = `rgba(${AMBER}, 0.95)`;
  g.beginPath();
  g.moveTo(cx, y + 3);
  g.lineTo(cx - 5, y + 9);
  g.lineTo(cx + 5, y + 9);
  g.closePath();
  g.fill();
  const text = String(Math.round(heading) % 360).padStart(3, "0");
  g.font = "500 12px Jost, system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "top";
  g.fillStyle = "rgba(12, 8, 4, 0.55)";
  roundRect(g, cx - 19, y + 11, 38, 17, 3);
  g.fill();
  g.strokeStyle = `rgba(${AMBER}, 0.5)`;
  g.lineWidth = 1;
  g.stroke();
  g.fillStyle = `rgba(${TEXT}, 0.95)`;
  g.fillText(text, cx, y + 13);
}

const CARDINAL: Readonly<Record<number, string>> = { 0: "N", 90: "E", 180: "S", 270: "W" };

/** The height ladder: a tick a metre, figures every two, its height's caret (amber) and the height it holds (hollow). */
function ladder(g: CanvasRenderingContext2D, m: DroneFeedModel, x: number, cy: number, span: number): void {
  const lo = 0;
  const hi = 16;
  const toY = (a: number): number => cy + span / 2 - ((a - lo) / (hi - lo)) * span;
  g.strokeStyle = `rgba(${TEXT}, 0.35)`;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x, toY(lo));
  g.lineTo(x, toY(hi));
  g.stroke();
  g.font = "500 10px Jost, system-ui, sans-serif";
  g.textAlign = "left";
  g.textBaseline = "middle";
  for (let a = lo; a <= hi; a++) {
    const y = toY(a);
    const major = a % 2 === 0;
    g.strokeStyle = `rgba(${TEXT}, ${major ? 0.6 : 0.3})`;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (major ? 8 : 4), y);
    g.stroke();
    if (major && a % 4 === 0) {
      g.fillStyle = `rgba(${TEXT}, 0.55)`;
      g.fillText(String(a), x + 11, y);
    }
  }
  // Its flying band (the lowest and highest it may hold), shaded.
  g.fillStyle = `rgba(${AMBER}, 0.08)`;
  g.fillRect(x - 3, toY(m.altMax), 3, toY(m.altMin) - toY(m.altMax));
  // The height it holds: a hollow caret; its height: a solid one.
  const want = toY(m.altWant);
  g.strokeStyle = `rgba(${HOT}, 0.8)`;
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(x - 4, want);
  g.lineTo(x - 11, want - 4.5);
  g.lineTo(x - 11, want + 4.5);
  g.closePath();
  g.stroke();
  const at = toY(Math.max(lo, Math.min(hi, m.alt)));
  g.fillStyle = `rgba(${AMBER}, 0.95)`;
  g.beginPath();
  g.moveTo(x - 1, at);
  g.lineTo(x - 10, at - 5);
  g.lineTo(x - 10, at + 5);
  g.closePath();
  g.fill();
}

/** The point straight down (a small cross) and where a drop would strike: its reticle, the fall's line, its seconds. */
function reticle(g: CanvasRenderingContext2D, m: DroneFeedModel, time: number): void {
  const n = m.nadir;
  g.strokeStyle = `rgba(${TEXT}, 0.7)`;
  g.lineWidth = 1.2;
  g.beginPath();
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    g.moveTo(n.x + dx * 4, n.y + dy * 4);
    g.lineTo(n.x + dx * 10, n.y + dy * 10);
  }
  g.stroke();
  const i = m.impact;
  if (!i) return;
  const armed = m.ready;
  const tone = m.bombs <= 0 ? TEXT : armed ? AMBER : HOT;
  const alpha = m.bombs <= 0 ? 0.35 : 0.95;
  // The fall's line from under it to where it strikes.
  g.setLineDash([3, 5]);
  g.strokeStyle = `rgba(${tone}, ${0.5 * alpha})`;
  g.beginPath();
  g.moveTo(n.x, n.y);
  g.lineTo(i.x, i.y);
  g.stroke();
  g.setLineDash([]);
  // The reticle: a ring with four ticks in, a dot, turning slowly while armed.
  const r = 17;
  const spin = armed ? time * 0.8 : 0;
  g.strokeStyle = `rgba(${tone}, ${alpha})`;
  g.lineWidth = 1.6;
  g.beginPath();
  g.arc(i.x, i.y, r, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  for (let k = 0; k < 4; k++) {
    const a = spin + (k * Math.PI) / 2;
    g.moveTo(i.x + Math.cos(a) * (r + 5), i.y + Math.sin(a) * (r + 5));
    g.lineTo(i.x + Math.cos(a) * (r - 6), i.y + Math.sin(a) * (r - 6));
  }
  g.stroke();
  g.fillStyle = `rgba(${tone}, ${alpha})`;
  g.beginPath();
  g.arc(i.x, i.y, 2, 0, Math.PI * 2);
  g.fill();
  label(g, `${i.t.toFixed(1)} s`, i.x + r + 8, i.y - 6, `rgba(${tone}, ${alpha})`, "left");
}

/** A grenade on its way down: a small diamond on it, and where it strikes a ring closing on the point, its countdown. */
function falling(g: CanvasRenderingContext2D, x: number, y: number, hx: number, hy: number, t: number, time: number): void {
  g.strokeStyle = `rgba(${HOT}, 0.9)`;
  g.lineWidth = 1.3;
  g.beginPath();
  g.moveTo(x, y - 6);
  g.lineTo(x + 6, y);
  g.lineTo(x, y + 6);
  g.lineTo(x - 6, y);
  g.closePath();
  g.stroke();
  const r = 8 + t * 16;
  const blink = 0.6 + 0.4 * Math.sin(time * 18);
  g.strokeStyle = `rgba(${BLOOD}, ${0.9 * blink})`;
  g.lineWidth = 1.6;
  g.beginPath();
  g.arc(hx, hy, r, 0, Math.PI * 2);
  g.stroke();
  label(g, `IMPACT ${t.toFixed(1)} s`, hx, hy - r - 9, `rgba(${BLOOD}, 0.95)`, "center");
}

/** The pilot: a diamond and its distance where it is, or an arrow at the edge toward it. */
function pilotMark(g: CanvasRenderingContext2D, m: DroneFeedModel, time: number): void {
  const p = m.pilot;
  const pulse = 0.75 + 0.25 * Math.sin(time * 3);
  g.fillStyle = `rgba(${GREEN}, ${0.9 * pulse})`;
  g.strokeStyle = "rgba(10, 20, 12, 0.8)";
  g.lineWidth = 1;
  if (p.on) {
    g.beginPath();
    g.moveTo(p.x, p.y - 8);
    g.lineTo(p.x + 6, p.y);
    g.lineTo(p.x, p.y + 8);
    g.lineTo(p.x - 6, p.y);
    g.closePath();
    g.fill();
    g.stroke();
    label(g, `PILOT ${Math.round(m.pilotDist)} m`, p.x + 11, p.y - 1, `rgba(${GREEN}, 0.95)`, "left");
    return;
  }
  g.save();
  g.translate(p.x, p.y);
  g.rotate(p.angle);
  g.beginPath();
  g.moveTo(12, 0);
  g.lineTo(-6, -8);
  g.lineTo(-2, 0);
  g.lineTo(-6, 8);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
  const lx = p.x - Math.cos(p.angle) * 24;
  const ly = p.y - Math.sin(p.angle) * 24;
  label(g, `PILOT ${Math.round(m.pilotDist)} m`, lx, ly, `rgba(${GREEN}, 0.95)`, "center");
}

/** A bracket round an enemy its camera sees, its distance under it. */
function bracket(g: CanvasRenderingContext2D, x: number, y: number, r: number, dist: number, time: number): void {
  const k = r * 0.45;
  const beat = 0.8 + 0.2 * Math.sin(time * 6);
  g.strokeStyle = `rgba(${BLOOD}, ${0.95 * beat})`;
  g.lineWidth = 1.6;
  g.beginPath();
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    g.moveTo(x + sx * r, y + sy * (r - k));
    g.lineTo(x + sx * r, y + sy * r);
    g.lineTo(x + sx * (r - k), y + sy * r);
  }
  g.stroke();
  label(g, `HOSTILE ${Math.round(dist)} m`, x, y + r + 12, `rgba(${BLOOD}, 0.95)`, "center");
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, align: CanvasTextAlign): void {
  g.font = "500 11px Jost, system-ui, sans-serif";
  g.textAlign = align;
  g.textBaseline = "middle";
  g.lineWidth = 3;
  g.strokeStyle = "rgba(10, 6, 2, 0.7)";
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
