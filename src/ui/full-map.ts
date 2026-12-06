/**
 * Toggleable full-map overview screen (`M` key, M16/M17):
 * Renders a cached high-contrast biome terrain canvas (768 × 768 built in ~5 ms via ImageData)
 * overlaid live with POI callout names, transport plane path, current & next shrinking safe-zone
 * circles, airdrop markers, and the player's live position & heading arrow.
 */
import { brStateOf } from "../sim/br/types";
import type { GameMap } from "../sim/game-map";
import type { KnownSoldier } from "../sim/known";
import { FLOOR, SOLID } from "../sim/map-types";
import type { SimView } from "../sim/view";
import { el, show } from "./dom";

/** Packed ABGR little-endian RGB colors per FloorMaterial for crisp biome readability. */
function abgr(r: number, g: number, b: number): number {
  return (255 << 24) | (b << 16) | (g << 8) | r;
}

const FLOOR_COLORS: Readonly<Record<number, number>> = {
  [FLOOR.sand]: abgr(198, 166, 114),
  [FLOOR.earth]: abgr(132, 108, 76),
  [FLOOR.paving]: abgr(166, 154, 134),
  [FLOOR.stone]: abgr(130, 124, 112),
  [FLOOR.planks]: abgr(148, 108, 66),
  [FLOOR.asphalt]: abgr(64, 66, 70),
  [FLOOR.concrete]: abgr(148, 148, 144),
  [FLOOR.gravel]: abgr(142, 132, 114),
  [FLOOR.grass]: abgr(86, 122, 64),
  [FLOOR.mud]: abgr(102, 82, 56),
  [FLOOR.metal]: abgr(112, 124, 134),
  [FLOOR.brick]: abgr(152, 94, 68),
  [FLOOR.shallow]: abgr(68, 148, 174),
  [FLOOR.deep]: abgr(28, 76, 118),
};

const SOLID_LOW = abgr(74, 66, 56);
const SOLID_WALL = abgr(44, 40, 36);
const SOLID_TALL = abgr(32, 30, 28);

/** Build a cached offscreen terrain canvas for `map` (1 px per tile, ~4 ms for 768 × 768). */
export function buildFullMapTerrain(map: GameMap): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = map.w;
  c.height = map.h;
  const g = c.getContext("2d");
  if (!g) return null;
  const img = g.createImageData(map.w, map.h);
  const px = new Uint32Array(img.data.buffer);
  const { solid, floor, w, h } = map.data;
  const n = w * h;
  for (let i = 0; i < n; i++) {
    const s = solid[i]!;
    if (s === SOLID.Floor) {
      px[i] = FLOOR_COLORS[floor[i]!] ?? FLOOR_COLORS[FLOOR.sand]!;
    } else if (s === SOLID.Low) {
      px[i] = SOLID_LOW;
    } else if (s === SOLID.Wall) {
      px[i] = SOLID_WALL;
    } else {
      px[i] = SOLID_TALL;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

export class FullMapView {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private terrain: HTMLCanvasElement | null = null;
  private builtFor: GameMap | null = null;
  private _open = false;

  constructor(mount: HTMLElement) {
    this.root = el("section", "full-map");
    this.root.dataset.ui = "full-map";
    this.root.setAttribute("aria-label", "Tactical Map");
    this.root.hidden = true;
    const frame = el("div", "full-map-frame");
    this.canvas = el("canvas", "full-map-canvas");
    const foot = el("div", "full-map-foot", "RIVERBEND · 768 × 768 m · PRESS M OR ESC TO CLOSE");
    frame.append(this.canvas, foot);
    this.root.append(frame);
    mount.append(this.root);
    this.g = this.canvas.getContext("2d");
  }

  get open(): boolean {
    return this._open;
  }

  setOpen(on: boolean): void {
    this._open = on;
    show(this.root, on);
  }

  toggle(): boolean {
    this.setOpen(!this._open);
    return this._open;
  }

  render(sim: SimView, me: KnownSoldier | undefined): void {
    if (!this._open) return;
    const g = this.g;
    if (!g) return;
    const map = sim.map;
    if (this.builtFor !== map) {
      this.builtFor = map;
      this.terrain = buildFullMapTerrain(map);
    }
    const size = 720;
    if (this.canvas.width !== size || this.canvas.height !== size) {
      this.canvas.width = size;
      this.canvas.height = size;
    }
    const scale = size / Math.max(map.w, map.h);
    const ox = (size - map.w * scale) / 2;
    const oy = (size - map.h * scale) / 2;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#0e1216";
    g.fillRect(0, 0, size, size);

    g.save();
    g.translate(ox, oy);
    g.scale(scale, scale);

    if (this.terrain) {
      g.imageSmoothingEnabled = true;
      g.drawImage(this.terrain, 0, 0, map.w, map.h);
    }

    // Subtle coordinate grid (128 m cells).
    g.strokeStyle = "rgba(255, 255, 255, 0.08)";
    g.lineWidth = 1 / scale;
    g.beginPath();
    for (let x = 128; x < map.w; x += 128) {
      g.moveTo(x, 0);
      g.lineTo(x, map.h);
    }
    for (let y = 128; y < map.h; y += 128) {
      g.moveTo(0, y);
      g.lineTo(map.w, y);
    }
    g.stroke();

    const st = brStateOf(sim.state);
    if (st) {
      // Shaded danger outside current safe zone (even-odd fill).
      g.save();
      g.beginPath();
      g.rect(0, 0, map.w, map.h);
      if (st.zone.radius > 0) g.arc(st.zone.x, st.zone.y, st.zone.radius, 0, Math.PI * 2, true);
      g.fillStyle = "rgba(38, 86, 198, 0.28)";
      g.fill("evenodd");
      g.restore();

      // Current safe zone glowing border.
      if (st.zone.radius > 0) {
        g.beginPath();
        g.arc(st.zone.x, st.zone.y, st.zone.radius, 0, Math.PI * 2);
        g.strokeStyle = "rgba(110, 200, 255, 0.95)";
        g.lineWidth = 2.6 / scale;
        g.stroke();
      }
      // Next safe zone dashed white circle.
      if (st.zone.nextRadius > 0) {
        g.save();
        g.setLineDash([7 / scale, 5 / scale]);
        g.beginPath();
        g.arc(st.zone.nextX, st.zone.nextY, st.zone.nextRadius, 0, Math.PI * 2);
        g.strokeStyle = "rgba(255, 255, 255, 0.9)";
        g.lineWidth = 1.8 / scale;
        g.stroke();
        g.restore();
      }

      // Plane flight line and active plane icon.
      if (st.plane.active) {
        g.save();
        g.setLineDash([8 / scale, 6 / scale]);
        g.beginPath();
        g.moveTo(st.plane.startX, st.plane.startY);
        g.lineTo(st.plane.endX, st.plane.endY);
        g.strokeStyle = "rgba(255, 214, 120, 0.85)";
        g.lineWidth = 2 / scale;
        g.stroke();
        g.restore();

        g.save();
        g.translate(st.plane.x, st.plane.y);
        g.rotate(st.plane.angle);
        const s = 9 / scale;
        g.fillStyle = "#ffe08a";
        g.beginPath();
        g.moveTo(s * 1.3, 0);
        g.lineTo(-s, s * 0.9);
        g.lineTo(-s * 0.4, 0);
        g.lineTo(-s, -s * 0.9);
        g.closePath();
        g.fill();
        g.restore();
      }

      // Airdrop crates.
      for (const d of st.airdrops) {
        const s = 5.5 / scale;
        g.save();
        g.translate(d.x, d.y);
        g.fillStyle = d.landed ? "#ffd25a" : "#ff8642";
        g.strokeStyle = "#16120c";
        g.lineWidth = 1.5 / scale;
        g.beginPath();
        g.moveTo(0, -s);
        g.lineTo(s, 0);
        g.lineTo(0, s);
        g.lineTo(-s, 0);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
      }
    }

    // POI callout labels.
    g.font = `600 ${Math.round(11 / scale)}px Jost, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const e of map.data.entities) {
      if (e.kind !== "callout" || typeof e.params?.name !== "string") continue;
      const label = e.params.name.toUpperCase();
      g.lineWidth = 3 / scale;
      g.strokeStyle = "rgba(10, 12, 16, 0.85)";
      g.strokeText(label, e.x, e.y);
      g.fillStyle = "rgba(255, 240, 206, 0.95)";
      g.fillText(label, e.x, e.y);
    }

    // Local player arrow.
    if (me && me.alive) {
      g.save();
      g.translate(me.x, me.y);
      g.rotate(me.aim);
      const s = 8 / scale;
      g.fillStyle = "#ffcf66";
      g.strokeStyle = "#141008";
      g.lineWidth = 1.6 / scale;
      g.beginPath();
      g.moveTo(s * 1.25, 0);
      g.lineTo(-s * 0.85, s * 0.78);
      g.lineTo(-s * 0.4, 0);
      g.lineTo(-s * 0.85, -s * 0.78);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }

    g.restore();
  }

  dispose(): void {
    this.root.remove();
  }
}
