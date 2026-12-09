/**
 * The round radar, top left (PLAN §4 "HUD (sketch)": "The round radar shows
 * your line of sight, teammates and recent sound pings"). North up (the
 * camera never rotates), centred on the local soldier: the map's plan from a
 * canvas drawn once (ui/radar-map.ts: walls, roads, what the map places),
 * the eye's line of sight (the sim's sight rule from eye height, sampled
 * round the eye like occlusion row 0: lit out to the walls and dense smoke,
 * but not the floor in a low wall's shadow — the fog of war's own rule,
 * client/sight.ts), teammates, enemies while the team sees them and a fading
 * mark where each was last seen (ui/radar-contacts.ts: sim/team-sight.ts and
 * the local eye), sound pings, the team's pings (ui/radar-pings.ts), and a
 * slow Sonic Sense sweep. A flashbang's whiteout washes it out with the world
 * (ui/radar-glare.ts).
 *
 * Zoom (M cycles it, for the big maps): near — the map's own range
 * (`MapDef.radarRange`, else RADAR_RANGE) —, far (RADAR_FAR × that), and the
 * whole map, centred on the map with the player's arrow where they stand.
 */
import type { GameMap } from "../sim/game-map";
import type { SmokeCloud } from "../sim/state";
import type { TeamId } from "../sim/types";
import { shadowEnd, sightAlong, type Reach, type SmokeDisc } from "../client/sight";
import { EYE_HEIGHT } from "../sim/types";
import { smokeDisc } from "../client/sight-carve";
import { EYE_SIGHT_MAX } from "../render/occlusion-layout";
import { el, Writer } from "./dom";
import type { RadarBlip, RadarGhost } from "./radar-contacts";
import { RadarGlare } from "./radar-glare";
import { drawPlan, PLAN_PX } from "./radar-map";
import type { Ping } from "./ui-events";
import type { PingMark } from "./ping-model";
import { drawRadarPings } from "./radar-pings";

export type { RadarBlip, RadarGhost } from "./radar-contacts";

/** Metres from the centre to the rim, on a map that names no range of its own. */
export const RADAR_RANGE = 22;
/** The far zoom's range, as a multiple of the near one. */
export const RADAR_FAR = 1.6;
/** The zoom levels, in the order M cycles them. */
export const RADAR_ZOOMS = ["near", "far", "map"] as const;
export type RadarZoom = (typeof RADAR_ZOOMS)[number];
/** Directions sampled for the line of sight, and how often (s) it is re-cast. */
const SIGHT_RAYS = 120;
const SIGHT_EVERY = 1 / 20;

/** What the radar shows: centred on (x, y), `range` metres to the rim. */
export interface RadarView {
  x: number;
  y: number;
  range: number;
}

/** The radar's view at a zoom, for a player at (px, py) on a w × h map whose near range is `near`. */
export function radarView(zoom: RadarZoom, near: number, px: number, py: number, w: number, h: number): RadarView {
  if (zoom === "near") return { x: px, y: py, range: near };
  if (zoom === "far") return { x: px, y: py, range: near * RADAR_FAR };
  // The whole map: its long side across the disc (the corners are the ridges' rock).
  return { x: w / 2, y: h / 2, range: (Math.max(w, h) / 2) * 1.03 };
}

/**
 * The colours the radar draws a team in (its look's, client/looks/team-looks.ts), and a spawn group in (the team in
 * play that spawns there); null: none — drawn in the plain neutral colour.
 */
export interface RadarColors {
  team(team: TeamId): string | null;
  group(group: number): string | null;
}

/** No team colours (a radar without a sim's teams: tests). */
const NO_COLORS: RadarColors = { team: () => null, group: () => null };
/** What has no team's colour: a blip or a mark of a side nobody dressed. */
const NEUTRAL = "#ffe2be";

export interface RadarFrame {
  /** The local eye (interpolated) and aim. */
  x: number;
  y: number;
  aim: number;
  team: TeamId;
  friends: readonly RadarBlip[];
  /** Enemies the team sees now. */
  enemies: readonly RadarBlip[];
  /** Where the others were last seen, fading (ui/radar-contacts.ts). */
  ghosts?: readonly RadarGhost[];
  pings: readonly Ping[];
  smokes: readonly SmokeCloud[];
  /** Fog of war is on: the lit area is the line of sight; off, the whole disc (the world hides nothing). */
  fog: boolean;
  /** How far the eye sees (m; mist and snow shorten it, the sim's rules.visibility): client/visibility.ts eyeSight. */
  sight?: number;
  /** The eye's height (m; lower crouched, client/visibility.ts eyeZ): EYE_HEIGHT when absent. */
  eyeZ?: number;
  /** The local player's flash whiteout, 0..1 (`blindness`): the radar washes out with it (ui/radar-glare.ts). */
  glare?: number;
  /** The player's weaker flashes: the whiteout darkens the disc instead (ui/radar-glare.ts). */
  darkGlare?: boolean;
  /** The team's pings (appended, team pings: ui/ping-model.ts), drawn over everything (ui/radar-pings.ts). */
  marks?: readonly PingMark[];
  /** Extra living allies' eyes sharing sight in Dota-style `rules.sharedVision` mode. */
  sharedEyes?: readonly { readonly x: number; readonly y: number; readonly z?: number }[];
  /** Battle Royale zone, plane and airdrop markers (appended, M17). */
  br?: {
    readonly zoneX: number;
    readonly zoneY: number;
    readonly zoneR: number;
    readonly nextX: number;
    readonly nextY: number;
    readonly nextR: number;
    readonly plane?: { readonly x: number; readonly y: number; readonly angle: number; readonly startX: number; readonly startY: number; readonly endX: number; readonly endY: number } | null;
    readonly airdrops?: readonly { readonly x: number; readonly y: number; readonly landed: boolean }[];
  };
  /** Fog-of-war-safe scriptable objective markers (`world.spawnEntity`) drawn on the radar. */
  objectives?: readonly { readonly x: number; readonly y: number; readonly color: string; readonly shape: string }[];
}

export class Radar {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  /** The plan at each resolution, drawn the first time it is needed. */
  private readonly plans = new Map<number, HTMLCanvasElement | null>();
  private readonly zoomLabel: HTMLElement;
  private zoomIndex = 0;
  /** Metres from the centre to the rim at the near zoom (the map's range). */
  readonly nearRange: number;
  /** Per direction: how far the eye sees, and the floor it does not see in between (a low wall's shadow: from, to). */
  private readonly reach = new Float32Array(SIGHT_RAYS);
  private readonly from = new Float32Array(SIGHT_RAYS);
  private readonly to = new Float32Array(SIGHT_RAYS);
  private readonly sharedCasts: { x: number; y: number; reach: Float32Array; from: Float32Array; to: Float32Array }[] = [];
  private sharedCount = 0;
  private readonly sight: Reach = { hard: 0, near: 0, far: 0, height: 0 };
  private readonly discs: SmokeDisc[] = [];
  private sinceSight = Infinity;
  /** Where the last line of sight was cast from (the reaches are measured from there). */
  private castX = 0;
  private castY = 0;
  private size = 0;
  /** The window size and pixel ratio the canvas was fitted for (measuring every frame would force a style recalc). */
  private fitKey = "";
  /** A flashbang's whiteout over the disc, and the writes of its bloom. */
  readonly glare = new RadarGlare();
  private readonly write = new Writer();

  constructor(
    mount: HTMLElement,
    private readonly map: GameMap,
    private readonly colors: RadarColors = NO_COLORS,
  ) {
    this.root = el("div", "radar");
    this.root.setAttribute("aria-hidden", "true");
    this.canvas = el("canvas", "radar-canvas");
    this.nearRange = map.data.def.radarRange ?? RADAR_RANGE;
    this.zoomLabel = el("span", "radar-zoom", zoomText("near", this.nearRange));
    this.root.append(this.canvas, el("span", "radar-sweep"), el("span", "radar-north", "N"), this.zoomLabel);
    mount.append(this.root);
    this.g = this.canvas.getContext("2d");
  }

  get zoom(): RadarZoom {
    return RADAR_ZOOMS[this.zoomIndex]!;
  }

  /** The next zoom level (near → far → whole map → near). */
  cycleZoom(): RadarZoom {
    this.zoomIndex = (this.zoomIndex + 1) % RADAR_ZOOMS.length;
    this.zoomLabel.textContent = zoomText(this.zoom, this.nearRange);
    this.root.dataset.zoom = this.zoom;
    this.sinceSight = Infinity;
    return this.zoom;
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
    const view = radarView(this.zoom, this.nearRange, f.x, f.y, this.map.w, this.map.h);
    const scale = half / view.range;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, n, n);
    g.save();
    g.beginPath();
    g.arc(half, half, half - 1, 0, Math.PI * 2);
    g.clip();
    // World → radar: centred on the view, metres × scale.
    g.setTransform(scale, 0, 0, scale, half - view.x * scale, half - view.y * scale);
    this.drawSight(g, f, scale, view.range);
    this.drawMap(g, scale);
    if (f.br) this.drawBr(g, f.br, scale);
    if (f.objectives && f.objectives.length > 0) this.drawObjectives(g, f.objectives, scale);
    this.drawPings(g, f.pings, scale);
    for (const gh of f.ghosts ?? []) this.drawGhost(g, gh, scale);
    for (const b of f.friends) this.drawBlip(g, b, scale, false);
    for (const b of f.enemies) this.drawBlip(g, b, scale, true);
    drawRadarPings(g, f.marks ?? [], view, half, scale, n / 168);
    g.restore();
    this.drawBezel(g, half);
    this.drawSelf(g, half + (f.x - view.x) * scale, half + (f.y - view.y) * scale, f.aim);
    this.glare.apply(g, this.canvas, n, this.root, this.write, f.glare ?? 0, f.darkGlare === true);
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

  /**
   * The last cast, for scenarios: origin, and per direction (i / SIGHT_RAYS of
   * a turn from east) the reach and the unseen stretch of floor [from, to).
   */
  get lastSight(): { x: number; y: number; reach: number[]; from: number[]; to: number[] } {
    return { x: this.castX, y: this.castY, reach: [...this.reach], from: [...this.from], to: [...this.to] };
  }

  /** Shared-ally sight casts from the last frame (for Surface Radar pixel parity). */
  get sharedSights(): readonly { x: number; y: number; reach: number[]; from: number[]; to: number[] }[] {
    const out: { x: number; y: number; reach: number[]; from: number[]; to: number[] }[] = [];
    for (let k = 0; k < this.sharedCount; k++) {
      const c = this.sharedCasts[k]!;
      out.push({ x: c.x, y: c.y, reach: [...c.reach], from: [...c.from], to: [...c.to] });
    }
    return out;
  }

  /** Zoom range in metres (matching the native radar's half-width) and its text label. */
  get viewRange(): number {
    return this.zoom === "map" ? Math.max(this.map.w, this.map.h) / 2 : this.zoom === "near" ? this.nearRange : this.nearRange * RADAR_FAR;
  }

  get zoomLabelText(): string {
    return zoomText(this.zoom, this.nearRange);
  }

  private castSight(f: RadarFrame): void {
    this.castX = f.x;
    this.castY = f.y;
    this.discs.length = 0;
    for (const c of f.smokes) {
      const d = smokeDisc(c);
      if (d) this.discs.push(d);
    }
    // Out past the rim (the sweep reads the fan's edge), never beyond what the eye can see.
    const cap = Math.min(this.nearRange * (this.zoom === "near" ? 1.5 : RADAR_FAR * 1.5), EYE_SIGHT_MAX);
    const castOne = (ox: number, oy: number, eyeZ: number, reach: Float32Array, from: Float32Array, to: Float32Array): void => {
      for (let i = 0; i < SIGHT_RAYS; i++) {
        const a = (i / SIGHT_RAYS) * Math.PI * 2;
        const s = sightAlong(this.map, ox, oy, Math.cos(a), Math.sin(a), this.discs, this.sight, undefined, f.sight, eyeZ);
        const hard = Math.min(cap, s.hard);
        reach[i] = hard;
        from[i] = s.height > 0 ? Math.min(s.near, hard) : hard;
        to[i] = s.height > 0 ? Math.min(shadowEnd(s, eyeZ), hard) : hard;
      }
    };
    castOne(f.x, f.y, f.eyeZ ?? EYE_HEIGHT, this.reach, this.from, this.to);
    const allies = f.fog ? f.sharedEyes : undefined;
    const count = allies ? allies.length : 0;
    this.sharedCount = count;
    for (let k = 0; k < count; k++) {
      const se = allies![k]!;
      const slot =
        this.sharedCasts[k] ??
        (this.sharedCasts[k] = {
          x: 0,
          y: 0,
          reach: new Float32Array(SIGHT_RAYS),
          from: new Float32Array(SIGHT_RAYS),
          to: new Float32Array(SIGHT_RAYS),
        });
      slot.x = se.x;
      slot.y = se.y;
      castOne(se.x, se.y, se.z ?? EYE_HEIGHT, slot.reach, slot.from, slot.to);
    }
  }

  private drawSightPoly(g: CanvasRenderingContext2D, x0: number, y0: number, reach: Float32Array, from: Float32Array, to: Float32Array, scale: number, stroke: string): void {
    const at = (i: number, r: number): [number, number] => {
      const a = (i / SIGHT_RAYS) * Math.PI * 2;
      return [x0 + Math.cos(a) * r, y0 + Math.sin(a) * r];
    };
    g.beginPath();
    for (let i = 0; i < SIGHT_RAYS; i++) {
      const j = (i + 1) % SIGHT_RAYS;
      const shaded = from[i]! < to[i]! && from[j]! < to[j]!;
      g.moveTo(x0, y0);
      g.lineTo(...at(i, shaded ? from[i]! : reach[i]!));
      g.lineTo(...at(j, shaded ? from[j]! : reach[j]!));
      g.closePath();
      if (!shaded || (to[i]! >= reach[i]! && to[j]! >= reach[j]!)) continue;
      g.moveTo(...at(i, to[i]!));
      g.lineTo(...at(i, reach[i]!));
      g.lineTo(...at(j, reach[j]!));
      g.lineTo(...at(j, to[j]!));
      g.closePath();
    }
    g.fill();
    g.beginPath();
    for (let i = 0; i <= SIGHT_RAYS; i++) {
      const p = at(i % SIGHT_RAYS, reach[i % SIGHT_RAYS]!);
      if (i === 0) g.moveTo(...p);
      else g.lineTo(...p);
    }
    g.lineWidth = 1 / scale;
    g.strokeStyle = stroke;
    g.stroke();
  }

  private drawSight(g: CanvasRenderingContext2D, f: RadarFrame, scale: number, range: number): void {
    const glow = Math.min(range, this.nearRange * RADAR_FAR);
    const grad = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, glow);
    grad.addColorStop(0, "rgba(255, 190, 110, 0.42)");
    grad.addColorStop(0.6, "rgba(255, 170, 80, 0.2)");
    grad.addColorStop(1, "rgba(255, 160, 70, 0.08)");
    g.fillStyle = grad;
    if (!f.fog) {
      g.fillRect(f.x - glow, f.y - glow, glow * 2, glow * 2);
      return;
    }
    // Wedge by wedge: the floor seen up to a low wall's shadow, and again from its end to the reach.
    this.drawSightPoly(g, this.castX, this.castY, this.reach, this.from, this.to, scale, "rgba(255, 196, 120, 0.35)");
    for (let k = 0; k < this.sharedCount; k++) {
      const c = this.sharedCasts[k]!;
      const ag = g.createRadialGradient(c.x, c.y, 0, c.x, c.y, glow);
      ag.addColorStop(0, "rgba(180, 225, 255, 0.3)");
      ag.addColorStop(0.6, "rgba(150, 205, 245, 0.14)");
      ag.addColorStop(1, "rgba(130, 190, 235, 0.05)");
      g.fillStyle = ag;
      this.drawSightPoly(g, c.x, c.y, c.reach, c.from, c.to, scale, "rgba(170, 220, 255, 0.26)");
    }
  }

  /** The plan: the close one while a tile is several pixels across, the overview beyond. */
  private drawMap(g: CanvasRenderingContext2D, scale: number): void {
    const px = scale >= 2.5 ? PLAN_PX.detail : PLAN_PX.overview;
    if (!this.plans.has(px)) this.plans.set(px, drawPlan(this.map, px, (group) => this.colors.group(group)));
    const plan = this.plans.get(px);
    if (!plan) return;
    g.imageSmoothingEnabled = true;
    g.drawImage(plan, 0, 0, this.map.w, this.map.h);
  }

  /** Battle Royale safe zone, next safe zone, plane flight path, and airdrop diamonds on the radar. */
  private drawBr(g: CanvasRenderingContext2D, br: NonNullable<RadarFrame["br"]>, scale: number): void {
    if (br.zoneR > 0) {
      g.beginPath();
      g.arc(br.zoneX, br.zoneY, br.zoneR, 0, Math.PI * 2);
      g.strokeStyle = "rgba(110, 200, 255, 0.9)";
      g.lineWidth = 2 / scale;
      g.stroke();
    }
    if (br.nextR > 0) {
      g.save();
      g.setLineDash([4 / scale, 3 / scale]);
      g.beginPath();
      g.arc(br.nextX, br.nextY, br.nextR, 0, Math.PI * 2);
      g.strokeStyle = "rgba(255, 255, 255, 0.85)";
      g.lineWidth = 1.3 / scale;
      g.stroke();
      g.restore();
    }
    if (br.plane) {
      g.save();
      g.setLineDash([5 / scale, 4 / scale]);
      g.beginPath();
      g.moveTo(br.plane.startX, br.plane.startY);
      g.lineTo(br.plane.endX, br.plane.endY);
      g.strokeStyle = "rgba(255, 214, 120, 0.65)";
      g.lineWidth = 1.4 / scale;
      g.stroke();
      g.restore();
      g.save();
      g.translate(br.plane.x, br.plane.y);
      g.rotate(br.plane.angle);
      const s = 5 / scale;
      g.fillStyle = "#ffe08a";
      g.beginPath();
      g.moveTo(s * 1.2, 0);
      g.lineTo(-s, s * 0.85);
      g.lineTo(-s * 0.35, 0);
      g.lineTo(-s, -s * 0.85);
      g.closePath();
      g.fill();
      g.restore();
    }
    for (const d of br.airdrops ?? []) {
      const s = 3.6 / scale;
      g.fillStyle = d.landed ? "#ffd25a" : "#ff8642";
      g.beginPath();
      g.moveTo(d.x, d.y - s);
      g.lineTo(d.x + s, d.y);
      g.lineTo(d.x, d.y + s);
      g.lineTo(d.x - s, d.y);
      g.closePath();
      g.fill();
    }
  }

  /** Scripted objective markers (bomb sites, flags, beacons, vaults, HQs) on the radar. */
  private drawObjectives(g: CanvasRenderingContext2D, objectives: NonNullable<RadarFrame["objectives"]>, scale: number): void {
    for (const ob of objectives) {
      g.save();
      g.fillStyle = ob.color || "#f3b63a";
      g.strokeStyle = "#0e0c0a";
      g.lineWidth = 1.4 / scale;
      if (ob.shape === "pad" || ob.shape === "beacon") {
        g.beginPath();
        g.arc(ob.x, ob.y, 4.4 / scale, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      } else {
        const s = 4.6 / scale;
        g.beginPath();
        g.moveTo(ob.x, ob.y - s);
        g.lineTo(ob.x + s, ob.y);
        g.lineTo(ob.x, ob.y + s);
        g.lineTo(ob.x - s, ob.y);
        g.closePath();
        g.fill();
        g.stroke();
      }
      g.restore();
    }
  }

  private drawPings(g: CanvasRenderingContext2D, pings: readonly Ping[], scale: number): void {
    for (const p of pings) {
      const t = p.age / p.life;
      const r = (p.kind === "blast" ? 3.2 : p.kind === "shot" ? 2 : 1) * (0.3 + t) + 0.4;
      g.beginPath();
      g.arc(p.x, p.y, r, 0, Math.PI * 2);
      g.lineWidth = (p.kind === "step" ? 1 : 1.6) / scale;
      // (A false sound of the player's own side — a decoy's — in a cold colour, its ring broken.)
      if (p.fake) g.setLineDash([2.4 / scale, 1.8 / scale]);
      g.strokeStyle = p.fake ? `rgba(150, 220, 255, ${(0.9 * (1 - t)).toFixed(3)})` : `rgba(255, 236, 205, ${(0.85 * (1 - t)).toFixed(3)})`;
      g.stroke();
      if (p.fake) g.setLineDash([]);
    }
  }

  private drawBlip(g: CanvasRenderingContext2D, b: RadarBlip, scale: number, enemy: boolean): void {
    const color = this.colors.team(b.team) ?? NEUTRAL;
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
    if(enemy){g.strokeStyle="#ffe1c4";g.lineWidth=1/scale;g.stroke();}
    g.strokeStyle = color;
    g.lineWidth = 1.2 / scale;
    g.beginPath();
    g.moveTo(b.x + Math.cos(b.aim) * r, b.y + Math.sin(b.aim) * r);
    g.lineTo(b.x + Math.cos(b.aim) * r * 2.6, b.y + Math.sin(b.aim) * r * 2.6);
    g.stroke();
  }

  /**
   * Where an enemy was last seen: a dashed ring in its team's colour round a small dot, fading and widening as the
   * mark ages (where it is now is less and less sure).
   */
  private drawGhost(g: CanvasRenderingContext2D, gh: RadarGhost, scale: number): void {
    const a = Math.max(0, Math.min(1, gh.fade));
    const r = (4.2 + 2.6 * (1 - a)) / scale;
    g.save();
    g.globalAlpha = 0.9 * a;
    const color = this.colors.team(gh.team) ?? NEUTRAL;
    g.strokeStyle = color;
    g.lineWidth = 1.4 / scale;
    g.setLineDash([2.6 / scale, 2 / scale]);
    g.beginPath();
    g.arc(gh.x, gh.y, r, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 0.6 * a;
    g.fillStyle = color;
    g.beginPath();
    g.arc(gh.x, gh.y, 1.3 / scale, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  private drawSelf(g: CanvasRenderingContext2D, x: number, y: number, aim: number): void {
    const k = this.size / 168;
    g.save();
    g.translate(x, y);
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

/** The label under the radar: the near and far ranges in metres, or the whole map. */
function zoomText(zoom: RadarZoom, near: number): string {
  return zoom === "map" ? "map" : `${Math.round(zoom === "near" ? near : near * RADAR_FAR)} m`;
}
