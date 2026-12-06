/**
 * Viewport pointer and keyboard controller for Scrim Hammer:
 * - Smooth pan (middle/right drag, Space+drag, WASD/Arrows) & mouse-wheel zoom
 * - Select/Move/Rotate/Delete (`V`, drag, Shift snap, `R` rotate, `Del` delete)
 * - Live tile painting (`B` brush, `M` rect, `K` flood fill, `I` dropper, `X` erase)
 * - Entity placement (`E`), Grid toggle (`G`), Test Play (`F5`), Return (`F9`).
 */
import type { Camera } from "../client/camera";
import { SOLID } from "../sim/map-types";
import type { EditorCamera } from "./camera-controller";
import { objectPosition, selectionKey, type SelectionRef } from "./selection";
import type { EditorState, EditorTileUpdate, EditorTool } from "./state";
import { symmetryTiles } from "./symmetry";

export interface EditorInputHooks {
  readonly isOpen: () => boolean;
  readonly inTestPlay: () => boolean;
  readonly liveCamera: () => Camera | undefined;
  onTilesEdited(updates: readonly EditorTileUpdate[]): void;
  onPropDragged(ref: SelectionRef): void;
  onSceneChanged(): void;
  onSelectionChanged(): void;
  onSyncHeader(): void;
  onSyncRail(): void;
  onSyncStatus(): void;
  onToggleGrid(): void;
  onToggleSymmetry(): void;
  onClipboard?(action: "copy" | "paste" | "duplicate", count: number): void;
  onUndo(): void;
  onRedo(): void;
  onSave?(): void;
  onTestPlay(): void;
  onReturnFromTestPlay(): void;
  onEscape(): void;
  onFit(): void;
}

export class EditorInput {
  hoverTx = -1;
  hoverTy = -1;
  hoverWx = 0;
  hoverWy = 0;
  hoverRef: SelectionRef | null = null;
  rectStart: { x: number; y: number } | null = null;
  marquee: { x0: number; y0: number; x1: number; y1: number } | null = null;

  private spaceHeld = false;
  private shiftHeld = false;
  private readonly panKeys = new Set<string>();
  private panning = false;
  private panButton = -1;
  private panLastX = 0;
  private panLastY = 0;
  private panStartX = 0;
  private panStartY = 0;
  private panMoved = false;
  private painting = false;
  private lastPaintKey = "";
  private draggingSel = false;
  private dragStartWx = 0;
  private dragStartWy = 0;
  private dragAnchors = new Map<string, { readonly x: number; readonly y: number }>();
  private dragMoved = false;
  private dragUndoPushed = false;

  constructor(
    private readonly state: EditorState,
    private readonly camera: EditorCamera,
    private readonly canvas: HTMLCanvasElement,
    private readonly hooks: EditorInputHooks,
  ) {
    this.bindCanvas(canvas);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
  }

  reset(): void {
    this.panKeys.clear();
    this.spaceHeld = false;
    this.shiftHeld = false;
    this.panning = false;
    this.painting = false;
    this.draggingSel = false;
    this.dragAnchors.clear();
    this.dragMoved = false;
    this.dragUndoPushed = false;
    this.rectStart = null;
    this.marquee = null;
    this.lastPaintKey = "";
  }

  dispose(): void {
    this.reset();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
  }

  /** Apply smooth WASD / Arrow panning for the current animation frame. Returns true if target moved. */
  stepPan(dt: number): boolean {
    let vx = 0;
    let vy = 0;
    if (this.panKeys.has("KeyW") || this.panKeys.has("ArrowUp")) vy -= 1;
    if (this.panKeys.has("KeyS") || this.panKeys.has("ArrowDown")) vy += 1;
    if (this.panKeys.has("KeyA") || this.panKeys.has("ArrowLeft")) vx -= 1;
    if (this.panKeys.has("KeyD") || this.panKeys.has("ArrowRight")) vx += 1;
    return this.camera.panByKeys(vx, vy, dt, this.shiftHeld);
  }

  private worldAt(clientX: number, clientY: number): { x: number; y: number; sx: number; sy: number } {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const w = this.camera.overlayToWorld(sx, sy, 0, this.hooks.liveCamera());
    return { x: w.x, y: w.y, sx, sy };
  }

  private bindCanvas(canvas: HTMLCanvasElement): void {
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const notches = Math.sign(e.deltaY) * Math.min(3, Math.max(0.65, Math.abs(e.deltaY) / 100));
        this.camera.zoomBy(notches, e.clientX - rect.left, e.clientY - rect.top);
        this.hooks.onSyncStatus();
      },
      { passive: false },
    );

    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      const pt = this.worldAt(e.clientX, e.clientY);
      const tx = Math.floor(pt.x);
      const ty = Math.floor(pt.y);
      this.hoverWx = pt.x;
      this.hoverWy = pt.y;
      this.hoverTx = tx;
      this.hoverTy = ty;

      if (e.button === 1 || e.button === 2 || (e.button === 0 && this.spaceHeld)) {
        this.panning = true;
        this.panButton = e.button;
        this.panStartX = this.panLastX = pt.sx;
        this.panStartY = this.panLastY = pt.sy;
        this.panMoved = false;
        this.updateCursor();
        return;
      }

      if (e.button !== 0) return;
      const tool = this.state.tool;

      if (tool === "select") {
        const hitRadius = Math.max(0.65, 16 / Math.max(6, this.camera.pixelsPerMetre()));
        const hit = this.state.pickAt(pt.x, pt.y, hitRadius);
        if (e.shiftKey) {
          if (hit) {
            this.state.toggleSelectAt(pt.x, pt.y, hitRadius);
            this.hooks.onSelectionChanged();
          } else {
            this.marquee = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
          }
          this.hooks.onSyncStatus();
          return;
        }
        if (hit) {
          const already = this.state.isSelected(hit);
          if (!already) {
            this.state.selected = hit;
            this.hooks.onSelectionChanged();
          }
          this.dragAnchors.clear();
          for (const ref of this.state.selection) {
            const pos = objectPosition(this.state, ref);
            if (pos) this.dragAnchors.set(selectionKey(ref), pos);
          }
          if (this.dragAnchors.size > 0) {
            this.draggingSel = true;
            this.dragMoved = false;
            this.dragUndoPushed = false;
            this.dragStartWx = pt.x;
            this.dragStartWy = pt.y;
          }
        } else if (this.state.selection.length > 0) {
          this.state.selected = null;
          this.hooks.onSelectionChanged();
        }
        this.hooks.onSyncStatus();
        return;
      }

      if (!this.state.inside(tx, ty)) return;

      if (tool === "brush") {
        this.state.pushUndo();
        this.painting = true;
        this.lastPaintKey = `${tx},${ty}`;
        const updates = this.state.paintAtCollect(tx, ty);
        if (updates.length > 0) this.hooks.onTilesEdited(updates);
        this.hooks.onSyncHeader();
      } else if (tool === "rect") {
        this.rectStart = { x: tx, y: ty };
      } else if (tool === "fill") {
        const updates = this.state.floodFillCollect(tx, ty);
        if (updates.length > 0) {
          this.hooks.onTilesEdited(updates);
          this.hooks.onSyncHeader();
        }
      } else if (tool === "eyedropper") {
        if (this.state.eyedrop(tx, ty)) this.hooks.onSyncRail();
      } else if (tool === "entity") {
        const isTileCover = this.state.entityKind === "crate" || this.state.entityKind === "sandbag";
        if (this.state.placeEntity(tx, ty)) {
          if (isTileCover) {
            const updates: EditorTileUpdate[] = [];
            for (const c of symmetryTiles(tx, ty, this.state.w, this.state.h, this.state.symmetry)) {
              const sample = this.state.sampleTile(c.tx, c.ty);
              if (sample) updates.push({ tx: c.tx, ty: c.ty, solid: sample.solid, floor: sample.floor, wall: sample.wall, flags: sample.flags });
            }
            if (updates.length > 0) this.hooks.onTilesEdited(updates);
          } else {
            this.hooks.onSceneChanged();
          }
          this.hooks.onSelectionChanged();
          this.hooks.onSyncHeader();
        }
      } else if (tool === "erase") {
        const hitRadius = Math.max(0.75, 16 / Math.max(6, this.camera.pixelsPerMetre()));
        if (this.state.removeEntityAt(pt.x, pt.y, hitRadius)) {
          this.hooks.onSceneChanged();
          this.hooks.onSelectionChanged();
        } else {
          const prevLayer = this.state.layer;
          const prevSolid = this.state.solidValue;
          this.state.layer = "solid";
          this.state.solidValue = SOLID.Floor;
          this.state.pushUndo();
          const updates = this.state.paintAtCollect(tx, ty);
          this.state.layer = prevLayer;
          this.state.solidValue = prevSolid;
          if (updates.length > 0) this.hooks.onTilesEdited(updates);
        }
        this.hooks.onSyncHeader();
      }
      this.hooks.onSyncStatus();
    });

    canvas.addEventListener("pointermove", (e) => {
      const pt = this.worldAt(e.clientX, e.clientY);

      if (this.panning) {
        const dx = pt.sx - this.panLastX;
        const dy = pt.sy - this.panLastY;
        this.panLastX = pt.sx;
        this.panLastY = pt.sy;
        if (Math.hypot(pt.sx - this.panStartX, pt.sy - this.panStartY) > 5) this.panMoved = true;
        this.camera.dragByPixels(dx, dy);
        return;
      }

      this.hoverWx = pt.x;
      this.hoverWy = pt.y;
      const tx = Math.floor(pt.x);
      const ty = Math.floor(pt.y);

      if (this.marquee) {
        this.marquee.x1 = pt.x;
        this.marquee.y1 = pt.y;
        this.hoverTx = tx;
        this.hoverTy = ty;
        this.hooks.onSyncStatus();
        return;
      }

      if (this.draggingSel && this.state.selection.length > 0) {
        if (!this.dragUndoPushed) {
          this.state.pushUndo();
          this.dragUndoPushed = true;
        }
        const snap = this.state.gridSnap !== e.shiftKey;
        const dx = pt.x - this.dragStartWx;
        const dy = pt.y - this.dragStartWy;
        if (this.state.moveSelectionFromAnchors(this.dragAnchors, dx, dy, snap)) {
          this.dragMoved = true;
          for (const ref of this.state.selection) this.hooks.onPropDragged(ref);
          this.hooks.onSelectionChanged();
          this.hooks.onSyncHeader();
        }
        this.hoverTx = tx;
        this.hoverTy = ty;
        this.hooks.onSyncStatus();
        return;
      }

      if (this.state.tool === "select") {
        const hitRadius = Math.max(0.65, 16 / Math.max(6, this.camera.pixelsPerMetre()));
        this.hoverRef = this.state.pickAt(pt.x, pt.y, hitRadius);
        this.updateCursor();
      } else {
        this.hoverRef = null;
      }

      if (tx !== this.hoverTx || ty !== this.hoverTy) {
        this.hoverTx = tx;
        this.hoverTy = ty;
        if (this.painting && this.state.inside(tx, ty)) {
          const key = `${tx},${ty}`;
          if (key !== this.lastPaintKey) {
            this.lastPaintKey = key;
            const updates = this.state.paintAtCollect(tx, ty);
            if (updates.length > 0) {
              this.hooks.onTilesEdited(updates);
              this.hooks.onSyncHeader();
            }
          }
        }
        this.hooks.onSyncStatus();
      }
    });

    const finish = (e: PointerEvent): void => {
      const pt = this.worldAt(e.clientX, e.clientY);
      if (this.panning) {
        const shortRightClick = this.panButton === 2 && !this.panMoved;
        this.panning = false;
        this.panButton = -1;
        this.updateCursor();
        if (shortRightClick) {
          const hitRadius = Math.max(0.75, 16 / Math.max(6, this.camera.pixelsPerMetre()));
          if (this.state.removeEntityAt(pt.x, pt.y, hitRadius)) {
            this.hooks.onSceneChanged();
            this.hooks.onSelectionChanged();
            this.hooks.onSyncHeader();
          }
        }
        return;
      }
      if (this.marquee) {
        const m = this.marquee;
        this.marquee = null;
        this.state.selectInBox(m.x0, m.y0, m.x1, m.y1, true);
        this.hooks.onSelectionChanged();
        return;
      }
      if (this.draggingSel) {
        const moved = this.dragMoved;
        const refs = [...this.state.selection];
        this.draggingSel = false;
        this.dragAnchors.clear();
        this.dragMoved = false;
        this.dragUndoPushed = false;
        if (moved && refs.length > 0) {
          // Doors, vehicles, weapon racks, and non-lamp props refresh world sim physics/pickups cleanly on drop.
          const needsReload = refs.some(
            (sel) => sel.kind === "entity" || (sel.kind === "prop" && this.state.props[sel.index]?.prop === "rack") || sel.kind === "dummy",
          );
          if (needsReload) this.hooks.onSceneChanged();
        }
        return;
      }
      if (this.painting) {
        this.painting = false;
        this.lastPaintKey = "";
      }
      if (this.rectStart) {
        const updates = this.state.paintRectCollect(this.rectStart.x, this.rectStart.y, Math.floor(pt.x), Math.floor(pt.y));
        if (updates.length > 0) {
          this.hooks.onTilesEdited(updates);
          this.hooks.onSyncHeader();
        }
        this.rectStart = null;
      }
    };

    canvas.addEventListener("pointerup", finish);
    canvas.addEventListener("pointercancel", finish);
  }

  private updateCursor(): void {
    if (this.panning || this.spaceHeld) this.canvas.style.cursor = "grabbing";
    else if (this.state.tool === "select") this.canvas.style.cursor = this.hoverRef ? "move" : "default";
    else this.canvas.style.cursor = "crosshair";
  }

  private selectTool(tool: EditorTool): void {
    this.state.tool = tool;
    this.hoverRef = null;
    this.updateCursor();
    this.hooks.onSyncRail();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.hooks.inTestPlay() && e.code === "F9") {
      e.preventDefault();
      this.hooks.onReturnFromTestPlay();
      return;
    }
    if (!this.hooks.isOpen()) return;

    if (e.code === "F5") {
      e.preventDefault();
      this.hooks.onTestPlay();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      this.hooks.onSave?.();
      return;
    }

    if (e.key === "Shift") this.shiftHeld = true;

    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
      if (e.key === "Escape") (e.target as HTMLElement).blur();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) this.hooks.onRedo();
      else this.hooks.onUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      this.hooks.onRedo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      const count = this.state.copySelected();
      if (count > 0) {
        e.preventDefault();
        this.hooks.onClipboard?.("copy", count);
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
      const pasted = this.state.pasteClipboard();
      if (pasted.length > 0) {
        e.preventDefault();
        this.hooks.onSceneChanged();
        this.hooks.onSelectionChanged();
        this.hooks.onSyncHeader();
        this.hooks.onClipboard?.("paste", pasted.length);
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      const duped = this.state.duplicateSelected();
      if (duped.length > 0) {
        this.hooks.onSceneChanged();
        this.hooks.onSelectionChanged();
        this.hooks.onSyncHeader();
        this.hooks.onClipboard?.("duplicate", duped.length);
      }
      return;
    }
    if (e.code === "Space") {
      e.preventDefault();
      this.spaceHeld = true;
      this.updateCursor();
      return;
    }

    const k = e.key.toLowerCase();
    if (k === "w" || k === "a" || k === "s" || k === "d" || e.key.startsWith("Arrow")) {
      this.panKeys.add(e.code);
      return;
    }

    if (k === "v") this.selectTool("select");
    else if (k === "b") this.selectTool("brush");
    else if (k === "m") this.selectTool("rect");
    else if (k === "k") this.selectTool("fill");
    else if (k === "i") this.selectTool("eyedropper");
    else if (k === "e") this.selectTool("entity");
    else if (k === "x") this.selectTool("erase");
    else if (k === "g") {
      this.state.showGrid = !this.state.showGrid;
      this.hooks.onToggleGrid();
    } else if (k === "y") {
      this.state.cycleSymmetry();
      this.hooks.onToggleSymmetry();
    } else if (k === "r") {
      if (this.state.selection.length > 0) {
        const step = e.shiftKey ? Math.PI / 12 : Math.PI / 2;
        if (this.state.rotateSelected(step)) {
          const hasEntity = this.state.selection.some((ref) => ref.kind === "entity");
          if (!this.hooks.liveCamera() || hasEntity) {
            this.hooks.onSceneChanged();
          } else {
            for (const ref of this.state.selection) this.hooks.onPropDragged(ref);
          }
          this.hooks.onSelectionChanged();
          this.hooks.onSyncHeader();
        }
      } else {
        this.state.entityAngle = (this.state.entityAngle + Math.PI / 2) % (Math.PI * 2);
      }
    } else if (e.key === "Delete" || e.key === "Backspace") {
      if (this.state.selection.length > 0 && this.state.deleteSelected()) {
        e.preventDefault();
        this.hooks.onSceneChanged();
        this.hooks.onSelectionChanged();
        this.hooks.onSyncHeader();
      }
    } else if (k === "1" || k === "2" || k === "3") {
      this.state.brushSize = Number(k) as 1 | 2 | 3;
      this.hooks.onSyncRail();
    } else if (k === "0" || e.code === "Home") {
      this.hooks.onFit();
    } else if (e.key === "Escape") {
      if (this.state.selected) {
        this.state.selected = null;
        this.hooks.onSelectionChanged();
      }
      this.hooks.onEscape();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === "Space") {
      this.spaceHeld = false;
      this.updateCursor();
    }
    if (e.key === "Shift") this.shiftHeld = false;
    this.panKeys.delete(e.code);
  };
}
