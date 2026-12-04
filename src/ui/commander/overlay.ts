/**
 * The commander's map layer (base war): a 2D canvas over the world, drawn afresh each frame, that turns the world
 * into a readable map as the camera rises (client/commander/zoom.ts `Lod`):
 *
 * - **the map** (high up): the world dimmed under a dusk-blue veil, each side's build ground washed in its colour
 *   with a fine grid, the lanes as broad soft roads with a centre line;
 * - **the lanes** (all the way): each side's flow along its lane from its base to its rally point, in its colour,
 *   moving; the rally points as flags with their stance's mark — the player's own bright, the enemy's quiet;
 * - **the pads**: a diamond in whoever holds it;
 * - **the buildings**: a team-coloured tile with what it does (the unit role it sends, a turret's sight, the HQ's
 *   star, the HQ's shield as a ring) and its health bar, the bar alone up close where the world draws the building;
 * - **the squads**: in the middle, a small tag over each (its colour, its count); high up, an icon by role sized by headcount, the
 *   count in it and its health round it; and the fights as rings flaring where they are hottest;
 * - **what the player points at and has picked**, and a plan's footprint while it places one.
 *
 * Everything at its CSS size whatever the zoom (icons do not shrink into specks): only rings drawn round things in
 * the world (a squad's spread, a pad's ground) scale with it.
 */
import type { Point } from "../../client/camera";
import type { Lod } from "../../client/commander/zoom";
import { alongPath, nearestShare, type Pulse, type SquadMark } from "../../client/commander/squads";
import { spawnerWork, type CmdBuilding, type CmdLane, type CmdState, type Stance } from "../../client/commander/port";
import { buildingGlyph, roleGlyph, roleShape, stanceGlyph, type BuildingMark } from "./glyphs";

/** What the player points at, or has picked. */
export type CmdPick = { readonly kind: "building"; readonly id: number } | { readonly kind: "rally"; readonly lane: number } | { readonly kind: "squad"; readonly squad: number } | { readonly kind: "pad"; readonly index: number };

export interface OverlayModel {
  readonly state: CmdState;
  readonly squads: readonly SquadMark[];
  readonly pulses: readonly Pulse[];
  readonly lod: Lod;
  /** The view's clock (s): what moves on the map. */
  readonly time: number;
  /** World (m, on the floor) to the screen (CSS px), and a metre on the floor in px. */
  project(x: number, y: number): Point;
  readonly metre: number;
  /** Each team's colour (CSS hex). */
  readonly colors: readonly string[];
  readonly hover: CmdPick | null;
  readonly picked: CmdPick | null;
  /** A plan being placed: its footprint (m), where, whether it may stand there. */
  readonly placing: { readonly w: number; readonly h: number; readonly x: number; readonly y: number; readonly ok: boolean } | null;
  /** A rally point being dragged: its lane and where it would go. */
  readonly dragging: { readonly lane: number; readonly x: number; readonly y: number } | null;
}

/** Sizes (CSS px) of the icons, flags and bars. */
export const SIZE = { squad: 7, squadPer: 2.6, squadMost: 19, building: 11, hq: 16, flag: 13, bar: 26, pad: 8 } as const;

const NEUTRAL = "#d9c9b0";
const VEIL = "8, 12, 22";

/** `#rrggbb` at alpha `a`. */
export function rgba(hex: string, a: number): string {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  if (!Number.isFinite(n)) return `rgba(255, 255, 255, ${a})`;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

const isPad = (p: CmdPick | null, index: number): boolean => p !== null && p.kind === "pad" && p.index === index;
const isBuilding = (p: CmdPick | null, id: number): boolean => p !== null && p.kind === "building" && p.id === id;
const isRally = (p: CmdPick | null, lane: number): boolean => p !== null && p.kind === "rally" && p.lane === lane;

/** What a building's icon shows: the HQ, a turret, the role of the unit it sends. */
export function markOf(b: CmdBuilding, roleOfUnit: (unit: string) => BuildingMark = () => "infantry"): BuildingMark {
  if (b.hq) return "hq";
  if (b.def.works.some((w) => w.kind === "sentry")) return "turret";
  const work = spawnerWork(b.def);
  return work ? roleOfUnit(work.unit) : "other";
}

export class CommanderOverlay {
  readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private w = 0;
  private h = 0;
  private readonly at = { x: 0, y: 0, angle: 0 };
  /** What each building's unit is, for its icon (the view tells: the unit core's defs). */
  roleOfUnit: (unit: string) => BuildingMark = () => "infantry";

  constructor(mount: HTMLElement) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "cmd-map";
    mount.append(this.canvas);
    this.g = this.canvas.getContext("2d");
  }

  /** Fit the canvas to `w` × `h` CSS px at the page's pixel ratio. */
  resize(w: number, h: number): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.w = w;
    this.h = h;
    this.g?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  clear(): void {
    this.g?.clearRect(0, 0, this.w, this.h);
  }

  draw(m: OverlayModel): void {
    const g = this.g;
    if (!g) return;
    g.clearRect(0, 0, this.w, this.h);
    const { lod } = m;
    // The veil: the world sinks under a dusk-blue map as the camera rises, its edges darker.
    if (lod.map > 0.01) {
      g.fillStyle = `rgba(${VEIL}, ${(0.42 * lod.map).toFixed(3)})`;
      g.fillRect(0, 0, this.w, this.h);
      const v = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.35, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
      v.addColorStop(0, `rgba(${VEIL}, 0)`);
      v.addColorStop(1, `rgba(${VEIL}, ${(0.5 * lod.map).toFixed(3)})`);
      g.fillStyle = v;
      g.fillRect(0, 0, this.w, this.h);
    }
    this.zones(g, m);
    this.routes(g, m);
    this.pads(g, m);
    this.flows(g, m);
    this.outlines(g, m);
    this.pulses(g, m);
    this.buildings(g, m);
    this.squadIcons(g, m);
    this.rallies(g, m);
    this.placing(g, m);
  }

  private colorOf(m: OverlayModel, team: number): string {
    return m.colors[team] ?? NEUTRAL;
  }

  /** Each side's build ground: washed in its colour, a fine grid in it, its edge. Stronger high up, and while placing. */
  private zones(g: CanvasRenderingContext2D, m: OverlayModel): void {
    const k = m.placing ? 1.6 : Math.max(m.lod.map, 0.18);
    for (const z of m.state.zones) {
      const c = this.colorOf(m, z.team);
      const own = z.team === m.state.side;
      g.save();
      const p = m.project(z.x, z.y);
      g.translate(p.x, p.y);
      g.rotate(z.angle);
      const hw = (z.w / 2) * m.metre;
      const hh = (z.h / 2) * m.metre;
      g.fillStyle = rgba(c, 0.1 * k);
      g.fillRect(-hw, -hh, hw * 2, hh * 2);
      // The grid a plan snaps to (a tile a line; every fourth stronger) — the player's own ground's alone.
      if (own && m.metre * 2 > 6) {
        g.lineWidth = 1;
        const step = m.metre * 2;
        for (let i = 0, x = -hw; x <= hw + 0.5; x += step, i++) {
          g.strokeStyle = rgba(c, (i % 4 === 0 ? 0.22 : 0.08) * k);
          g.beginPath();
          g.moveTo(x, -hh);
          g.lineTo(x, hh);
          g.stroke();
        }
        for (let i = 0, y = -hh; y <= hh + 0.5; y += step, i++) {
          g.strokeStyle = rgba(c, (i % 4 === 0 ? 0.22 : 0.08) * k);
          g.beginPath();
          g.moveTo(-hw, y);
          g.lineTo(hw, y);
          g.stroke();
        }
      }
      g.setLineDash([6, 5]);
      g.lineWidth = 1.5;
      g.strokeStyle = rgba(c, 0.55 * k);
      g.strokeRect(-hw, -hh, hw * 2, hh * 2);
      g.setLineDash([]);
      g.restore();
    }
  }

  /** The lanes as the map draws them: a broad soft road high up, its centre line dotted. */
  private routes(g: CanvasRenderingContext2D, m: OverlayModel): void {
    const k = 0.15 + 0.85 * m.lod.map;
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const r of m.state.routes) {
      this.trace(g, m, r.path);
      g.strokeStyle = `rgba(232, 214, 186, ${(0.07 * k).toFixed(3)})`;
      g.lineWidth = Math.max(10, r.width * m.metre);
      g.stroke();
      g.setLineDash([2, 9]);
      g.strokeStyle = `rgba(240, 226, 200, ${(0.4 * k).toFixed(3)})`;
      g.lineWidth = 1.4;
      g.stroke();
      g.setLineDash([]);
    }
  }

  private trace(g: CanvasRenderingContext2D, m: OverlayModel, path: readonly number[], from = 0, to = 1): void {
    g.beginPath();
    const n = path.length >> 1;
    if (n < 2) return;
    if (from <= 0 && to >= 1) {
      for (let i = 0; i < n; i++) {
        const p = m.project(path[i * 2]!, path[i * 2 + 1]!);
        if (i === 0) g.moveTo(p.x, p.y);
        else g.lineTo(p.x, p.y);
      }
      return;
    }
    // (A stretch of it: sampled along its length.)
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      alongPath(path, from + ((to - from) * i) / steps, this.at);
      const p = m.project(this.at.x, this.at.y);
      if (i === 0) g.moveTo(p.x, p.y);
      else g.lineTo(p.x, p.y);
    }
  }

  /** Each side's lanes: a bright flow from its base to its rally point, moving toward it, and on past it faintly when it attacks. */
  private flows(g: CanvasRenderingContext2D, m: OverlayModel): void {
    for (const l of m.state.lanes) {
      const own = l.team === m.state.side;
      const c = this.colorOf(m, l.team);
      const a = (own ? 0.75 : 0.4) * (0.45 + 0.55 * Math.max(m.lod.map, m.lod.outline));
      const rally = this.rallyShare(m, l);
      this.trace(g, m, l.path, 0, rally);
      g.lineCap = "round";
      g.lineWidth = own ? 3 : 2;
      g.strokeStyle = rgba(c, a * 0.5);
      g.stroke();
      g.setLineDash([10, 14]);
      g.lineDashOffset = -m.time * 26;
      g.lineWidth = own ? 2 : 1.4;
      g.strokeStyle = rgba(c, a);
      g.stroke();
      if (l.stance === "attack") {
        this.trace(g, m, l.path, rally, 1);
        g.lineWidth = 1.2;
        g.strokeStyle = rgba(c, a * 0.38);
        g.stroke();
      }
      g.setLineDash([]);
      g.lineDashOffset = 0;
    }
  }

  private rallyShare(m: OverlayModel, l: CmdLane): number {
    const d = m.dragging;
    if (d && l.team === m.state.side && d.lane === l.index) return nearestShare(l.path, d.x, d.y).share;
    return l.rally;
  }

  /** The forward pads: a diamond in whoever holds it, its ground ringed. */
  private pads(g: CanvasRenderingContext2D, m: OverlayModel): void {
    m.state.pads.forEach((p, i) => {
      const c = p.team >= 0 ? this.colorOf(m, p.team) : NEUTRAL;
      const s = m.project(p.x, p.y);
      const r = Math.max(SIZE.pad, p.radius * m.metre);
      const hot = isPad(m.hover, i);
      g.beginPath();
      g.arc(s.x, s.y, r, 0, Math.PI * 2);
      g.fillStyle = rgba(c, p.team >= 0 ? 0.12 : 0.05);
      g.fill();
      g.setLineDash([3, 4]);
      g.lineWidth = 1.2;
      g.strokeStyle = rgba(c, hot ? 0.9 : 0.5);
      g.stroke();
      g.setLineDash([]);
      const d = SIZE.pad;
      g.beginPath();
      g.moveTo(s.x, s.y - d);
      g.lineTo(s.x + d, s.y);
      g.lineTo(s.x, s.y + d);
      g.lineTo(s.x - d, s.y);
      g.closePath();
      g.fillStyle = rgba(p.team >= 0 ? c : "#2a2420", p.team >= 0 ? 0.9 : 0.7);
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = rgba(p.team >= 0 ? "#fff4e2" : c, 0.85);
      g.stroke();
    });
  }

  /**
   * The middle band: a small tag over each squad (crowding squads one tag: squads.ts `huddle`) — its side's colour,
   * how many, a hurt one's health under it. No ring round the soldiers (the playtest: rings round squads gathered at
   * a rally swamped the view): the soldiers stay the picture, the tag says whose and how many.
   */
  private outlines(g: CanvasRenderingContext2D, m: OverlayModel): void {
    const k = m.lod.outline * (1 - m.lod.icons);
    if (k < 0.02) return;
    g.save();
    g.font = "600 9.5px Jost, Futura, system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const s of m.squads) {
      const c = this.colorOf(m, s.team);
      const p = m.project(s.x, s.y);
      const y = p.y - Math.max(12, 1.6 * m.metre);
      const text = String(s.count);
      const w = Math.max(14, g.measureText(text).width + 8);
      g.globalAlpha = k;
      g.beginPath();
      g.roundRect(p.x - w / 2, y - 6.5, w, 13, 3);
      g.fillStyle = rgba(c, 0.88);
      g.fill();
      g.lineWidth = 1;
      g.strokeStyle = "rgba(14, 9, 5, 0.8)";
      g.stroke();
      g.fillStyle = "rgba(16, 10, 6, 0.92)";
      g.fillText(text, p.x, y + 0.5);
      if (s.health < 0.98) {
        g.fillStyle = "rgba(10, 7, 4, 0.75)";
        g.fillRect(p.x - w / 2, y + 8, w, 2.5);
        g.fillStyle = s.health > 0.35 ? "#f6ecd9" : "#ff5a4d";
        g.fillRect(p.x - w / 2, y + 8, w * s.health, 2.5);
      }
    }
    g.restore();
  }

  /** The fights: rings flaring out of the hottest spots, warm white, their glow under them. */
  private pulses(g: CanvasRenderingContext2D, m: OverlayModel): void {
    const k = Math.max(m.lod.icons, m.lod.outline * 0.6);
    if (k < 0.02) return;
    for (const p of m.pulses) {
      const s = m.project(p.x, p.y);
      const phase = ((m.time - p.at) % 1.1) / 1.1;
      const glow = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, 30);
      glow.addColorStop(0, `rgba(255, 196, 120, ${(0.32 * p.heat * k).toFixed(3)})`);
      glow.addColorStop(1, "rgba(255, 196, 120, 0)");
      g.fillStyle = glow;
      g.fillRect(s.x - 30, s.y - 30, 60, 60);
      g.beginPath();
      g.arc(s.x, s.y, 6 + phase * 26, 0, Math.PI * 2);
      g.lineWidth = 2;
      g.strokeStyle = `rgba(255, 226, 180, ${((1 - phase) * 0.75 * p.heat * k).toFixed(3)})`;
      g.stroke();
    }
  }

  /** The buildings: a tile in team colour with what it does, high up; a health bar over each, all the way. */
  private buildings(g: CanvasRenderingContext2D, m: OverlayModel): void {
    const icons = Math.max(m.lod.icons, 0);
    for (const b of m.state.buildings) {
      const c = this.colorOf(m, b.team);
      const p = m.project(b.x, b.y);
      const size = b.hq ? SIZE.hq : SIZE.building;
      const hot = isBuilding(m.hover, b.id);
      const picked = isBuilding(m.picked, b.id);
      if (icons > 0.02) {
        g.save();
        g.globalAlpha = icons;
        g.translate(p.x, p.y);
        if (b.hq) {
          // The HQ's shield: a ring round it while it holds.
          const shield = m.state.sides[b.team]?.shield ?? false;
          if (shield) {
            g.beginPath();
            g.arc(0, 0, size + 7 + Math.sin(m.time * 2.4) * 1.2, 0, Math.PI * 2);
            g.lineWidth = 2;
            g.strokeStyle = rgba("#9fe6ff", 0.75);
            g.shadowColor = "rgba(120, 220, 255, 0.8)";
            g.shadowBlur = 10;
            g.stroke();
            g.shadowBlur = 0;
          }
        }
        g.beginPath();
        if (b.hq) {
          for (let i = 0; i < 6; i++) {
            const a = Math.PI / 6 + (i * Math.PI) / 3;
            if (i === 0) g.moveTo(Math.cos(a) * size, Math.sin(a) * size);
            else g.lineTo(Math.cos(a) * size, Math.sin(a) * size);
          }
          g.closePath();
        } else g.roundRect(-size, -size, size * 2, size * 2, 3.5);
        g.shadowColor = "rgba(0, 0, 0, 0.6)";
        g.shadowBlur = 6;
        g.fillStyle = b.ruin ? "rgba(40, 34, 30, 0.85)" : "rgba(18, 13, 9, 0.88)";
        g.fill();
        g.shadowBlur = 0;
        g.lineWidth = picked || hot ? 2.4 : 1.6;
        g.strokeStyle = b.ruin ? rgba(c, 0.4) : rgba(c, picked || hot ? 1 : 0.9);
        g.stroke();
        g.strokeStyle = b.ruin ? rgba(c, 0.4) : c;
        g.fillStyle = c;
        g.lineWidth = 1.8;
        g.lineCap = "round";
        g.lineJoin = "round";
        buildingGlyph(g, markOf(b, this.roleOfUnit), size * 1.05);
        // Its tier, as pips under it.
        const tier = spawnerWork(b.def)?.tier ?? 0;
        for (let i = 0; i < tier; i++) {
          g.beginPath();
          g.arc((i - (tier - 1) / 2) * 5, size + 4.5, 1.6, 0, Math.PI * 2);
          g.fillStyle = "#f6ecd9";
          g.fill();
        }
        g.restore();
      }
      // The bar: over the tile high up, over the building's own body up close.
      if (!b.ruin && (b.health < 0.999 || hot || picked || icons > 0.5)) {
        const lift = icons > 0.5 ? size + 7 : Math.max(18, 2.2 * m.metre);
        this.bar(g, p.x, p.y - lift, SIZE.bar * (b.hq ? 1.5 : 1), b.health, c);
      }
      if ((picked || hot) && icons <= 0.5) {
        // Up close, what is picked is ringed on the ground.
        g.beginPath();
        g.arc(p.x, p.y, Math.max(16, 2.6 * m.metre), 0, Math.PI * 2);
        g.lineWidth = picked ? 2 : 1.4;
        g.setLineDash([5, 4]);
        g.lineDashOffset = -m.time * 12;
        g.strokeStyle = rgba(c, picked ? 0.95 : 0.6);
        g.stroke();
        g.setLineDash([]);
      }
    }
  }

  private bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, share: number, color: string): void {
    const h = 4;
    g.fillStyle = "rgba(10, 7, 4, 0.75)";
    g.fillRect(x - w / 2 - 1, y - h / 2 - 1, w + 2, h + 2);
    g.fillStyle = share > 0.35 ? color : "#ff5a4d";
    g.fillRect(x - w / 2, y - h / 2, w * Math.max(0, Math.min(1, share)), h);
  }

  /** High up: each squad an icon by role, sized by its headcount, its count in it, its health round it. */
  private squadIcons(g: CanvasRenderingContext2D, m: OverlayModel): void {
    const k = m.lod.icons;
    if (k < 0.02) return;
    g.save();
    g.globalAlpha = k;
    g.font = "600 10px Jost, Futura, system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const s of m.squads) {
      const c = this.colorOf(m, s.team);
      const p = m.project(s.x, s.y);
      const r = Math.min(SIZE.squadMost, SIZE.squad + Math.sqrt(s.count) * SIZE.squadPer);
      g.save();
      g.translate(p.x, p.y);
      roleShape(g, s.role, r, s.heading);
      g.shadowColor = rgba(c, 0.7);
      g.shadowBlur = 8;
      g.fillStyle = rgba(c, 0.92);
      g.fill();
      g.shadowBlur = 0;
      g.lineWidth = 1.4;
      g.strokeStyle = "rgba(14, 9, 5, 0.85)";
      g.stroke();
      // Health: the arc round it.
      if (s.health < 0.995) {
        g.beginPath();
        g.arc(0, 0, r + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.health);
        g.lineWidth = 2;
        g.strokeStyle = s.health > 0.35 ? "rgba(246, 236, 217, 0.85)" : "rgba(255, 90, 77, 0.95)";
        g.stroke();
      }
      g.fillStyle = "rgba(16, 10, 6, 0.92)";
      g.strokeStyle = "rgba(16, 10, 6, 0.92)";
      g.lineWidth = 1.6;
      g.lineCap = "round";
      if (s.count > 1 && r >= 9) g.fillText(String(s.count), 0, 0.5);
      else roleGlyph(g, s.role, r * 0.95);
      g.restore();
    }
    g.restore();
  }

  /** The rally points: a flag on a short pole at each, its stance's mark in it — the player's own bright and big. */
  private rallies(g: CanvasRenderingContext2D, m: OverlayModel): void {
    for (const l of m.state.lanes) {
      const own = l.team === m.state.side;
      const c = this.colorOf(m, l.team);
      const d = m.dragging;
      const dragged = own && d !== null && d.lane === l.index;
      alongPath(l.path, this.rallyShare(m, l), this.at);
      const p = m.project(this.at.x, this.at.y);
      const hot = own && (isRally(m.hover, l.index) || dragged);
      const picked = own && isRally(m.picked, l.index);
      const r = own ? SIZE.flag * (hot || picked ? 1.15 : 1) : SIZE.flag * 0.7;
      const lift = r + 10;
      g.save();
      g.globalAlpha = own ? 1 : 0.6;
      // Its foot on the lane, a ring pulsing out of it.
      const ph = (m.time * 0.8) % 1;
      g.beginPath();
      g.ellipse(p.x, p.y, 5 + ph * 12, (5 + ph * 12) * 0.62, 0, 0, Math.PI * 2);
      g.lineWidth = 1.5;
      g.strokeStyle = rgba(c, (1 - ph) * 0.7);
      g.stroke();
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x, p.y - lift + r);
      g.lineWidth = 2;
      g.strokeStyle = "rgba(246, 236, 217, 0.9)";
      g.stroke();
      // The badge: a disc in its colour, the stance's mark in it.
      g.translate(p.x, p.y - lift);
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.shadowColor = rgba(c, 0.8);
      g.shadowBlur = hot || picked ? 16 : 9;
      g.fillStyle = "rgba(18, 12, 7, 0.92)";
      g.fill();
      g.shadowBlur = 0;
      g.lineWidth = picked ? 2.8 : 2;
      g.strokeStyle = c;
      g.stroke();
      g.strokeStyle = c;
      g.lineWidth = own ? 2.2 : 1.6;
      g.lineCap = "round";
      g.lineJoin = "round";
      stanceGlyph(g, l.stance as Stance, r);
      g.restore();
    }
  }

  /** A plan being placed: its footprint on the ground, green where it may stand, red where it may not. */
  private placing(g: CanvasRenderingContext2D, m: OverlayModel): void {
    const pl = m.placing;
    if (!pl) return;
    const p = m.project(pl.x, pl.y);
    const hw = Math.max(6, (pl.w / 2) * m.metre);
    const hh = Math.max(6, (pl.h / 2) * m.metre);
    const c = pl.ok ? "#6fe39a" : "#ff5a4d";
    g.fillStyle = rgba(c, 0.18);
    g.fillRect(p.x - hw, p.y - hh, hw * 2, hh * 2);
    g.lineWidth = 2;
    g.strokeStyle = rgba(c, 0.95);
    g.shadowColor = rgba(c, 0.8);
    g.shadowBlur = 10;
    g.strokeRect(p.x - hw, p.y - hh, hw * 2, hh * 2);
    g.shadowBlur = 0;
  }
}
