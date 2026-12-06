/**
 * Viewport pointer and keyboard interaction controller for Scrim's Map Editor:
 * pan (middle/right drag, Space+drag, WASD/arrows), zoom (wheel), tool painting,
 * rectangle drag, flood fill, eyedropper, entity placement/removal, and hotkeys.
 */
import { SOLID } from "../sim/map-types";
import type { EditorCanvas } from "./canvas";
import type { EditorState, EditorTool } from "./state";

export interface EditorInputHooks {
  readonly isOpen: () => boolean;
  readonly inTestPlay: () => boolean;
  onDirty(): void;
  onSyncHeader(): void;
  onSyncRail(): void;
  onSyncStatus(): void;
  onUndo(): void;
  onRedo(): void;
  onReturnFromTestPlay(): void;
  onEscape(): void;
}

export class EditorInput {
  hoverTx = -1;
  hoverTy = -1;
  rectStart: { x: number; y: number } | null = null;

  private spaceHeld = false;
  private readonly panKeys = new Set<string>();
  private panning = false;
  private panButton = -1;
  private panStartX = 0;
  private panStartY = 0;
  private panMoved = false;
  private panCamX = 0;
  private panCamY = 0;
  private painting = false;
  private lastPaintKey = "";

  constructor(
    private readonly state: EditorState,
    private readonly canvasView: EditorCanvas,
    private readonly hooks: EditorInputHooks,
  ) {
    this.bindCanvas(canvasView.canvas);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
  }

  reset(): void {
    this.panKeys.clear();
    this.spaceHeld = false;
    this.panning = false;
    this.painting = false;
    this.rectStart = null;
    this.lastPaintKey = "";
  }

  dispose(): void {
    this.reset();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
  }

  /** Apply smooth WASD / Arrow panning for the current animation frame. Returns true if camera moved. */
  stepPan(dt: number): boolean {
    let vx = 0;
    let vy = 0;
    if (this.panKeys.has("KeyW") || this.panKeys.has("ArrowUp")) vy -= 1;
    if (this.panKeys.has("KeyS") || this.panKeys.has("ArrowDown")) vy += 1;
    if (this.panKeys.has("KeyA") || this.panKeys.has("ArrowLeft")) vx -= 1;
    if (this.panKeys.has("KeyD") || this.panKeys.has("ArrowRight")) vx += 1;
    if (vx === 0 && vy === 0) return false;
    const speed = 380 / this.canvasView.view.zoom;
    this.canvasView.view.camX += vx * speed * dt;
    this.canvasView.view.camY += vy * speed * dt;
    return true;
  }

  private bindCanvas(canvas: HTMLCanvasElement): void {
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        this.canvasView.zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
        this.hooks.onSyncStatus();
        this.hooks.onDirty();
      },
      { passive: false },
    );

    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const world = this.canvasView.screenToWorld(sx, sy);
      const tx = Math.floor(world.x);
      const ty = Math.floor(world.y);
      this.hoverTx = tx;
      this.hoverTy = ty;

      if (e.button === 1 || e.button === 2 || (e.button === 0 && this.spaceHeld)) {
        this.panning = true;
        this.panButton = e.button;
        this.panStartX = sx;
        this.panStartY = sy;
        this.panMoved = false;
        this.panCamX = this.canvasView.view.camX;
        this.panCamY = this.canvasView.view.camY;
        return;
      }

      if (e.button !== 0 || !this.state.inside(tx, ty)) return;
      const tool = this.state.tool;
      if (tool === "brush") {
        this.state.pushUndo();
        this.painting = true;
        this.lastPaintKey = `${tx},${ty}`;
        this.state.paintAt(tx, ty);
        this.hooks.onSyncHeader();
      } else if (tool === "rect") {
        this.rectStart = { x: tx, y: ty };
      } else if (tool === "fill") {
        if (this.state.floodFill(tx, ty) > 0) this.hooks.onSyncHeader();
      } else if (tool === "eyedropper") {
        if (this.state.eyedrop(tx, ty)) this.hooks.onSyncRail();
      } else if (tool === "entity") {
        if (this.state.placeEntity(tx, ty)) this.hooks.onSyncHeader();
      } else if (tool === "erase") {
        if (!this.state.removeEntityAt(world.x, world.y)) {
          const prevLayer = this.state.layer;
          const prevSolid = this.state.solidValue;
          this.state.layer = "solid";
          this.state.solidValue = SOLID.Floor;
          this.state.pushUndo();
          this.state.paintAt(tx, ty);
          this.state.layer = prevLayer;
          this.state.solidValue = prevSolid;
        }
        this.hooks.onSyncHeader();
      }
      this.hooks.onSyncStatus();
      this.hooks.onDirty();
    });

    canvas.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (this.panning) {
        const dx = sx - this.panStartX;
        const dy = sy - this.panStartY;
        if (Math.hypot(dx, dy) > 5) this.panMoved = true;
        this.canvasView.view.camX = this.panCamX - dx / this.canvasView.view.zoom;
        this.canvasView.view.camY = this.panCamY - dy / this.canvasView.view.zoom;
        this.hooks.onDirty();
        return;
      }

      const world = this.canvasView.screenToWorld(sx, sy);
      const tx = Math.floor(world.x);
      const ty = Math.floor(world.y);
      if (tx !== this.hoverTx || ty !== this.hoverTy) {
        this.hoverTx = tx;
        this.hoverTy = ty;
        if (this.painting && this.state.inside(tx, ty)) {
          const key = `${tx},${ty}`;
          if (key !== this.lastPaintKey) {
            this.lastPaintKey = key;
            if (this.state.paintAt(tx, ty)) this.hooks.onSyncHeader();
          }
        }
        this.hooks.onSyncStatus();
        this.hooks.onDirty();
      }
    });

    const finish = (e: PointerEvent): void => {
      const rect = canvas.getBoundingClientRect();
      const world = this.canvasView.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      if (this.panning) {
        const shortRightClick = this.panButton === 2 && !this.panMoved;
        this.panning = false;
        this.panButton = -1;
        if (shortRightClick && this.state.removeEntityAt(world.x, world.y)) {
          this.hooks.onSyncHeader();
          this.hooks.onDirty();
        }
        return;
      }
      if (this.painting) {
        this.painting = false;
        this.lastPaintKey = "";
      }
      if (this.rectStart) {
        if (this.state.paintRect(this.rectStart.x, this.rectStart.y, Math.floor(world.x), Math.floor(world.y))) {
          this.hooks.onSyncHeader();
        }
        this.rectStart = null;
        this.hooks.onDirty();
      }
    };

    canvas.addEventListener("pointerup", finish);
    canvas.addEventListener("pointercancel", finish);
  }

  private selectTool(tool: EditorTool): void {
    this.state.tool = tool;
    this.hooks.onSyncRail();
    this.hooks.onDirty();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.hooks.inTestPlay() && e.code === "F9") {
      e.preventDefault();
      this.hooks.onReturnFromTestPlay();
      return;
    }
    if (!this.hooks.isOpen()) return;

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
    if (e.code === "Space") {
      e.preventDefault();
      this.spaceHeld = true;
      return;
    }

    const k = e.key.toLowerCase();
    if (k === "w" || k === "a" || k === "s" || k === "d" || e.key.startsWith("Arrow")) {
      this.panKeys.add(e.code);
      return;
    }
    if (k === "b") this.selectTool("brush");
    else if (k === "r") this.selectTool("rect");
    else if (k === "g") this.selectTool("fill");
    else if (k === "i") this.selectTool("eyedropper");
    else if (k === "e") this.selectTool("entity");
    else if (k === "x") this.selectTool("erase");
    else if (k === "1" || k === "2" || k === "3") {
      this.state.brushSize = Number(k) as 1 | 2 | 3;
      this.hooks.onSyncRail();
      this.hooks.onDirty();
    } else if (k === "q" && this.state.tool === "entity") {
      this.state.entityAngle = (this.state.entityAngle + Math.PI / 2) % (Math.PI * 2);
      this.hooks.onDirty();
    } else if (k === "f" || k === "0") {
      this.canvasView.fitMap(this.state.w, this.state.h);
      this.hooks.onSyncStatus();
      this.hooks.onDirty();
    } else if (e.key === "Escape") {
      this.hooks.onEscape();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === "Space") this.spaceHeld = false;
    this.panKeys.delete(e.code);
  };
}
