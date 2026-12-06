/**
 * Top-down 2D Canvas renderer and viewport camera for Scrim's Map Editor.
 * Renders floor/wall materials, 2.5D height shadows, covered roof hatching,
 * spawns, lamps, props, doors, regions, tool previews, and validation markers.
 */
import type { MapValidationResult } from "../maps/json-map";
import { SOLID, TILE_FLAG } from "../sim/map-types";
import { FLOOR_COLOR, WALL_COLOR } from "./palette";
import type { EditorState } from "./state";

export interface EditorViewport {
  camX: number;
  camY: number;
  zoom: number;
}

export interface CanvasOverlay {
  readonly hoverTx: number;
  readonly hoverTy: number;
  readonly rectStart: { readonly x: number; readonly y: number } | null;
  readonly validation: MapValidationResult;
}

export const MIN_ZOOM = 6;
export const MAX_ZOOM = 96;

export class EditorCanvas {
  readonly view: EditorViewport = { camX: 16, camY: 12, zoom: 24 };
  private width = 1;
  private height = 1;
  private dpr = 1;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Map Editor requires a 2D canvas context");
    this.ctx = ctx;
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = Math.max(1, Math.floor(rect.width));
    this.height = Math.max(1, Math.floor(rect.height));
    const pw = Math.floor(this.width * this.dpr);
    const ph = Math.floor(this.height * this.dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  fitMap(w: number, h: number): void {
    this.resize();
    this.view.camX = w / 2;
    this.view.camY = h / 2;
    const pad = 48;
    const zx = (this.width - pad * 2) / Math.max(1, w);
    const zy = (this.height - pad * 2) / Math.max(1, h);
    this.view.zoom = Math.max(MIN_ZOOM, Math.min(48, Math.min(zx, zy)));
  }

  centerOn(wx: number, wy: number, minZoom = 22): void {
    this.view.camX = wx;
    this.view.camY = wy;
    if (this.view.zoom < minZoom) this.view.zoom = minZoom;
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - this.width / 2) / this.view.zoom + this.view.camX,
      y: (sy - this.height / 2) / this.view.zoom + this.view.camY,
    };
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: (wx - this.view.camX) * this.view.zoom + this.width / 2,
      y: (wy - this.view.camY) * this.view.zoom + this.height / 2,
    };
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    const before = this.screenToWorld(sx, sy);
    this.view.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.view.zoom * factor));
    const after = this.screenToWorld(sx, sy);
    this.view.camX += before.x - after.x;
    this.view.camY += before.y - after.y;
  }

  render(state: EditorState, overlay: CanvasOverlay): void {
    this.resize();
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Dark ink backdrop.
    ctx.fillStyle = "#08090b";
    ctx.fillRect(0, 0, this.width, this.height);

    const z = this.view.zoom;
    const ox = this.width / 2 - this.view.camX * z;
    const oy = this.height / 2 - this.view.camY * z;

    const minX = Math.max(0, Math.floor(-ox / z));
    const maxX = Math.min(state.w - 1, Math.ceil((this.width - ox) / z));
    const minY = Math.max(0, Math.floor(-oy / z));
    const maxY = Math.min(state.h - 1, Math.ceil((this.height - oy) / z));

    // Pass 1: Floor tiles & open terrain.
    for (let y = minY; y <= maxY; y++) {
      const sy = oy + y * z;
      for (let x = minX; x <= maxX; x++) {
        const i = y * state.w + x;
        const sx = ox + x * z;
        const solid = state.solid[i]!;
        ctx.fillStyle = solid === SOLID.Floor ? (FLOOR_COLOR[state.floor[i]!] ?? "#b69868") : (WALL_COLOR[state.wall[i]!] ?? "#c29f6d");
        ctx.fillRect(sx, sy, z + 0.4, z + 0.4);
      }
    }

    // Pass 2: 2.5D solid height shadows, bevels, and roof hatching.
    for (let y = minY; y <= maxY; y++) {
      const sy = oy + y * z;
      for (let x = minX; x <= maxX; x++) {
        const i = y * state.w + x;
        const sx = ox + x * z;
        const solid = state.solid[i]!;
        const flags = state.flags[i]!;

        if (solid !== SOLID.Floor) {
          // Cast a crisp south-east shadow proportional to height.
          const drop = solid === SOLID.Low ? z * 0.12 : solid === SOLID.Wall ? z * 0.22 : z * 0.3;
          ctx.fillStyle = "rgba(8, 9, 11, 0.38)";
          ctx.fillRect(sx + z, sy + drop * 0.6, drop, z);
          ctx.fillRect(sx + drop * 0.6, sy + z, z, drop);

          // Top face tint and border.
          const pad = Math.max(1, z * 0.08);
          ctx.fillStyle = solid === SOLID.Low ? "rgba(255,255,255,0.08)" : solid === SOLID.Wall ? "rgba(18,13,8,0.16)" : "rgba(8,9,11,0.34)";
          ctx.fillRect(sx, sy, z, z);
          ctx.strokeStyle = solid === SOLID.Tall ? "rgba(252, 193, 55, 0.5)" : solid === SOLID.Wall ? "rgba(235, 228, 211, 0.32)" : "rgba(235, 228, 211, 0.2)";
          ctx.lineWidth = solid === SOLID.Tall ? 1.5 : 1;
          ctx.strokeRect(sx + 0.5, sy + 0.5, z - 1, z - 1);

          if (solid === SOLID.Tall && z >= 14) {
            ctx.strokeStyle = "rgba(252, 193, 55, 0.16)";
            ctx.lineWidth = 1;
            ctx.strokeRect(sx + pad * 2, sy + pad * 2, z - pad * 4, z - pad * 4);
          }
        }

        if ((flags & TILE_FLAG.Covered) !== 0) {
          ctx.fillStyle = "rgba(12, 18, 28, 0.34)";
          ctx.fillRect(sx, sy, z, z);
          if (z >= 10) {
            ctx.strokeStyle = "rgba(180, 210, 245, 0.35)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(sx + 2, sy + z - 2);
            ctx.lineTo(sx + z - 2, sy + 2);
            ctx.stroke();
          }
        }
      }
    }

    // Pass 3: Tile grid & 10m major grid + map frame.
    if (z >= 10) {
      ctx.strokeStyle = z >= 18 ? "rgba(8, 9, 11, 0.22)" : "rgba(8, 9, 11, 0.12)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = minX; x <= maxX + 1; x++) {
        const px = Math.round(ox + x * z) + 0.5;
        ctx.moveTo(px, oy + minY * z);
        ctx.lineTo(px, oy + (maxY + 1) * z);
      }
      for (let y = minY; y <= maxY + 1; y++) {
        const py = Math.round(oy + y * z) + 0.5;
        ctx.moveTo(ox + minX * z, py);
        ctx.lineTo(ox + (maxX + 1) * z, py);
      }
      ctx.stroke();
    }

    // Map border frame.
    ctx.strokeStyle = "rgba(252, 193, 55, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ox - 0.5, oy - 0.5, state.w * z + 1, state.h * z + 1);

    // Pass 4: Regions & entities.
    this.drawRegionsAndEntities(ctx, state, ox, oy, z);
    this.drawLampsAndProps(ctx, state, ox, oy, z);
    this.drawWaypointsAndSpawns(ctx, state, ox, oy, z);
    this.drawValidationMarkers(ctx, overlay.validation, ox, oy, z);
    this.drawToolPreview(ctx, state, overlay, ox, oy, z);
  }

  private drawRegionsAndEntities(ctx: CanvasRenderingContext2D, state: EditorState, ox: number, oy: number, z: number): void {
    for (const e of state.entities) {
      const sx = ox + e.x * z;
      const sy = oy + e.y * z;
      const p = e.params ?? {};

      if (e.kind === "site" || e.kind === "buy-zone" || e.kind === "callout" || e.kind === "base") {
        const color = e.kind === "site" ? "#ff5b47" : e.kind === "buy-zone" ? "#66d19e" : "#9db4c9";
        const rw = typeof p.w === "number" ? p.w * z : ((typeof p.radius === "number" ? p.radius : 4) * 2) * z;
        const rh = typeof p.h === "number" ? p.h * z : rw;
        ctx.save();
        ctx.fillStyle = `${color}22`;
        ctx.strokeStyle = `${color}cc`;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(sx - rw / 2, sy - rh / 2, rw, rh);
        ctx.strokeRect(sx - rw / 2, sy - rh / 2, rw, rh);
        ctx.setLineDash([]);
        if (z >= 10) {
          const text = e.kind === "site" ? `SITE ${String(p.name ?? "?")}` : e.kind === "buy-zone" ? `BUY ${p.team === 0 ? "A" : p.team === 1 ? "B" : ""}` : String(p.name ?? e.kind);
          ctx.fillStyle = color;
          ctx.font = `600 ${Math.max(10, Math.min(14, z * 0.48))}px Jost, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(text, sx, sy);
        }
        ctx.restore();
      } else if (e.kind === "door") {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(e.angle);
        ctx.fillStyle = p.def === "steel-door" ? "#7a8c9c" : "#b87a42";
        ctx.strokeStyle = "#ebe4d3";
        ctx.lineWidth = 1.2;
        ctx.fillRect(-z * 0.14, -z * 0.48, z * 0.28, z * 0.96);
        ctx.strokeRect(-z * 0.14, -z * 0.48, z * 0.28, z * 0.96);
        ctx.restore();
      } else if (e.kind === "flag") {
        const col = p.team === 0 ? "#ff7556" : "#7eaaff";
        ctx.save();
        ctx.strokeStyle = col;
        ctx.fillStyle = `${col}33`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, z * 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(sx - z * 0.12, sy - z * 0.35);
        ctx.lineTo(sx + z * 0.32, sy - z * 0.16);
        ctx.lineTo(sx - z * 0.12, sy + z * 0.04);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (e.kind === "beacon") {
        ctx.save();
        ctx.strokeStyle = "#ffe066";
        ctx.fillStyle = "rgba(255, 224, 102, 0.18)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, z * 0.75, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = "#c9d8d2";
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(3, z * 0.22), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawLampsAndProps(ctx: CanvasRenderingContext2D, state: EditorState, ox: number, oy: number, z: number): void {
    for (const l of state.lamps) {
      const sx = ox + l.x * z;
      const sy = oy + l.y * z;
      const glowR = (l.kind === "floodlight" || l.kind === "streetlight" ? 2.1 : 1.2) * z;
      const grad = ctx.createRadialGradient(sx, sy, 1, sx, sy, glowR);
      grad.addColorStop(0, "rgba(255, 196, 102, 0.42)");
      grad.addColorStop(1, "rgba(255, 179, 92, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffd980";
      ctx.strokeStyle = "#08090b";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(3, z * 0.22), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    for (const p of state.props) {
      const sx = ox + p.x * z;
      const sy = oy + p.y * z;
      if (p.prop === "rack") {
        ctx.fillStyle = "#fcc137";
        ctx.strokeStyle = "#08090b";
        ctx.lineWidth = 1.2;
        ctx.fillRect(sx - z * 0.34, sy - z * 0.18, z * 0.68, z * 0.36);
        ctx.strokeRect(sx - z * 0.34, sy - z * 0.18, z * 0.68, z * 0.36);
      } else if (p.prop === "palm") {
        ctx.fillStyle = "rgba(92, 152, 74, 0.78)";
        ctx.strokeStyle = "#2b4a23";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(sx, sy, z * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (p.prop === "well") {
        ctx.fillStyle = "#48687a";
        ctx.strokeStyle = "#d4ccb8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, z * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = p.prop === "barrel" ? "#a65a44" : "#b8afa0";
        ctx.strokeStyle = "#08090b";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(2.5, z * 0.24), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  private drawWaypointsAndSpawns(ctx: CanvasRenderingContext2D, state: EditorState, ox: number, oy: number, z: number): void {
    // Bot waypoints (subtle teal diamonds).
    for (const wp of state.waypoints) {
      const sx = ox + wp.x * z;
      const sy = oy + wp.y * z;
      const r = Math.max(2.5, z * 0.18);
      ctx.fillStyle = "rgba(110, 210, 196, 0.8)";
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx + r, sy);
      ctx.lineTo(sx, sy + r);
      ctx.lineTo(sx - r, sy);
      ctx.closePath();
      ctx.fill();
    }

    // Team spawns (coral A / cobalt B badges).
    for (const s of state.spawns) {
      const sx = ox + s.x * z;
      const sy = oy + s.y * z;
      const col = s.team === 0 ? "#ff7556" : s.team === 1 ? "#7eaaff" : "#fcc137";
      const r = Math.max(5, z * 0.36);
      ctx.fillStyle = col;
      ctx.strokeStyle = "#08090b";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (z >= 12) {
        ctx.fillStyle = "#08090b";
        ctx.font = `700 ${Math.max(9, Math.min(13, z * 0.44))}px Jost, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(s.team === 0 ? "A" : s.team === 1 ? "B" : String(s.team), sx, sy + 0.5);
      }
    }
  }

  private drawValidationMarkers(ctx: CanvasRenderingContext2D, validation: MapValidationResult, ox: number, oy: number, z: number): void {
    for (const issue of validation.errors) {
      if (issue.x === undefined || issue.y === undefined) continue;
      const sx = ox + issue.x * z;
      const sy = oy + issue.y * z;
      ctx.save();
      ctx.strokeStyle = "#ff5b47";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(8, z * 0.52), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawToolPreview(ctx: CanvasRenderingContext2D, state: EditorState, overlay: CanvasOverlay, ox: number, oy: number, z: number): void {
    const { hoverTx, hoverTy, rectStart } = overlay;
    if (!state.inside(hoverTx, hoverTy)) return;

    if (state.tool === "rect" && rectStart) {
      const x0 = Math.min(rectStart.x, hoverTx);
      const y0 = Math.min(rectStart.y, hoverTy);
      const rw = Math.abs(hoverTx - rectStart.x) + 1;
      const rh = Math.abs(hoverTy - rectStart.y) + 1;
      ctx.fillStyle = "rgba(252, 193, 55, 0.16)";
      ctx.strokeStyle = "#fcc137";
      ctx.lineWidth = 1.8;
      ctx.fillRect(ox + x0 * z, oy + y0 * z, rw * z, rh * z);
      ctx.strokeRect(ox + x0 * z, oy + y0 * z, rw * z, rh * z);
      ctx.fillStyle = "#08090b";
      ctx.fillRect(ox + x0 * z + 4, oy + y0 * z + 4, 52, 18);
      ctx.fillStyle = "#fcc137";
      ctx.font = "600 11px Martian Mono, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`${rw}x${rh}`, ox + x0 * z + 8, oy + y0 * z + 7);
      return;
    }

    if (state.tool === "brush") {
      const start = -Math.floor((state.brushSize - 1) / 2);
      const x0 = hoverTx + start;
      const y0 = hoverTy + start;
      ctx.strokeStyle = "#fcc137";
      ctx.fillStyle = "rgba(252, 193, 55, 0.14)";
      ctx.lineWidth = 1.6;
      ctx.fillRect(ox + x0 * z, oy + y0 * z, state.brushSize * z, state.brushSize * z);
      ctx.strokeRect(ox + x0 * z, oy + y0 * z, state.brushSize * z, state.brushSize * z);
      return;
    }

    // Single tile highlight for fill, eyedropper, entity, erase.
    ctx.strokeStyle = state.tool === "erase" ? "#ff5b47" : "#fcc137";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ox + hoverTx * z + 0.5, oy + hoverTy * z + 0.5, z - 1, z - 1);
  }
}
