/**
 * Scrim In-Game Visual Map Editor (M12): full-screen dark ink/bone/gold tool
 * over an interactive 2D Canvas with pan/zoom, tile & entity authoring,
 * undo/redo, live validation, JSON v2 import/export, and one-click Test Play.
 */
import type { MapDef } from "../sim/map-types";
import { SOLID, TILE_FLAG } from "../sim/map-types";
import { el } from "../ui/dom";
import { EditorCanvas } from "./canvas";
import { buildNewMapModal, EditorRail } from "./controls";
import { EditorInput } from "./input";
import { FLOOR_NAME, SOLID_NAME, templateMaps, TEST_MODES, WALL_NAME } from "./palette";
import { EditorState } from "./state";

export interface MapEditorOptions {
  /** Optional map to load on open (e.g. from `?editor=dust-yard`). */
  readonly initialMap?: MapDef;
  /** Launch the edited map in a live local match through Scrim's Session. */
  onTestPlay(def: MapDef, mode: string, bots: readonly number[]): void;
  /** Return from Test Play back to the editor (e.g. leave the test match). */
  onReturnFromTestPlay(): void;
  /** Exit the editor back to the Main Menu. */
  onExitToMenu(): void;
  /** Optional status toast feedback. */
  onToast?(title: string, text: string): void;
}

export class MapEditor {
  readonly state: EditorState;
  readonly root: HTMLElement;
  private readonly returnBar: HTMLElement;
  private readonly returnLabel: HTMLElement;
  private readonly canvasView: EditorCanvas;
  private readonly rail: EditorRail;
  private readonly input: EditorInput;
  private readonly newModal: ReturnType<typeof buildNewMapModal>;

  private readonly nameInput: HTMLInputElement;
  private readonly sizeTag: HTMLElement;
  private readonly templateSelect: HTMLSelectElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;
  private readonly validBadge: HTMLButtonElement;
  private readonly validDrawer: HTMLElement;
  private readonly modeSelect: HTMLSelectElement;
  private readonly statusCoords: HTMLElement;
  private readonly statusTile: HTMLElement;
  private readonly statusZoom: HTMLElement;
  private readonly fileInput: HTMLInputElement;

  private isOpen = false;
  private testing = false;
  private dirty = true;
  private rafId = 0;
  private lastTime = 0;

  constructor(private readonly opts: MapEditorOptions) {
    this.state = new EditorState(32, 24, "Custom Arena");
    if (opts.initialMap) this.state.loadFromMapDef(opts.initialMap);

    this.root = el("div", "kit editor");
    this.root.id = "map-editor";
    this.root.hidden = true;

    // -------------------------------------------------------------- Top Bar
    const top = el("header", "ed-top");
    const brand = el("div", "ed-brand");
    brand.append(el("span", "ed-brand-mark k-label k-label--gold", "SCRIM"), el("span", "ed-brand-title", "MAP EDITOR"));

    this.nameInput = el("input", "ed-input ed-name-input");
    this.nameInput.type = "text";
    this.nameInput.maxLength = 64;
    this.nameInput.value = this.state.name;
    this.nameInput.setAttribute("aria-label", "Map name");
    this.nameInput.addEventListener("input", () => {
      this.state.name = this.nameInput.value.trim() || "Custom Map";
      this.state.id = this.state.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "custom-map";
    });
    this.sizeTag = el("span", "ed-size-tag k-label k-label--dim");

    const fileGroup = el("div", "ed-top-group");
    const newBtn = el("button", "ed-btn", "New");
    newBtn.type = "button";

    this.templateSelect = el("select", "ed-select ed-template-select");
    this.templateSelect.setAttribute("aria-label", "Load shipped map template");
    const placeholder = el("option", "", "Load template…");
    placeholder.value = "";
    this.templateSelect.append(placeholder);
    const templates = templateMaps();
    for (const m of templates) {
      const opt = el("option", "", m.name);
      opt.value = m.id;
      this.templateSelect.append(opt);
    }
    this.templateSelect.addEventListener("change", () => {
      const picked = templates.find((m) => m.id === this.templateSelect.value);
      if (!picked) return;
      this.state.loadFromMapDef(picked);
      this.syncAfterLoad();
      this.templateSelect.value = "";
      this.opts.onToast?.("Template Loaded", `${picked.name} (${this.state.w}×${this.state.h} m)`);
    });

    this.fileInput = el("input");
    this.fileInput.type = "file";
    this.fileInput.accept = ".scrimmap.json,.json,application/json";
    this.fileInput.hidden = true;
    this.fileInput.addEventListener("change", () => void this.handleImportFile());

    const importBtn = el("button", "ed-btn", "Import");
    importBtn.type = "button";
    importBtn.addEventListener("click", () => this.fileInput.click());

    const exportBtn = el("button", "ed-btn", "Export");
    exportBtn.type = "button";
    exportBtn.addEventListener("click", () => this.exportJson());

    this.undoBtn = el("button", "ed-btn", "Undo");
    this.undoBtn.type = "button";
    this.undoBtn.title = "Undo (Ctrl+Z)";
    this.undoBtn.addEventListener("click", () => this.performUndo());

    this.redoBtn = el("button", "ed-btn", "Redo");
    this.redoBtn.type = "button";
    this.redoBtn.title = "Redo (Ctrl+Y)";
    this.redoBtn.addEventListener("click", () => this.performRedo());

    fileGroup.append(newBtn, this.templateSelect, importBtn, exportBtn, this.undoBtn, this.redoBtn, this.fileInput);

    const rightGroup = el("div", "ed-top-group ed-top-right");
    this.validBadge = el("button", "ed-valid-badge");
    this.validBadge.type = "button";
    this.validBadge.addEventListener("click", () => {
      this.validDrawer.hidden = !this.validDrawer.hidden;
    });

    this.modeSelect = el("select", "ed-select ed-mode-select");
    this.modeSelect.setAttribute("aria-label", "Test play mode");
    for (const tm of TEST_MODES) {
      const opt = el("option", "", tm.label);
      opt.value = tm.id;
      this.modeSelect.append(opt);
    }

    const testBtn = el("button", "ed-btn ed-btn--gold", "Test Play");
    testBtn.type = "button";
    testBtn.addEventListener("click", () => this.startTestPlay());

    const menuBtn = el("button", "ed-btn ed-btn--ghost", "Main Menu");
    menuBtn.type = "button";
    menuBtn.addEventListener("click", () => this.exitToMenu());

    rightGroup.append(this.validBadge, this.modeSelect, testBtn, menuBtn);
    top.append(brand, this.nameInput, this.sizeTag, fileGroup, rightGroup);

    // --------------------------------------------------------- Main Body
    const body = el("div", "ed-body");
    this.rail = new EditorRail(this.state, { onChange: () => this.markDirty() });

    const viewport = el("div", "ed-viewport");
    const canvas = el("canvas", "ed-canvas");
    viewport.append(canvas);
    this.canvasView = new EditorCanvas(canvas);

    const zoomBox = el("div", "ed-zoom-box");
    const zoomIn = el("button", "ed-btn ed-zoom-btn", "+");
    zoomIn.type = "button";
    zoomIn.addEventListener("click", () => {
      this.canvasView.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1.25);
      this.updateStatus();
      this.markDirty();
    });
    const zoomOut = el("button", "ed-btn ed-zoom-btn", "−");
    zoomOut.type = "button";
    zoomOut.addEventListener("click", () => {
      this.canvasView.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 0.8);
      this.updateStatus();
      this.markDirty();
    });
    const zoomFit = el("button", "ed-btn ed-zoom-btn", "Fit");
    zoomFit.type = "button";
    zoomFit.addEventListener("click", () => {
      this.canvasView.fitMap(this.state.w, this.state.h);
      this.updateStatus();
      this.markDirty();
    });
    zoomBox.append(zoomOut, zoomFit, zoomIn);
    viewport.append(zoomBox);

    this.validDrawer = el("aside", "ed-valid-drawer");
    this.validDrawer.hidden = true;
    viewport.append(this.validDrawer);

    body.append(this.rail.root, viewport);

    // ---------------------------------------------------------- Status Bar
    const foot = el("footer", "ed-foot");
    this.statusCoords = el("span", "ed-stat k-label");
    this.statusTile = el("span", "ed-stat k-label k-label--dim");
    this.statusZoom = el("span", "ed-stat k-label k-label--dim");
    const hints = el("span", "ed-hints k-label k-label--dim", "Space/Mid/Right-Drag or WASD: Pan · Wheel: Zoom · Ctrl+Z/Y: Undo/Redo");
    foot.append(this.statusCoords, this.statusTile, this.statusZoom, hints);

    this.newModal = buildNewMapModal((w, h, name, floor) => {
      this.state.resetBlank(w, h, name, floor);
      this.syncAfterLoad();
      this.opts.onToast?.("New Map", `${this.state.name} (${w}×${h} m)`);
    });
    newBtn.addEventListener("click", () => this.newModal.open(this.state.w, this.state.h));

    this.root.append(top, body, foot, this.newModal.root);
    document.body.append(this.root);

    // Floating Return-to-Editor bar shown during Test Play.
    this.returnBar = el("div", "kit ed-return-bar");
    this.returnBar.hidden = true;
    this.returnLabel = el("span", "ed-return-label k-label");
    const backBtn = el("button", "ed-btn ed-btn--gold ed-return-btn", "← Back to Editor [F9]");
    backBtn.type = "button";
    backBtn.addEventListener("click", () => this.returnFromTestPlay());
    this.returnBar.append(this.returnLabel, backBtn);
    document.body.append(this.returnBar);

    this.input = new EditorInput(this.state, this.canvasView, {
      isOpen: () => this.isOpen,
      inTestPlay: () => this.testing,
      onDirty: () => this.markDirty(),
      onSyncHeader: () => this.syncHeader(),
      onSyncRail: () => this.rail.refresh(),
      onSyncStatus: () => this.updateStatus(),
      onUndo: () => this.performUndo(),
      onRedo: () => this.performRedo(),
      onReturnFromTestPlay: () => this.returnFromTestPlay(),
      onEscape: () => {
        this.newModal.close();
        this.validDrawer.hidden = true;
      },
    });
    window.addEventListener("resize", this.onResize);
    this.syncHeader();
  }

  get open(): boolean {
    return this.isOpen;
  }

  get inTestPlay(): boolean {
    return this.testing;
  }

  clearTestPlay(): void {
    this.testing = false;
    this.returnBar.hidden = true;
  }

  show(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.testing = false;
    this.returnBar.hidden = true;
    this.root.hidden = false;
    document.body.classList.add("editor-on");
    this.canvasView.fitMap(this.state.w, this.state.h);
    this.syncHeader();
    this.updateStatus();
    this.markDirty();
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  hide(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.hidden = true;
    this.input.reset();
    document.body.classList.remove("editor-on");
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  dispose(): void {
    this.hide();
    this.input.dispose();
    this.returnBar.remove();
    this.root.remove();
    window.removeEventListener("resize", this.onResize);
  }

  private syncAfterLoad(): void {
    this.nameInput.value = this.state.name;
    this.rail.refresh();
    this.canvasView.fitMap(this.state.w, this.state.h);
    this.syncHeader();
    this.updateStatus();
    this.markDirty();
  }

  private markDirty(): void {
    this.dirty = true;
  }

  private syncHeader(): void {
    const s = this.state;
    const v = s.validate();
    this.sizeTag.textContent = `${s.w}×${s.h} m`;
    this.undoBtn.disabled = !s.canUndo;
    this.redoBtn.disabled = !s.canRedo;
    this.undoBtn.textContent = s.undoCount > 0 ? `Undo (${s.undoCount})` : "Undo";
    this.redoBtn.textContent = s.redoCount > 0 ? `Redo (${s.redoCount})` : "Redo";

    const spA = v.stats.spawnsByTeam[0] ?? 0;
    const spB = v.stats.spawnsByTeam[1] ?? 0;
    this.validBadge.classList.toggle("is-ok", v.valid);
    this.validBadge.classList.toggle("is-err", !v.valid);
    this.validBadge.textContent = v.valid
      ? `VALID · A:${spA} B:${spB}${v.warnings.length > 0 ? ` · ${v.warnings.length} WARN` : ""}`
      : `${v.errors.length} ERROR${v.errors.length === 1 ? "" : "S"} · A:${spA} B:${spB}`;

    this.validDrawer.replaceChildren();
    const head = el("div", "ed-valid-head");
    head.append(el("span", "k-label k-label--gold", "Map Validation"));
    const close = el("button", "ed-btn ed-valid-close", "×");
    close.type = "button";
    close.addEventListener("click", () => {
      this.validDrawer.hidden = true;
    });
    head.append(close);
    this.validDrawer.append(head);

    if (v.issues.length === 0) {
      this.validDrawer.append(el("p", "ed-valid-empty", "All checks passed: bounds, spawns, standability, and reachability."));
    } else {
      const list = el("ul", "ed-valid-list");
      for (const issue of v.issues) {
        const li = el("li", `ed-valid-item is-${issue.severity}`);
        li.append(el("i", "ed-valid-dot"), el("span", "", issue.message));
        if (issue.x !== undefined && issue.y !== undefined) {
          li.classList.add("is-clickable");
          li.addEventListener("click", () => {
            this.canvasView.centerOn(issue.x!, issue.y!);
            this.markDirty();
          });
        }
        list.append(li);
      }
      this.validDrawer.append(list);
    }
  }

  private updateStatus(): void {
    const z = Math.round((this.canvasView.view.zoom / 24) * 100);
    this.statusZoom.textContent = `Zoom ${z}%`;
    const { hoverTx, hoverTy } = this.input;
    if (!this.state.inside(hoverTx, hoverTy)) {
      this.statusCoords.textContent = "Tile —";
      this.statusTile.textContent = "";
      return;
    }
    this.statusCoords.textContent = `Tile (${hoverTx}, ${hoverTy})`;
    const t = this.state.sampleTile(hoverTx, hoverTy);
    if (!t) return;
    const parts = [SOLID_NAME[t.solid] ?? "Floor", `Floor: ${FLOOR_NAME[t.floor] ?? t.floor}`];
    if (t.solid !== SOLID.Floor) parts.push(`Wall: ${WALL_NAME[t.wall] ?? t.wall}`);
    if ((t.flags & TILE_FLAG.Covered) !== 0) parts.push("Covered");
    this.statusTile.textContent = parts.join(" · ");
  }

  private performUndo(): void {
    if (!this.state.undo()) return;
    this.syncHeader();
    this.markDirty();
  }

  private performRedo(): void {
    if (!this.state.redo()) return;
    this.syncHeader();
    this.markDirty();
  }

  private exportJson(): void {
    const json = JSON.stringify(this.state.toJsonMap(), null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${this.state.id || "custom-map"}.scrimmap.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.opts.onToast?.("Map Exported", a.download);
  }

  private async handleImportFile(): Promise<void> {
    const file = this.fileInput.files?.[0];
    this.fileInput.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      this.state.loadFromJson(text);
      this.syncAfterLoad();
      this.opts.onToast?.("Map Imported", `${this.state.name} (${this.state.w}×${this.state.h} m)`);
    } catch (err) {
      this.opts.onToast?.("Import Failed", err instanceof Error ? err.message : String(err));
    }
  }

  private startTestPlay(): void {
    const v = this.state.validate();
    if (!v.valid) {
      this.validDrawer.hidden = false;
      this.opts.onToast?.("Fix Map Errors First", v.errors[0]?.message ?? "Map has validation errors.");
      return;
    }
    const modeInfo = TEST_MODES.find((m) => m.id === this.modeSelect.value) ?? TEST_MODES[0]!;
    const def = this.state.toMapDef();
    this.hide();
    this.testing = true;
    this.returnLabel.textContent = `TEST PLAY · ${def.name} (${modeInfo.label})`;
    this.returnBar.hidden = false;
    this.opts.onTestPlay(def, modeInfo.id, modeInfo.bots);
  }

  private returnFromTestPlay(): void {
    if (!this.testing) return;
    this.testing = false;
    this.returnBar.hidden = true;
    this.opts.onReturnFromTestPlay();
    this.show();
  }

  private exitToMenu(): void {
    this.testing = false;
    this.returnBar.hidden = true;
    this.hide();
    this.opts.onExitToMenu();
  }

  private onResize = (): void => {
    if (this.isOpen) this.markDirty();
  };

  private frame = (now: number): void => {
    if (!this.isOpen) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    if (this.input.stepPan(dt)) this.dirty = true;
    if (this.dirty) {
      this.dirty = false;
      this.canvasView.render(this.state, {
        hoverTx: this.input.hoverTx,
        hoverTy: this.input.hoverTy,
        rectStart: this.input.rectStart,
        validation: this.state.validate(),
      });
    }
    this.rafId = requestAnimationFrame(this.frame);
  };
}
