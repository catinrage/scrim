/**
 * Transparent Hammer CAD & Gizmo Overlay sitting directly over Scrim's live
 * WebGL2 canvas (`#view`), aligned 1:1 with `camera.worldToOverlay`:
 * - Optional crisp subtle tile grid (`G` toggle) & map border frame
 * - 2.5D-projected brush footprint & rectangle preview with live wall height wireframe
 * - Crisp Hammer gizmos: directional spawn arrows, lamp light-radius preview
 *   rings & floodlight cones, translucent hatched region outlines, door arcs,
 *   weapon racks, waypoints, selection handles, and validation markers.
 */
import type { Camera } from "../client/camera";
import type { MapValidationResult } from "../maps/json-map";
import { isLampKind } from "../maps/json-map";
import { FLOOD_CONE } from "../sim/lamps/lamps";
import { PLACEMENT_KINDS, type PlacementKind } from "../sim/map-placements";
import { PROP_INFO, SOLID, SOLID_HEIGHT, STREET_ARM, TILE_FLAG } from "../sim/map-types";
import type { EditorCamera } from "./camera-controller";
import { REGION_ENTITY_KINDS, regionSizeOf, sameSelection, VEHICLE_ENTITY_KINDS, type SelectionRef } from "./selection";
import type { EditorState } from "./state";
import { mirrorTile } from "./symmetry";

export interface HammerOverlayState {
  readonly hoverTx: number;
  readonly hoverTy: number;
  readonly hoverWx: number;
  readonly hoverWy: number;
  readonly hoverRef: SelectionRef | null;
  readonly rectStart: { readonly x: number; readonly y: number } | null;
  readonly marquee?: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number } | null;
  readonly validation: MapValidationResult;
  readonly liveCam?: Camera;
  readonly time: number;
}

export class EditorOverlay {
  private width = 1;
  private height = 1;
  private dpr = 1;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Map Editor overlay requires a 2D canvas context");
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

  render(state: EditorState, camera: EditorCamera, overlay: HammerOverlayState): void {
    this.resize();
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const ppm = camera.pixelsPerMetre();
    const proj = (wx: number, wy: number, z = 0) => camera.worldToOverlay(wx, wy, z, overlay.liveCam);

    // 1. Optional subtle tile grid + crisp map boundary frame + symmetry axis line.
    if (state.showGrid) this.drawGrid(ctx, state, camera, ppm, proj);
    this.drawMapFrame(ctx, state, proj);
    if (state.symmetry !== "off") this.drawSymmetryAxis(ctx, state, proj);

    // 2. Covered roof tint when editing roof layer so indoor zones are unmistakable.
    if (state.layer === "covered" && (state.tool === "brush" || state.tool === "rect" || state.tool === "fill")) {
      this.drawCoveredOverlay(ctx, state, camera, ppm, proj);
    }

    // 3. Hammer gizmos (regions, doors/flags/beacons, lamps, props, waypoints, spawns).
    if (state.gizmos.regions) this.drawRegions(ctx, state, ppm, proj, overlay.hoverRef);
    if (state.gizmos.objects) this.drawDoorsAndProps(ctx, state, ppm, proj, overlay.hoverRef);
    if (state.gizmos.lights) this.drawLamps(ctx, state, ppm, proj, overlay.hoverRef);
    if (state.gizmos.waypoints) this.drawWaypoints(ctx, state, proj, overlay.hoverRef);
    if (state.gizmos.spawns) this.drawSpawns(ctx, state, ppm, proj, overlay.hoverRef);

    // 4. Validation markers, marquee box & active selection highlight.
    this.drawValidation(ctx, overlay.validation, ppm, proj, overlay.time);
    if (overlay.marquee) this.drawMarquee(ctx, overlay.marquee, proj);
    this.drawToolPreview(ctx, state, ppm, proj, overlay);
  }

  private drawSymmetryAxis(
    ctx: CanvasRenderingContext2D,
    state: EditorState,
    proj: (wx: number, wy: number) => { x: number; y: number },
  ): void {
    const cx = state.w / 2;
    const cy = state.h / 2;
    ctx.save();
    ctx.strokeStyle = "rgba(252, 193, 55, 0.85)";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    if (state.symmetry === "x" || state.symmetry === "point180") {
      const top = proj(cx, 0);
      const bot = proj(cx, state.h);
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(bot.x, bot.y);
      ctx.stroke();
    }
    if (state.symmetry === "y" || state.symmetry === "point180") {
      const left = proj(0, cy);
      const right = proj(state.w, cy);
      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(right.x, right.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (state.symmetry === "point180") {
      const c = proj(cx, cy);
      ctx.fillStyle = "rgba(252, 193, 55, 0.2)";
      ctx.strokeStyle = "#fcc137";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(c.x - 5, c.y);
      ctx.lineTo(c.x + 5, c.y);
      ctx.moveTo(c.x, c.y - 5);
      ctx.lineTo(c.x, c.y + 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawMarquee(
    ctx: CanvasRenderingContext2D,
    marquee: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number },
    proj: (wx: number, wy: number) => { x: number; y: number },
  ): void {
    const a = proj(Math.min(marquee.x0, marquee.x1), Math.min(marquee.y0, marquee.y1));
    const b = proj(Math.max(marquee.x0, marquee.x1), Math.max(marquee.y0, marquee.y1));
    ctx.save();
    ctx.fillStyle = "rgba(252, 193, 55, 0.12)";
    ctx.strokeStyle = "#fcc137";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawGrid(
    ctx: CanvasRenderingContext2D,
    state: EditorState,
    camera: EditorCamera,
    ppm: number,
    proj: (wx: number, wy: number, z?: number) => { x: number; y: number },
  ): void {
    const tl = camera.overlayToWorld(0, 0, 0);
    const br = camera.overlayToWorld(this.width, this.height, 0);
    const minX = Math.max(0, Math.floor(Math.min(tl.x, br.x)));
    const maxX = Math.min(state.w, Math.ceil(Math.max(tl.x, br.x)));
    const minY = Math.max(0, Math.floor(Math.min(tl.y, br.y)));
    const maxY = Math.min(state.h, Math.ceil(Math.max(tl.y, br.y)));
    if (minX > maxX || minY > maxY) return;

    // Fine 1m grid fades in cleanly when zoomed in enough.
    if (ppm >= 11) {
      const alpha = Math.min(0.18, (ppm - 10) * 0.009);
      ctx.strokeStyle = `rgba(235, 228, 211, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = minX; x <= maxX; x++) {
        if (x % 5 === 0) continue;
        const a = proj(x, minY);
        const b = proj(x, maxY);
        ctx.moveTo(Math.round(a.x) + 0.5, a.y);
        ctx.lineTo(Math.round(b.x) + 0.5, b.y);
      }
      for (let y = minY; y <= maxY; y++) {
        if (y % 5 === 0) continue;
        const a = proj(minX, y);
        const b = proj(maxX, y);
        ctx.moveTo(a.x, Math.round(a.y) + 0.5);
        ctx.lineTo(b.x, Math.round(b.y) + 0.5);
      }
      ctx.stroke();
    }

    // Major 5m grid lines.
    ctx.strokeStyle = "rgba(252, 193, 55, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.ceil(minX / 5) * 5; x <= maxX; x += 5) {
      const a = proj(x, minY);
      const b = proj(x, maxY);
      ctx.moveTo(Math.round(a.x) + 0.5, a.y);
      ctx.lineTo(Math.round(b.x) + 0.5, b.y);
    }
    for (let y = Math.ceil(minY / 5) * 5; y <= maxY; y += 5) {
      const a = proj(minX, y);
      const b = proj(maxX, y);
      ctx.moveTo(a.x, Math.round(a.y) + 0.5);
      ctx.lineTo(b.x, Math.round(b.y) + 0.5);
    }
    ctx.stroke();
  }

  private drawMapFrame(ctx: CanvasRenderingContext2D, state: EditorState, proj: (wx: number, wy: number) => { x: number; y: number }): void {
    const a = proj(0, 0);
    const b = proj(state.w, state.h);
    ctx.save();
    ctx.strokeStyle = "rgba(252, 193, 55, 0.52)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.restore();
  }

  private drawCoveredOverlay(
    ctx: CanvasRenderingContext2D,
    state: EditorState,
    camera: EditorCamera,
    ppm: number,
    proj: (wx: number, wy: number) => { x: number; y: number },
  ): void {
    const tl = camera.overlayToWorld(0, 0, 0);
    const br = camera.overlayToWorld(this.width, this.height, 0);
    const minX = Math.max(0, Math.floor(Math.min(tl.x, br.x)));
    const maxX = Math.min(state.w - 1, Math.ceil(Math.max(tl.x, br.x)));
    const minY = Math.max(0, Math.floor(Math.min(tl.y, br.y)));
    const maxY = Math.min(state.h - 1, Math.ceil(Math.max(tl.y, br.y)));
    ctx.save();
    ctx.fillStyle = "rgba(116, 178, 255, 0.16)";
    ctx.strokeStyle = "rgba(148, 200, 255, 0.42)";
    ctx.lineWidth = 1;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if ((state.flags[y * state.w + x]! & TILE_FLAG.Covered) === 0) continue;
        const p = proj(x, y);
        ctx.fillRect(p.x, p.y, ppm, ppm);
        if (ppm >= 14) {
          ctx.beginPath();
          ctx.moveTo(p.x + 2, p.y + ppm - 2);
          ctx.lineTo(p.x + ppm - 2, p.y + 2);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  private drawRegions(
    ctx: CanvasRenderingContext2D,
    state: EditorState,
    ppm: number,
    proj: (wx: number, wy: number) => { x: number; y: number },
    hoverRef: SelectionRef | null,
  ): void {
    state.entities.forEach((e, index) => {
      const ref: SelectionRef = { kind: "entity", index };
      const selected = state.isSelected(ref);
      const hovered = sameSelection(hoverRef, ref);
      const p = proj(e.x, e.y);
      const params = e.params ?? {};

      if (REGION_ENTITY_KINDS.has(e.kind)) {
        const color = e.kind === "site" ? "#ff5b47" : e.kind === "buy-zone" ? "#66d19e" : "#9db4c9";
        const { w, h } = regionSizeOf(e);
        const rw = w * ppm;
        const rh = h * ppm;
        const x0 = p.x - rw / 2;
        const y0 = p.y - rh / 2;

        ctx.save();
        ctx.fillStyle = selected ? `${color}2e` : hovered ? `${color}24` : `${color}16`;
        ctx.fillRect(x0, y0, rw, rh);

        // Diagonal Hammer hatch clipped to region box.
        ctx.beginPath();
        ctx.rect(x0, y0, rw, rh);
        ctx.clip();
        ctx.strokeStyle = `${color}${selected ? "44" : "24"}`;
        ctx.lineWidth = 1;
        const step = 12;
        ctx.beginPath();
        for (let d = -rh; d < rw + rh; d += step) {
          ctx.moveTo(x0 + d, y0);
          ctx.lineTo(x0 + d - rh, y0 + rh);
        }
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = selected ? "#fcc137" : `${color}${hovered ? "ee" : "bb"}`;
        ctx.lineWidth = selected ? 2.2 : 1.5;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(x0, y0, rw, rh);
        ctx.setLineDash([]);

        // Crisp label pill.
        const text = e.kind === "site"
          ? `SITE ${String(params.name ?? "?")}`
          : e.kind === "buy-zone"
            ? `BUY ${params.team === 0 ? "A" : params.team === 1 ? "B" : ""}`
            : String(params.name ?? e.kind).toUpperCase();
        this.drawPillLabel(ctx, p.x, p.y, text, selected ? "#fcc137" : color);
        ctx.restore();
      } else if (e.kind === "flag") {
        const col = params.team === 0 ? "#ff7556" : "#7eaaff";
        ctx.save();
        const r = Math.max(9, ppm * 0.55);
        ctx.fillStyle = `${col}2e`;
        ctx.strokeStyle = selected ? "#fcc137" : col;
        ctx.lineWidth = selected ? 2.4 : 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(p.x - 3, p.y - 6);
        ctx.lineTo(p.x + 7, p.y - 2);
        ctx.lineTo(p.x - 3, p.y + 2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (e.kind === "beacon") {
        ctx.save();
        ctx.strokeStyle = selected ? "#ffffff" : "#ffe066";
        ctx.fillStyle = "rgba(255, 224, 102, 0.16)";
        ctx.lineWidth = selected ? 2.4 : 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(10, ppm * 0.65), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (params.name) this.drawPillLabel(ctx, p.x, p.y - Math.max(16, ppm * 0.8), String(params.name), "#ffe066");
        ctx.restore();
      }
    });
  }

  private drawDoorsAndProps(
    ctx: CanvasRenderingContext2D,
    state: EditorState,
    ppm: number,
    proj: (wx: number, wy: number) => { x: number; y: number },
    hoverRef: SelectionRef | null,
  ): void {
    // Doors & Vehicles
    state.entities.forEach((e, index) => {
      const ref: SelectionRef = { kind: "entity", index };
      const selected = state.isSelected(ref);
      const hovered = sameSelection(hoverRef, ref);
      if (e.kind === "door") {
        const p = proj(e.x, e.y);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(e.angle);
        const len = Math.max(14, ppm * 0.96);
        const thick = Math.max(4, ppm * 0.22);
        ctx.strokeStyle = selected ? "#fcc137" : hovered ? "#ffffff" : "rgba(235, 228, 211, 0.72)";
        ctx.fillStyle = e.params?.def === "steel-door" ? "rgba(122, 140, 156, 0.55)" : "rgba(184, 122, 66, 0.55)";
        ctx.lineWidth = selected ? 2 : 1.2;
        ctx.fillRect(-thick / 2, -len / 2, thick, len);
        ctx.strokeRect(-thick / 2, -len / 2, thick, len);
        // Swing arc indicator.
        if (selected || hovered) {
          ctx.strokeStyle = "rgba(252, 193, 55, 0.55)";
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.arc(0, -len / 2, len, Math.PI / 2, 0, true);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      } else if (VEHICLE_ENTITY_KINDS.has(e.kind)) {
        const def = PLACEMENT_KINDS[e.kind as PlacementKind];
        const len = Math.max(18, (def?.length || 4.5) * ppm);
        const wid = Math.max(10, (def?.width || 2.0) * ppm);
        const p = proj(e.x, e.y);
        const col = e.kind === "humvee" ? "#7f9968" : e.kind === "quad" ? "#e3b859" : "#d99252";
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(e.angle);
        ctx.fillStyle = selected ? "rgba(252, 193, 55, 0.22)" : `${col}2e`;
        ctx.strokeStyle = selected ? "#fcc137" : hovered ? "#ffffff" : col;
        ctx.lineWidth = selected ? 2.4 : 1.5;
        ctx.fillRect(-len / 2, -wid / 2, len, wid);
        ctx.strokeRect(-len / 2, -wid / 2, len, wid);
        // Forward nose chevron.
        ctx.fillStyle = selected ? "#fcc137" : col;
        ctx.beginPath();
        ctx.moveTo(len / 2 - 2, 0);
        ctx.lineTo(len / 2 - 9, -wid * 0.28);
        ctx.lineTo(len / 2 - 9, wid * 0.28);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        if (selected || hovered || ppm >= 16) {
          this.drawPillLabel(ctx, p.x, p.y - Math.max(14, wid * 0.65), e.kind.toUpperCase(), selected ? "#fcc137" : col);
        }
      }
    });

    // Props (subtle CAD handles so the real 3D WebGL2 prop stays the hero!)
    state.props.forEach((prop, index) => {
      const ref: SelectionRef = { kind: "prop", index };
      const selected = state.isSelected(ref);
      const hovered = sameSelection(hoverRef, ref);
      const showDetail = selected || hovered || state.tool === "select" || state.tool === "entity";
      if (!showDetail) return;
      const p = proj(prop.x, prop.y);
      const r = Math.max(6, (prop.prop === "well" ? 0.65 : prop.prop === "palm" ? 0.5 : 0.36) * ppm);
      ctx.save();
      ctx.strokeStyle = selected ? "#fcc137" : hovered ? "#ffffff" : "rgba(235, 228, 211, 0.38)";
      ctx.lineWidth = selected ? 2.2 : 1.1;
      if (prop.prop === "rack") {
        ctx.translate(p.x, p.y);
        ctx.rotate(prop.rot ?? 0);
        ctx.strokeRect(-r * 1.1, -r * 0.55, r * 2.2, r * 1.1);
        ctx.restore();
        if (selected || hovered) this.drawPillLabel(ctx, p.x, p.y - r - 10, `RACK · ${prop.weapon ?? "default"}`, "#fcc137");
        return;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
      if (selected || hovered) {
        const a = prop.rot ?? 0;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + Math.cos(a) * (r + 8), p.y + Math.sin(a) * (r + 8));
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  private drawLamps(
    ctx: CanvasRenderingContext2D,
    state: EditorState,
    ppm: number,
    proj: (wx: number, wy: number) => { x: number; y: number },
    hoverRef: SelectionRef | null,
  ): void {
    state.lamps.forEach((l, index) => {
      const ref: SelectionRef = { kind: "lamp", index };
      const selected = state.isSelected(ref);
      const hovered = sameSelection(hoverRef, ref);
      const p = proj(l.x, l.y);
      const info = PROP_INFO[l.kind].light;
      const rot = l.rot ?? 0;
      const scale = l.scale ?? 1;

      ctx.save();
      // Light radius preview ring on selected or hovered lamp.
      if (info && (selected || hovered)) {
        const radPx = info.radius * scale * ppm;
        const center = l.kind === "streetlight"
          ? proj(l.x + Math.cos(rot) * STREET_ARM * scale, l.y + Math.sin(rot) * STREET_ARM * scale)
          : p;

        if (l.kind === "floodlight") {
          ctx.fillStyle = "rgba(255, 224, 150, 0.09)";
          ctx.strokeStyle = selected ? "rgba(252, 193, 55, 0.85)" : "rgba(255, 224, 150, 0.55)";
          ctx.lineWidth = selected ? 1.8 : 1.2;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.arc(p.x, p.y, radPx * 1.15, rot - FLOOD_CONE.outer, rot + FLOOD_CONE.outer);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.fillStyle = "rgba(255, 196, 102, 0.06)";
          ctx.strokeStyle = selected ? "rgba(252, 193, 55, 0.85)" : "rgba(255, 196, 102, 0.5)";
          ctx.lineWidth = selected ? 1.8 : 1.2;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.arc(center.x, center.y, radPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
          if (l.kind === "streetlight") {
            ctx.strokeStyle = "#ffd980";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(center.x, center.y);
            ctx.stroke();
          }
        }
      }

      // Crisp Hammer bulb gizmo.
      const r = selected ? 7 : hovered ? 6 : 4.5;
      ctx.fillStyle = selected ? "#fcc137" : "#ffd980";
      ctx.strokeStyle = "#08090b";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (selected) {
        ctx.strokeStyle = "#fcc137";
        ctx.lineWidth = 1.6;
        ctx.strokeRect(p.x - 11, p.y - 11, 22, 22);
      }
      ctx.restore();
    });
  }

  private drawWaypoints(
    ctx: CanvasRenderingContext2D,
    state: EditorState,
    proj: (wx: number, wy: number) => { x: number; y: number },
    hoverRef: SelectionRef | null,
  ): void {
    state.waypoints.forEach((wp, index) => {
      const ref: SelectionRef = { kind: "waypoint", index };
      const selected = state.isSelected(ref);
      const hovered = sameSelection(hoverRef, ref);
      const p = proj(wp.x, wp.y);
      const r = selected ? 7 : hovered ? 6 : 4.5;
      ctx.save();
      ctx.fillStyle = selected ? "#fcc137" : "rgba(110, 210, 196, 0.85)";
      ctx.strokeStyle = "#08090b";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x + r, p.y);
      ctx.lineTo(p.x, p.y + r);
      ctx.lineTo(p.x - r, p.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });
  }

  private drawSpawns(
    ctx: CanvasRenderingContext2D,
    state: EditorState,
    ppm: number,
    proj: (wx: number, wy: number) => { x: number; y: number },
    hoverRef: SelectionRef | null,
  ): void {
    state.spawns.forEach((s, index) => {
      const ref: SelectionRef = { kind: "spawn", index };
      const selected = state.isSelected(ref);
      const hovered = sameSelection(hoverRef, ref);
      const p = proj(s.x, s.y);
      const col = s.team === 0 ? "#ff7556" : s.team === 1 ? "#7eaaff" : "#fcc137";
      const angle = s.angle ?? Math.atan2(state.h / 2 - s.y, state.w / 2 - s.x);
      const r = Math.max(7, Math.min(13, ppm * 0.34));

      ctx.save();
      // Directional facing arrow.
      const tipX = p.x + Math.cos(angle) * (r + 10);
      const tipY = p.y + Math.sin(angle) * (r + 10);
      ctx.strokeStyle = selected ? "#fcc137" : col;
      ctx.lineWidth = selected ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      // Arrowhead chevron.
      const wing = 5.5;
      ctx.fillStyle = selected ? "#fcc137" : col;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - Math.cos(angle - 0.55) * wing, tipY - Math.sin(angle - 0.55) * wing);
      ctx.lineTo(tipX - Math.cos(angle + 0.55) * wing, tipY - Math.sin(angle + 0.55) * wing);
      ctx.closePath();
      ctx.fill();

      // Team badge disc.
      ctx.fillStyle = col;
      ctx.strokeStyle = selected ? "#fcc137" : hovered ? "#ffffff" : "#08090b";
      ctx.lineWidth = selected ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#08090b";
      ctx.font = `700 ${Math.max(9, Math.min(12, r * 1.15))}px Jost, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(s.team === 0 ? "A" : s.team === 1 ? "B" : String(s.team), p.x, p.y + 0.5);
      ctx.restore();
    });
  }

  private drawValidation(
    ctx: CanvasRenderingContext2D,
    validation: MapValidationResult,
    ppm: number,
    proj: (wx: number, wy: number) => { x: number; y: number },
    time: number,
  ): void {
    const pulse = 0.7 + 0.3 * Math.sin(time * 5);
    for (const issue of validation.errors) {
      if (issue.x === undefined || issue.y === undefined) continue;
      const p = proj(issue.x, issue.y);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 91, 71, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(10, ppm * 0.55), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawToolPreview(
    ctx: CanvasRenderingContext2D,
    state: EditorState,
    ppm: number,
    proj: (wx: number, wy: number, z?: number) => { x: number; y: number },
    overlay: HammerOverlayState,
  ): void {
    const { hoverTx, hoverTy, rectStart } = overlay;
    if (!state.inside(hoverTx, hoverTy)) return;

    if (state.tool === "select") return;

    if (state.tool === "rect" && rectStart) {
      const x0 = Math.min(rectStart.x, hoverTx);
      const y0 = Math.min(rectStart.y, hoverTy);
      const x1 = Math.max(rectStart.x, hoverTx) + 1;
      const y1 = Math.max(rectStart.y, hoverTy) + 1;
      const z = state.layer === "solid" ? (SOLID_HEIGHT[state.solidValue] ?? 0) : state.layer === "wall" ? SOLID_HEIGHT[SOLID.Wall]! : 0;
      this.drawBox3D(ctx, x0, y0, x1, y1, z, "#fcc137", proj);
      if (state.symmetry !== "off") {
        const m0 = mirrorTile(x0, y0, state.w, state.h, state.symmetry);
        const m1 = mirrorTile(x1 - 1, y1 - 1, state.w, state.h, state.symmetry);
        if (m0 && m1) {
          const mx0 = Math.min(m0.tx, m1.tx);
          const my0 = Math.min(m0.ty, m1.ty);
          const mx1 = Math.max(m0.tx, m1.tx) + 1;
          const my1 = Math.max(m0.ty, m1.ty) + 1;
          this.drawBox3D(ctx, mx0, my0, mx1, my1, z, "rgba(252, 193, 55, 0.65)", proj);
        }
      }
      const labelPos = proj(x0, y0, z);
      this.drawPillLabel(ctx, labelPos.x + 28, labelPos.y + 12, `${x1 - x0}×${y1 - y0} m`, "#fcc137");
      return;
    }

    if (state.tool === "brush") {
      const start = -Math.floor((state.brushSize - 1) / 2);
      const x0 = hoverTx + start;
      const y0 = hoverTy + start;
      const z = state.layer === "solid" ? (SOLID_HEIGHT[state.solidValue] ?? 0) : state.layer === "wall" ? SOLID_HEIGHT[SOLID.Wall]! : 0;
      this.drawBox3D(ctx, x0, y0, x0 + state.brushSize, y0 + state.brushSize, z, "#fcc137", proj);
      if (state.symmetry !== "off") {
        const m0 = mirrorTile(x0, y0, state.w, state.h, state.symmetry);
        const m1 = mirrorTile(x0 + state.brushSize - 1, y0 + state.brushSize - 1, state.w, state.h, state.symmetry);
        if (m0 && m1) {
          this.drawBox3D(
            ctx,
            Math.min(m0.tx, m1.tx),
            Math.min(m0.ty, m1.ty),
            Math.max(m0.tx, m1.tx) + 1,
            Math.max(m0.ty, m1.ty) + 1,
            z,
            "rgba(252, 193, 55, 0.65)",
            proj,
          );
        }
      }
      return;
    }

    if (state.tool === "entity") {
      const p = proj(hoverTx + 0.5, hoverTy + 0.5);
      ctx.save();
      if (isLampKind(state.entityKind)) {
        const info = PROP_INFO[state.entityKind].light;
        if (info) {
          ctx.strokeStyle = "rgba(252, 193, 55, 0.45)";
          ctx.setLineDash([5, 4]);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(p.x, p.y, info.radius * ppm, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else if (state.entityKind === "site" || state.entityKind === "buy-zone" || state.entityKind === "callout") {
        const rw = state.entityRegionW * ppm;
        const rh = state.entityRegionH * ppm;
        ctx.strokeStyle = "#fcc137";
        ctx.fillStyle = "rgba(252, 193, 55, 0.1)";
        ctx.setLineDash([5, 4]);
        ctx.fillRect(p.x - rw / 2, p.y - rh / 2, rw, rh);
        ctx.strokeRect(p.x - rw / 2, p.y - rh / 2, rw, rh);
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = "#fcc137";
      ctx.lineWidth = 1.6;
      const a = proj(hoverTx, hoverTy);
      const b = proj(hoverTx + 1, hoverTy + 1);
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      const mirrored = mirrorTile(hoverTx, hoverTy, state.w, state.h, state.symmetry);
      if (mirrored) {
        const ma = proj(mirrored.tx, mirrored.ty);
        const mb = proj(mirrored.tx + 1, mirrored.ty + 1);
        ctx.strokeStyle = "rgba(252, 193, 55, 0.65)";
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(ma.x, ma.y, mb.x - ma.x, mb.y - ma.y);
        ctx.setLineDash([]);
      }
      ctx.restore();
      return;
    }

    // Fill, eyedropper, erase single-tile cursor.
    this.drawBox3D(ctx, hoverTx, hoverTy, hoverTx + 1, hoverTy + 1, 0, state.tool === "erase" ? "#ff5b47" : "#fcc137", proj);
    if (state.symmetry !== "off" && (state.tool === "erase" || state.tool === "fill")) {
      const mirrored = mirrorTile(hoverTx, hoverTy, state.w, state.h, state.symmetry);
      if (mirrored) {
        this.drawBox3D(ctx, mirrored.tx, mirrored.ty, mirrored.tx + 1, mirrored.ty + 1, 0, state.tool === "erase" ? "rgba(255, 91, 71, 0.65)" : "rgba(252, 193, 55, 0.65)", proj);
      }
    }
  }

  /** Draw a 2.5D perspective-projected wireframe block aligned to Scrim's raycast wall height `z`. */
  private drawBox3D(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z: number,
    color: string,
    proj: (wx: number, wy: number, z?: number) => { x: number; y: number },
  ): void {
    const b0 = proj(x0, y0, 0);
    const b1 = proj(x1, y0, 0);
    const b2 = proj(x1, y1, 0);
    const b3 = proj(x0, y1, 0);
    ctx.save();
    ctx.fillStyle = color === "#ff5b47" ? "rgba(255, 91, 71, 0.16)" : "rgba(252, 193, 55, 0.14)";
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(b0.x, b0.y);
    ctx.lineTo(b1.x, b1.y);
    ctx.lineTo(b2.x, b2.y);
    ctx.lineTo(b3.x, b3.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (z > 0.05) {
      const t0 = proj(x0, y0, z);
      const t1 = proj(x1, y0, z);
      const t2 = proj(x1, y1, z);
      const t3 = proj(x0, y1, z);
      ctx.strokeStyle = "rgba(252, 193, 55, 0.72)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(b0.x, b0.y);
      ctx.lineTo(t0.x, t0.y);
      ctx.moveTo(b1.x, b1.y);
      ctx.lineTo(t1.x, t1.y);
      ctx.moveTo(b2.x, b2.y);
      ctx.lineTo(t2.x, t2.y);
      ctx.moveTo(b3.x, b3.y);
      ctx.lineTo(t3.x, t3.y);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(t0.x, t0.y);
      ctx.lineTo(t1.x, t1.y);
      ctx.lineTo(t2.x, t2.y);
      ctx.lineTo(t3.x, t3.y);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPillLabel(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string): void {
    ctx.font = "600 10px Martian Mono, monospace";
    const tw = ctx.measureText(text).width;
    const pw = tw + 10;
    const ph = 16;
    ctx.fillStyle = "rgba(8, 9, 11, 0.86)";
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.fillRect(x - pw / 2, y - ph / 2, pw, ph);
    ctx.strokeRect(x - pw / 2, y - ph / 2, pw, ph);
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + 0.5);
  }
}
