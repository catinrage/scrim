/**
 * The round radar, top left (PLAN §4 "HUD (sketch)": "The round radar shows
 * your line of sight, teammates and recent sound pings"). North up (the
 * camera never rotates), centred on the local soldier: the map's walls from
 * a canvas drawn once, the eye's line of sight (the sim's sight rule, walls
 * then dense smoke, sampled round the eye like occlusion row 0), teammates,
 * enemies while seen, sound pings, and a slow Sonic Sense sweep.
 */
import type { GameMap } from "../sim/game-map";
import { smokeExtent } from "../sim/smoke";
import type { SmokeCloud, Soldier } from "../sim/state";
import type { Team } from "../sim/types";
import { sightAlong, type Sight, type SmokeDisc } from "../client/sight";
import { el } from "./dom";
import { TEAM_CSS } from "./format";
import type { Ping } from "./ui-events";

/** Metres from the centre to the rim. */
export const RADAR_RANGE = 22;
/** Directions sampled for the line of sight, and how often (s) it is re-cast. */
const SIGHT_RAYS = 120;
const SIGHT_EVERY = 1 / 20;
/** Pixels per tile of the pre-drawn map. */
const MAP_PX = 8;

export interface RadarBlip {
  x: number;
  y: number;
  aim: number;
  team: Team;
  alive: boolean;
}

export interface RadarFrame {
  /** The local eye (interpolated) and aim. */
  x: number;
  y: number;
  aim: number;
  team: Team;
  friends: readonly RadarBlip[];
  enemies: readonly RadarBlip[];
  pings: readonly Ping[];
  smokes: readonly SmokeCloud[];
  /** Fog of war is on: the lit area is the line of sight; off, the whole disc (the world hides nothing). */
  fog: boolean;
}

export class Radar {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private mapLayer: HTMLCanvasElement | null = null;
  private readonly reach = new Float32Array(SIGHT_RAYS);
  private readonly sight: Sight = { floor: 0, top: 0 };
  private readonly discs: SmokeDisc[] = [];
  private sinceSight = Infinity;
  /** Where the last line of sight was cast from (the reaches are measured from there). */
  private castX = 0;
  private castY = 0;
  private size = 0;
  /** The window size and pixel ratio the canvas was fitted for (measuring every frame would force a style recalc). */
  private fitKey = "";

  constructor(
    mount: HTMLElement,
    private readonly map: GameMap,
  ) {
    this.root = el("div", "radar");
    this.root.setAttribute("aria-hidden", "true");
    this.canvas = el("canvas", "radar-canvas");
    this.root.append(this.canvas, el("span", "radar-sweep"), el("span", "radar-north", "N"));
    mount.append(this.root);
    this.g = this.canvas.getContext("2d");
  }

  /** Once per game update: the clock of the line-of-sight re-cast (SIGHT_EVERY). */
  tick(dt: number): void {
    this.sinceSight += dt;
  }

  update(f: RadarFrame): void {
    const g = this.g;
    if (!g) return;
    this.fit();
    if (this.sinceSight >= SIGHT_EVERY) {
      this.sinceSight = 0;
      this.castSight(f);
    }
    const n = this.size;
    const half = n / 2;
    const scale = half / RADAR_RANGE;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, n, n);
    g.save();
    g.beginPath();
    g.arc(half, half, half - 1, 0, Math.PI * 2);
    g.clip();
    // World → radar: centred on the eye, metres × scale.
    g.setTransform(scale, 0, 0, scale, half - f.x * scale, half - f.y * scale);
    this.drawSight(g, f, scale);
    this.drawMap(g);
    this.drawPings(g, f.pings, scale);
    for (const b of f.friends) this.drawBlip(g, b, scale, false);
    for (const b of f.enemies) this.drawBlip(g, b, scale, true);
    g.restore();
    this.drawBezel(g, half);
    this.drawSelf(g, half, f.aim);
  }

  /** Compass ticks round the rim: every 15°, longer at the cardinal points. */
  private drawBezel(g: CanvasRenderingContext2D, half: number): void {
    const k = this.size / 168;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.lineWidth = Math.max(1, k);
    for (let i = 0; i < 24; i++) {
      if (i === 18) continue; // north: the "N" stands there
      const a = (i / 24) * Math.PI * 2;
      const major = i % 6 === 0;
      const r0 = half - (major ? 7 : 3.5) * k;
      const r1 = half - 1.5 * k;
      g.strokeStyle = major ? "rgba(255, 196, 120, 0.7)" : "rgba(255, 214, 160, 0.28)";
      g.beginPath();
      g.moveTo(half + Math.cos(a) * r0, half + Math.sin(a) * r0);
      g.lineTo(half + Math.cos(a) * r1, half + Math.sin(a) * r1);
      g.stroke();
    }
  }

  /** Keep the backing store at the element's size × devicePixelRatio (measured again only when the window changes). */
  private fit(): void {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const key = `${innerWidth}x${innerHeight}@${dpr}`;
    if (key === this.fitKey && this.size > 0) return;
    const measured = this.canvas.clientWidth;
    this.fitKey = measured > 0 ? key : "";
    const css = measured || 168;
    const want = Math.round(css * dpr);
    if (want === this.size) return;
    this.size = want;
    this.canvas.width = want;
    this.canvas.height = want;
  }

  /** The last cast, for scenarios: origin and reach per direction (i / SIGHT_RAYS of a turn from east). */
  get lastSight(): { x: number; y: number; reach: number[] } {
    return { x: this.castX, y: this.castY, reach: [...this.reach] };
  }

  private castSight(f: RadarFrame): void {
    this.castX = f.x;
    this.castY = f.y;
    this.discs.length = 0;
    for (const c of f.smokes) {
      const e = smokeExtent(c);
      if (e.radius > 0 && e.density > 0) this.discs.push({ x: c.x, y: c.y, radius: e.radius, density: e.density });
    }
    for (let i = 0; i < SIGHT_RAYS; i++) {
      const a = (i / SIGHT_RAYS) * Math.PI * 2;
      sightAlong(this.map, f.x, f.y, Math.cos(a), Math.sin(a), this.discs, this.sight);
      this.reach[i] = Math.min(RADAR_RANGE * 1.5, this.sight.floor);
    }
  }

  private drawSight(g: CanvasRenderingContext2D, f: RadarFrame, scale: number): void {
    const grad = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, RADAR_RANGE);
    grad.addColorStop(0, "rgba(255, 190, 110, 0.42)");
    grad.addColorStop(0.6, "rgba(255, 170, 80, 0.2)");
    grad.addColorStop(1, "rgba(255, 160, 70, 0.08)");
    g.fillStyle = grad;
    if (!f.fog) {
      g.fillRect(f.x - RADAR_RANGE, f.y - RADAR_RANGE, RADAR_RANGE * 2, RADAR_RANGE * 2);
      return;
    }
    g.beginPath();
    for (let i = 0; i < SIGHT_RAYS; i++) {
      const a = (i / SIGHT_RAYS) * Math.PI * 2;
      const r = this.reach[i]!;
      const x = this.castX + Math.cos(a) * r;
      const y = this.castY + Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.lineWidth = 1 / scale;
    g.strokeStyle = "rgba(255, 196, 120, 0.35)";
    g.stroke();
  }

  private drawMap(g: CanvasRenderingContext2D): void {
    const layer = this.mapLayer ?? (this.mapLayer = drawMapLayer(this.map));
    if (!layer) return;
    g.imageSmoothingEnabled = true;
    g.drawImage(layer, 0, 0, this.map.w, this.map.h);
  }

  private drawPings(g: CanvasRenderingContext2D, pings: readonly Ping[], scale: number): void {
    for (const p of pings) {
      const t = p.age / p.life;
      const r = (p.kind === "blast" ? 3.2 : p.kind === "shot" ? 2 : 1) * (0.3 + t) + 0.4;
      g.beginPath();
      g.arc(p.x, p.y, r, 0, Math.PI * 2);
      g.lineWidth = (p.kind === "step" ? 1 : 1.6) / scale;
      g.strokeStyle = `rgba(255, 236, 205, ${(0.85 * (1 - t)).toFixed(3)})`;
      g.stroke();
    }
  }

  private drawBlip(g: CanvasRenderingContext2D, b: RadarBlip, scale: number, enemy: boolean): void {
    const color = TEAM_CSS[b.team];
    const r = (enemy ? 3.4 : 3) / scale;
    if (!b.alive) {
      g.strokeStyle = color;
      g.lineWidth = 1.4 / scale;
      g.beginPath();
      g.moveTo(b.x - r, b.y - r);
      g.lineTo(b.x + r, b.y + r);
      g.moveTo(b.x + r, b.y - r);
      g.lineTo(b.x - r, b.y + r);
      g.stroke();
      return;
    }
    g.fillStyle = color;
    g.beginPath();
    g.arc(b.x, b.y, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 1.2 / scale;
    g.beginPath();
    g.moveTo(b.x + Math.cos(b.aim) * r, b.y + Math.sin(b.aim) * r);
    g.lineTo(b.x + Math.cos(b.aim) * r * 2.6, b.y + Math.sin(b.aim) * r * 2.6);
    g.stroke();
  }

  private drawSelf(g: CanvasRenderingContext2D, half: number, aim: number): void {
    const k = this.size / 168;
    g.save();
    g.translate(half, half);
    g.rotate(aim);
    g.beginPath();
    g.moveTo(7 * k, 0);
    g.lineTo(-4.5 * k, 4.6 * k);
    g.lineTo(-2.2 * k, 0);
    g.lineTo(-4.5 * k, -4.6 * k);
    g.closePath();
    g.fillStyle = "#ffdcaa";
    g.shadowColor = "rgba(255, 179, 92, 0.9)";
    g.shadowBlur = 8 * k;
    g.fill();
    g.restore();
  }
}

/**
 * The walls, once, as a plan drawing: solids a quiet fill, their edges on
 * open ground a bright line (low solids fainter), covered floors a shade.
 */
function drawMapLayer(map: GameMap): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = map.w * MAP_PX;
  c.height = map.h * MAP_PX;
  const g = c.getContext("2d");
  if (!g) return null;
  const open = (tx: number, ty: number) => tx >= 0 && ty >= 0 && tx < map.w && ty < map.h && map.heightAt(tx, ty) <= 0;
  for (let ty = 0; ty < map.h; ty++) {
    for (let tx = 0; tx < map.w; tx++) {
      const h = map.heightAt(tx, ty);
      const x = tx * MAP_PX;
      const y = ty * MAP_PX;
      if (h <= 0) {
        if (map.isCovered(tx, ty)) {
          g.fillStyle = "rgba(255, 214, 160, 0.06)";
          g.fillRect(x, y, MAP_PX, MAP_PX);
        }
        continue;
      }
      const low = h < 1.5;
      g.fillStyle = low ? "rgba(255, 214, 160, 0.1)" : "rgba(255, 214, 160, 0.17)";
      g.fillRect(x, y, MAP_PX, MAP_PX);
      g.fillStyle = low ? "rgba(255, 214, 160, 0.4)" : "rgba(255, 222, 176, 0.78)";
      const e = low ? 1 : 1.5;
      if (open(tx, ty - 1)) g.fillRect(x, y, MAP_PX, e);
      if (open(tx, ty + 1)) g.fillRect(x, y + MAP_PX - e, MAP_PX, e);
      if (open(tx - 1, ty)) g.fillRect(x, y, e, MAP_PX);
      if (open(tx + 1, ty)) g.fillRect(x + MAP_PX - e, y, e, MAP_PX);
    }
  }
  return c;
}

/** Friends and seen enemies as radar blips. */
export function radarBlips(soldiers: readonly Soldier[], localId: number, team: Team, seen: (s: Soldier) => boolean): { friends: RadarBlip[]; enemies: RadarBlip[] } {
  const friends: RadarBlip[] = [];
  const enemies: RadarBlip[] = [];
  for (const s of soldiers) {
    if (s.id === localId) continue;
    const blip = { x: s.x, y: s.y, aim: s.aim, team: s.team, alive: s.alive };
    if (s.team === team) friends.push(blip);
    else if (s.alive && seen(s)) enemies.push(blip);
  }
  return { friends, enemies };
}
