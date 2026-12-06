/**
 * Scrim Hammer — Live WebGL2 Engine Map Editor:
 * Runs directly over Scrim's live lit, shadowed, procedural-material WebGL2
 * renderer (`#view`), with a transparent 1:1 CAD/gizmo overlay, real-time tile
 * painting, live lamp/prop shadow sweeping, Select/Move/Rotate/Inspect, Time of
 * Day & Weather controls, 100-step undo/redo, JSON v2 import/export, live
 * validation, and one-click F5 Test Play.
 */
import { canCreateAddonPackage, createNewAddonPackage, saveAddonPackageMap } from "../client/addons";
import type { Game, GameOptions } from "../client/game";
import type { Session } from "../client/session/session";
import type { WeatherKind } from "../client/weather";
import type { MapDef } from "../sim/map-types";
import { SOLID, TILE_FLAG } from "../sim/map-types";
import { el } from "../ui/dom";
import { EditorCamera } from "./camera-controller";
import { buildNewMapModal, EditorRail } from "./controls";
import { EditorInput } from "./input";
import { EditorInspector } from "./inspector";
import { EditorLiveBridge, formatClockHour } from "./live-bridge";
import { EditorOverlay } from "./overlay";
import {
  FLOOR_NAME,
  resolveEditorMap,
  SOLID_NAME,
  templateMaps,
  TEST_MODES,
  WALL_NAME,
  WEATHER_OPTIONS,
} from "./palette";
import type { SelectedObjectPatch } from "./selection";
import { EditorState } from "./state";
import { symmetryLabel, symmetryTitle } from "./symmetry";

export interface MapEditorOptions {
  /** Optional map to load on open (defaults to Dust Yard if omitted). */
  readonly initialMap?: MapDef;
  /** Mount seamlessly inside Scrim Tools Studio without duplicate Menu/Exit chrome. */
  readonly embedded?: boolean;
  /** Optional container element to mount the editor root into (defaults to `document.body`). */
  readonly mountInto?: HTMLElement;
  /** Custom save handler for embedded Studio mode (writes directly to the active project's map file). */
  onSavePackage?(json: string): Promise<boolean> | boolean;
  /** Notified whenever the map is mutated in Hammer. */
  onDirty?(): void;
  /** Launch the edited map in a live local match through Scrim's Session. */
  onTestPlay(def: MapDef, mode: string, bots: readonly number[]): void;
  /** Return from Test Play directly back to the live Hammer editor world. */
  onReturnFromTestPlay(options: GameOptions, prepare: (game: Game) => void): void;
  /** Exit the editor back to the Main Menu. */
  onExitToMenu(): void;
  /** Optional status toast feedback. */
  onToast?(title: string, text: string): void;
}

export class MapEditor {
  readonly state: EditorState;
  readonly camera = new EditorCamera();
  readonly live = new EditorLiveBridge();
  readonly root: HTMLElement;

  private readonly returnBar: HTMLElement;
  private readonly returnLabel: HTMLElement;
  private readonly viewport: HTMLElement;
  private readonly overlay: EditorOverlay;
  private readonly rail: EditorRail;
  private readonly inspector: EditorInspector;
  private readonly input: EditorInput;
  private readonly newModal: ReturnType<typeof buildNewMapModal>;

  private readonly nameInput: HTMLInputElement;
  private readonly sizeTag: HTMLElement;
  private readonly templateSelect: HTMLSelectElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;
  private readonly timeSlider: HTMLInputElement;
  private readonly timeReadout: HTMLElement;
  private readonly weatherSelect: HTMLSelectElement;
  private readonly symBtn: HTMLButtonElement;
  private readonly gridBtn: HTMLButtonElement;
  private readonly inspectorBtn: HTMLButtonElement;
  private readonly validBadge: HTMLButtonElement;
  private readonly validDrawer: HTMLElement;
  private readonly modeSelect: HTMLSelectElement;
  private readonly statusCoords: HTMLElement;
  private readonly statusTile: HTMLElement;
  private readonly statusZoom: HTMLElement;
  private readonly fileInput: HTMLInputElement;
  private readonly savePkgBtn: HTMLButtonElement;

  private boundPackage: string | null = null;
  private isOpen = false;
  private testing = false;
  private hasFitted = false;
  private inspectorVisible = true;
  private rafId = 0;
  private lastTime = 0;

  constructor(private readonly opts: MapEditorOptions) {
    this.state = new EditorState(32, 24, "Custom Arena");
    this.state.loadFromMapDef(opts.initialMap ?? resolveEditorMap());
    this.state.tool = "select";

    this.root = el("div", opts.embedded ? "kit editor is-embedded" : "kit editor");
    if (!opts.embedded) this.root.id = "map-editor";
    this.root.hidden = true;

    // -------------------------------------------------------------- Top Bar
    const top = el("header", "ed-top");
    const brand = el("div", "ed-brand");
    brand.append(el("span", "ed-brand-mark k-label k-label--gold", "SCRIM"), el("span", "ed-brand-title", "HAMMER"));
    if (opts.embedded) brand.hidden = true;

    this.nameInput = el("input", "ed-input ed-name-input");
    this.nameInput.type = "text";
    this.nameInput.maxLength = 64;
    this.nameInput.value = this.state.name;
    this.nameInput.setAttribute("aria-label", "Map name");
    this.nameInput.addEventListener("input", () => {
      this.state.name = this.nameInput.value.trim() || "Custom Map";
      this.state.id = this.state.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "custom-map";
      this.opts.onDirty?.();
    });
    this.sizeTag = el("span", "ed-size-tag k-label k-label--dim");

    const fileGroup = el("div", "ed-top-group");
    const newBtn = el("button", "ed-btn", "New");
    newBtn.type = "button";

    this.templateSelect = el("select", "ed-select ed-template-select");
    this.templateSelect.setAttribute("aria-label", "Load shipped map");
    const placeholder = el("option", "", "Load map…");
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
      this.loadMapDef(picked);
      this.templateSelect.value = "";
      this.opts.onToast?.("Map Loaded", `${picked.name} (${this.state.w}×${this.state.h} m)`);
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

    this.savePkgBtn = el("button", "ed-btn ed-btn--gold", opts.embedded ? "Save Map" : "Save as Game");
    this.savePkgBtn.type = "button";
    this.savePkgBtn.hidden = !opts.embedded && !canCreateAddonPackage();
    this.savePkgBtn.addEventListener("click", () => void this.saveToPackage());

    this.undoBtn = el("button", "ed-btn", "Undo");
    this.undoBtn.type = "button";
    this.undoBtn.title = "Undo (Ctrl+Z)";
    this.undoBtn.addEventListener("click", () => this.performUndo());

    this.redoBtn = el("button", "ed-btn", "Redo");
    this.redoBtn.type = "button";
    this.redoBtn.title = "Redo (Ctrl+Y)";
    this.redoBtn.addEventListener("click", () => this.performRedo());

    fileGroup.append(newBtn, this.templateSelect, importBtn, exportBtn, this.savePkgBtn, this.undoBtn, this.redoBtn, this.fileInput);

    // Real-time environment controls: Time of Day slider + Weather selector.
    const envGroup = el("div", "ed-top-group ed-env-group");
    const timeWrap = el("label", "ed-time-wrap");
    timeWrap.title = "Live Time of Day (00:00 night ↔ 12:00 noon ↔ 18:00 golden hour)";
    this.timeReadout = el("span", "ed-time-val k-label k-label--gold", formatClockHour(this.live.env.timeOfDay));
    this.timeSlider = el("input", "ed-slider");
    this.timeSlider.type = "range";
    this.timeSlider.min = "0";
    this.timeSlider.max = "24";
    this.timeSlider.step = "0.25";
    this.timeSlider.value = String(this.live.env.timeOfDay);
    this.timeSlider.setAttribute("aria-label", "Time of day");
    this.timeSlider.addEventListener("input", () => {
      const h = Number(this.timeSlider.value);
      this.setTimeOfDay(h);
    });
    timeWrap.append(this.timeReadout, this.timeSlider);

    this.weatherSelect = el("select", "ed-select ed-weather-select");
    this.weatherSelect.setAttribute("aria-label", "Live weather");
    for (const w of WEATHER_OPTIONS) {
      const opt = el("option", "", w.label);
      opt.value = w.id;
      if (w.id === this.live.env.weather) opt.selected = true;
      this.weatherSelect.append(opt);
    }
    this.weatherSelect.addEventListener("change", () => {
      this.live.setWeather(this.weatherSelect.value as WeatherKind);
    });

    this.symBtn = el("button", "ed-btn ed-btn--compact", symmetryLabel(this.state.symmetry));
    this.symBtn.type = "button";
    this.symBtn.title = "Cycle symmetry mode: Off → Mirror X → Mirror Y → Point 180° (Y)";
    this.symBtn.addEventListener("click", () => {
      const mode = this.state.cycleSymmetry();
      this.syncToolbarToggles();
      this.opts.onToast?.("Symmetry Mode", symmetryTitle(mode));
    });

    this.gridBtn = el("button", "ed-btn ed-btn--compact", "Grid");
    this.gridBtn.type = "button";
    this.gridBtn.title = "Toggle tile grid (G)";
    this.gridBtn.addEventListener("click", () => {
      this.state.showGrid = !this.state.showGrid;
      this.syncToolbarToggles();
      this.inspector.refresh();
    });

    this.inspectorBtn = el("button", "ed-btn ed-btn--compact", "Insp");
    this.inspectorBtn.type = "button";
    this.inspectorBtn.title = "Toggle Inspector panel";
    this.inspectorBtn.addEventListener("click", () => {
      this.inspectorVisible = !this.inspectorVisible;
      this.inspector.root.hidden = !this.inspectorVisible;
      this.syncToolbarToggles();
      this.measureViewport();
    });

    envGroup.append(timeWrap, this.weatherSelect, this.symBtn, this.gridBtn, this.inspectorBtn);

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

    const testBtn = el("button", "ed-btn ed-btn--gold", "Test Play [F5]");
    testBtn.type = "button";
    testBtn.addEventListener("click", () => this.startTestPlay());

    const menuBtn = el("button", "ed-btn ed-btn--ghost", "Menu");
    menuBtn.type = "button";
    menuBtn.addEventListener("click", () => this.exitToMenu());

    if (opts.embedded) {
      this.modeSelect.hidden = true;
      testBtn.hidden = true;
      menuBtn.hidden = true;
    }

    rightGroup.append(this.validBadge, this.modeSelect, testBtn, menuBtn);
    top.append(brand, this.nameInput, this.sizeTag, fileGroup, envGroup, rightGroup);

    // --------------------------------------------------------- Main Body
    const body = el("div", "ed-body");
    this.rail = new EditorRail(this.state, {
      onChange: () => this.updateStatus(),
    });

    this.viewport = el("div", "ed-viewport");
    const canvas = el("canvas", "ed-canvas");
    this.viewport.append(canvas);
    this.overlay = new EditorOverlay(canvas);

    const zoomBox = el("div", "ed-zoom-box");
    const zoomIn = el("button", "ed-btn ed-zoom-btn", "+");
    zoomIn.type = "button";
    zoomIn.addEventListener("click", () => {
      this.camera.zoomStep(-1.5);
      this.updateStatus();
    });
    const zoomOut = el("button", "ed-btn ed-zoom-btn", "−");
    zoomOut.type = "button";
    zoomOut.addEventListener("click", () => {
      this.camera.zoomStep(1.5);
      this.updateStatus();
    });
    const zoomFit = el("button", "ed-btn ed-zoom-btn", "Fit");
    zoomFit.type = "button";
    zoomFit.addEventListener("click", () => {
      this.measureViewport();
      this.camera.fitMap(this.state.w, this.state.h);
      this.updateStatus();
    });
    zoomBox.append(zoomOut, zoomFit, zoomIn);
    this.viewport.append(zoomBox);

    this.validDrawer = el("aside", "ed-valid-drawer");
    this.validDrawer.hidden = true;
    this.viewport.append(this.validDrawer);

    this.inspector = new EditorInspector(this.state, {
      onPatch: (patch, structural) => this.applyInspectorPatch(patch, structural),
      onRotate: (deltaRad) => this.rotateSelectedObject(deltaRad),
      onDelete: () => this.deleteSelectedObject(),
      onDuplicate: () => this.duplicateSelectedObjects(),
      onToggleView: () => this.syncToolbarToggles(),
      onTimePreset: (hour) => this.setTimeOfDay(hour),
    });

    body.append(this.rail.root, this.viewport, this.inspector.root);

    // ---------------------------------------------------------- Status Bar
    const foot = el("footer", "ed-foot");
    this.statusCoords = el("span", "ed-stat k-label");
    this.statusTile = el("span", "ed-stat k-label k-label--dim");
    this.statusZoom = el("span", "ed-stat k-label k-label--dim");
    const hints = el(
      "span",
      "ed-hints k-label k-label--dim",
      "V: Select · B: Brush · E: Place · Y: Symmetry · Ctrl+C/V/D: Copy/Paste/Dup · R: Rotate · G: Grid · F5: Test Play",
    );
    foot.append(this.statusCoords, this.statusTile, this.statusZoom, hints);

    this.newModal = buildNewMapModal((w, h, name, floor) => {
      this.state.resetBlank(w, h, name, floor);
      this.syncAfterLoad();
      this.opts.onToast?.("New Map", `${this.state.name} (${w}×${h} m)`);
    });
    newBtn.addEventListener("click", () => this.newModal.open(this.state.w, this.state.h));

    this.root.append(top, body, foot, this.newModal.root);
    (opts.mountInto ?? document.body).append(this.root);

    // Floating Return-to-Editor bar shown during Test Play.
    this.returnBar = el("div", "kit ed-return-bar");
    this.returnBar.hidden = true;
    this.returnLabel = el("span", "ed-return-label k-label");
    const backBtn = el("button", "ed-btn ed-btn--gold ed-return-btn", "← Back to Editor [F9]");
    backBtn.type = "button";
    backBtn.addEventListener("click", () => this.returnFromTestPlay());
    this.returnBar.append(this.returnLabel, backBtn);
    document.body.append(this.returnBar);

    this.input = new EditorInput(this.state, this.camera, canvas, {
      isOpen: () => this.isOpen,
      inTestPlay: () => this.testing,
      liveCamera: () => this.live.liveGame?.camera,
      onTilesEdited: (updates) => {
        this.live.syncTiles(this.state, this.camera, updates);
        this.opts.onDirty?.();
      },
      onPropDragged: (ref) => {
        this.live.moveSelectedLive(this.state, ref);
        this.opts.onDirty?.();
      },
      onSceneChanged: () => {
        this.live.reloadWorld(this.state, this.camera, true);
        this.opts.onDirty?.();
      },
      onSelectionChanged: () => this.inspector.refresh(),
      onSyncHeader: () => {
        this.syncHeader();
        this.inspector.refresh();
      },
      onSyncRail: () => this.rail.refresh(),
      onSyncStatus: () => this.updateStatus(),
      onToggleGrid: () => {
        this.syncToolbarToggles();
        this.inspector.refresh();
      },
      onToggleSymmetry: () => {
        this.syncToolbarToggles();
        this.opts.onToast?.("Symmetry Mode", symmetryTitle(this.state.symmetry));
      },
      onClipboard: (action, count) => {
        const label = action === "copy" ? "Copied" : action === "paste" ? "Pasted" : "Duplicated";
        this.opts.onToast?.(label, `${count} object${count === 1 ? "" : "s"}`);
      },
      onUndo: () => this.performUndo(),
      onRedo: () => this.performRedo(),
      onSave: () => {
        if (this.opts.onSavePackage || this.boundPackage) void this.saveToPackage();
      },
      onTestPlay: () => {
        if (this.opts.embedded) this.opts.onTestPlay(this.state.toMapDef(), this.modeSelect.value, []);
        else this.startTestPlay();
      },
      onReturnFromTestPlay: () => this.returnFromTestPlay(),
      onEscape: () => {
        this.newModal.close();
        this.validDrawer.hidden = true;
      },
      onFit: () => {
        this.measureViewport();
        this.camera.fitMap(this.state.w, this.state.h);
        this.updateStatus();
      },
    });

    window.addEventListener("resize", this.onResize);
    this.syncToolbarToggles();
    this.syncHeader();
  }

  get open(): boolean {
    return this.isOpen;
  }

  get inTestPlay(): boolean {
    return this.testing;
  }

  attachSession(session: Session): void {
    this.live.attach(session);
  }

  /** Build boot options + game-prepare callback when opening directly into `?editor`. */
  bootWorldSpec(): { readonly options: GameOptions; readonly prepare: (game: Game) => void } {
    return {
      options: this.live.buildOptions(this.state),
      prepare: (game) => {
        this.camera.setMapBounds(this.state.w, this.state.h);
        const vp = this.viewport.getBoundingClientRect();
        if (vp.width > 100 && vp.height > 100) {
          this.measureViewport();
          if (!this.hasFitted) {
            this.camera.fitMap(this.state.w, this.state.h);
            this.hasFitted = true;
          }
        } else {
          // Editor chrome is still hidden behind the loading screen: frame the map cleanly on #view.
          const viewEl = document.getElementById("view");
          if (viewEl) this.camera.measure(viewEl, viewEl);
          this.camera.fitMap(this.state.w, this.state.h);
        }
        this.live.prepareGame(game, this.state, this.camera);
      },
    };
  }

  clearTestPlay(): void {
    this.testing = false;
    this.returnBar.hidden = true;
  }

  loadMapDef(def: MapDef): void {
    this.state.loadFromMapDef(def);
    this.syncAfterLoad();
  }

  /** Serialize the current map state as formatted JSON v2 (`*.scrimmap.json`). */
  getMapJson(): string {
    return `${JSON.stringify(this.state.toJsonMap(), null, 2)}\n`;
  }

  /** Build a live `MapDef` snapshot of the current Hammer state. */
  getMapDef(): MapDef {
    return this.state.toMapDef();
  }

  /** Run map validation on the current Hammer state. */
  validate() {
    return this.state.validate();
  }

  /** Trigger a direct package save (`Ctrl+S` / Studio launch pre-save). */
  async saveNow(): Promise<boolean> {
    return this.saveToPackage();
  }

  /** Show the Hammer UI over the live WebGL2 canvas (`reloadWorld` rebuilds backdrop when entering from Menu). */
  show(reloadWorld = true): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.testing = false;
    this.returnBar.hidden = true;
    this.root.hidden = false;
    document.body.classList.add("editor-on");
    this.measureViewport();
    if (!this.hasFitted) {
      this.camera.fitMap(this.state.w, this.state.h);
      this.hasFitted = true;
    }
    if (reloadWorld) this.live.reloadWorld(this.state, this.camera, true);
    else this.live.syncCamera(this.camera);
    this.syncToolbarToggles();
    this.syncHeader();
    this.inspector.refresh();
    this.updateStatus();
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

  private measureViewport(): void {
    this.camera.measure(this.viewport, document.getElementById("view"));
  }

  private syncAfterLoad(): void {
    this.nameInput.value = this.state.name;
    this.rail.refresh();
    this.measureViewport();
    this.camera.fitMap(this.state.w, this.state.h);
    this.hasFitted = true;
    if (this.isOpen) this.live.reloadWorld(this.state, this.camera, true);
    this.syncHeader();
    this.inspector.refresh();
    this.updateStatus();
  }

  private setTimeOfDay(hours: number): void {
    const h = Math.max(0, Math.min(24, hours));
    this.timeSlider.value = String(h);
    this.timeReadout.textContent = formatClockHour(h);
    this.live.setTimeOfDay(h);
  }

  private syncToolbarToggles(): void {
    this.symBtn.textContent = symmetryLabel(this.state.symmetry);
    this.symBtn.classList.toggle("is-active", this.state.symmetry !== "off");
    this.gridBtn.classList.toggle("is-active", this.state.showGrid);
    this.inspectorBtn.classList.toggle("is-active", this.inspectorVisible);
  }

  private applyInspectorPatch(patch: SelectedObjectPatch, structural: boolean): void {
    if (!this.state.updateSelected(patch, true)) return;
    const movedLive = !structural && this.live.moveSelectedLive(this.state, this.state.selected);
    if (structural || (!movedLive && (this.state.selected?.kind === "lamp" || this.state.selected?.kind === "prop" || this.state.selected?.kind === "entity"))) {
      this.live.reloadWorld(this.state, this.camera, true);
    }
    this.opts.onDirty?.();
    this.syncHeader();
    this.inspector.refresh();
  }

  private rotateSelectedObject(deltaRad: number): void {
    if (!this.state.rotateSelected(deltaRad, true)) return;
    if (!this.live.moveSelectedLive(this.state, this.state.selected) && this.state.selected?.kind === "entity") {
      this.live.reloadWorld(this.state, this.camera, true);
    }
    this.opts.onDirty?.();
    this.syncHeader();
    this.inspector.refresh();
  }

  private deleteSelectedObject(): void {
    if (!this.state.deleteSelected(true)) return;
    this.live.reloadWorld(this.state, this.camera, true);
    this.opts.onDirty?.();
    this.syncHeader();
    this.inspector.refresh();
  }

  private duplicateSelectedObjects(): void {
    const duped = this.state.duplicateSelected();
    if (duped.length === 0) return;
    this.live.reloadWorld(this.state, this.camera, true);
    this.opts.onDirty?.();
    this.syncHeader();
    this.inspector.refresh();
    this.opts.onToast?.("Duplicated", `${duped.length} object${duped.length === 1 ? "" : "s"}`);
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
      : `${v.errors.length} ERR · A:${spA} B:${spB}`;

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
            this.camera.centerOn(issue.x!, issue.y!);
          });
        }
        list.append(li);
      }
      this.validDrawer.append(list);
    }
  }

  private updateStatus(): void {
    this.statusZoom.textContent = `View ${this.camera.viewHeight.toFixed(1)} m`;
    const { hoverTx, hoverTy, hoverWx, hoverWy } = this.input;
    if (!this.state.inside(hoverTx, hoverTy)) {
      this.statusCoords.textContent = "Tile —";
      this.statusTile.textContent = "";
      return;
    }
    this.statusCoords.textContent = `(${hoverWx.toFixed(1)}, ${hoverWy.toFixed(1)}) · Tile [${hoverTx}, ${hoverTy}]`;
    const t = this.state.sampleTile(hoverTx, hoverTy);
    if (!t) return;
    const parts = [SOLID_NAME[t.solid] ?? "Floor", `Floor: ${FLOOR_NAME[t.floor] ?? t.floor}`];
    if (t.solid !== SOLID.Floor) parts.push(`Wall: ${WALL_NAME[t.wall] ?? t.wall}`);
    if ((t.flags & TILE_FLAG.Covered) !== 0) parts.push("Covered");
    this.statusTile.textContent = parts.join(" · ");
  }

  private performUndo(): void {
    if (!this.state.undo()) return;
    this.live.syncAfterHistory(this.state, this.camera);
    this.opts.onDirty?.();
    this.syncHeader();
    this.inspector.refresh();
  }

  private performRedo(): void {
    if (!this.state.redo()) return;
    this.live.syncAfterHistory(this.state, this.camera);
    this.opts.onDirty?.();
    this.syncHeader();
    this.inspector.refresh();
  }

  /** Bind or clear the active Dota-style Custom Game folder package for direct Save support. */
  bindPackage(pkgName: string | null): void {
    this.boundPackage = pkgName;
    this.syncPackageButton();
  }

  private syncPackageButton(): void {
    if (this.opts.embedded) {
      this.savePkgBtn.hidden = !this.opts.onSavePackage && !this.boundPackage;
      this.savePkgBtn.textContent = "Save Map [Ctrl+S]";
      this.savePkgBtn.title = this.boundPackage
        ? `Save map directly to addons/${this.boundPackage}/ (Ctrl+S)`
        : "Save map to active project (Ctrl+S)";
      return;
    }
    const canSave = canCreateAddonPackage();
    this.savePkgBtn.hidden = !canSave && !this.boundPackage;
    this.savePkgBtn.textContent = this.boundPackage ? `Save · ${this.boundPackage}` : "Save as Game";
    this.savePkgBtn.title = this.boundPackage
      ? `Write edited map directly into addons/${this.boundPackage}/maps/`
      : "Save this tweaked map as a new Dota-style Custom Game package in addons/";
  }

  private async saveToPackage(): Promise<boolean> {
    const json = this.getMapJson();
    if (this.opts.onSavePackage) {
      return (await this.opts.onSavePackage(json)) === true;
    }
    if (this.boundPackage) {
      const ok = await saveAddonPackageMap(this.boundPackage, json);
      this.opts.onToast?.(ok ? "Package Map Saved" : "Save Failed", ok ? `Updated addons/${this.boundPackage}/maps/` : `Could not write map for ${this.boundPackage}.`);
      return ok;
    }
    const baseId = (this.state.id || "custom-game").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "custom-game";
    const id = `${baseId}-${Math.floor(Date.now() / 1000) % 10000}`;
    const modeInfo = TEST_MODES.find((m) => m.id === this.modeSelect.value) ?? TEST_MODES[0]!;
    const created = await createNewAddonPackage({
      id,
      title: this.state.name || "Custom Game",
      baseMode: modeInfo.id === "sandbox" ? "tdm" : modeInfo.id,
      baseMap: "dust-yard",
    });
    if (!created.ok) {
      this.opts.onToast?.("Could Not Create Package", created.error);
      return false;
    }
    const saved = await saveAddonPackageMap(created.id, json);
    this.bindPackage(created.id);
    this.opts.onToast?.(
      saved ? "Custom Game Created" : "Package Created",
      saved ? `Saved to addons/${created.id}/ — ready to Play or Host under Custom.` : `Created addons/${created.id}/`,
    );
    return saved;
  }

  private exportJson(): void {
    const json = JSON.stringify(this.state.toJsonMap(), null, 2);
    const a = document.createElement("a");
    a.href = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
    a.download = `${this.state.id || "custom-map"}.scrimmap.json`;
    a.click();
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
    const saved = this.camera.snapshot();
    const opts = this.live.buildOptions(this.state);
    this.opts.onReturnFromTestPlay(opts, (game) => {
      this.camera.setMapBounds(this.state.w, this.state.h);
      this.camera.restore(saved);
      this.live.prepareGame(game, this.state, this.camera);
    });
  }

  private exitToMenu(): void {
    this.testing = false;
    this.returnBar.hidden = true;
    this.hide();
    this.opts.onExitToMenu();
  }

  private onResize = (): void => {
    if (this.isOpen) this.measureViewport();
  };

  private frame = (now: number): void => {
    if (!this.isOpen) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.measureViewport();
    this.input.stepPan(dt);
    if (this.camera.update(dt)) this.updateStatus();
    this.live.syncCamera(this.camera);
    this.overlay.render(this.state, this.camera, {
      hoverTx: this.input.hoverTx,
      hoverTy: this.input.hoverTy,
      hoverWx: this.input.hoverWx,
      hoverWy: this.input.hoverWy,
      hoverRef: this.input.hoverRef,
      rectStart: this.input.rectStart,
      marquee: this.input.marquee,
      validation: this.state.validate(),
      liveCam: this.live.liveGame?.camera,
      time: now * 0.001,
    });
    this.rafId = requestAnimationFrame(this.frame);
  };
}
