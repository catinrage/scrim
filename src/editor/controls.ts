/**
 * Slim left tool/layer/entity rail and New Blank Map modal for Scrim Hammer.
 * Pure DOM builders using Scrim's ui/dom helpers and .kit design tokens.
 */
import { FLOOR, type FloorMaterial } from "../sim/map-types";
import { el } from "../ui/dom";
import { DOOR_OPTIONS, ENTITY_PALETTE, FLOOR_SWATCHES, LAYERS, RACK_WEAPONS, SOLID_SWATCHES, TOOLS, WALL_SWATCHES } from "./palette";
import { MAX_MAP_SIZE, MIN_MAP_SIZE, type BrushSize, type EditorState } from "./state";

export interface RailCallbacks {
  onChange(): void;
}

export class EditorRail {
  readonly root: HTMLElement;
  private readonly toolBtns = new Map<string, HTMLButtonElement>();
  private readonly sizeBtns = new Map<BrushSize, HTMLButtonElement>();
  private readonly layerBtns = new Map<string, HTMLButtonElement>();
  private readonly brushSection: HTMLElement;
  private readonly layerSection: HTMLElement;
  private readonly paletteBody: HTMLElement;

  constructor(
    private readonly state: EditorState,
    private readonly cb: RailCallbacks,
  ) {
    this.root = el("aside", "ed-rail");

    // Tools section.
    const toolSec = el("div", "ed-sec");
    toolSec.append(el("div", "ed-sec-title k-label", "Tools"));
    const toolGrid = el("div", "ed-tool-grid");
    for (const t of TOOLS) {
      const btn = el("button", "ed-btn ed-tool-btn");
      btn.type = "button";
      btn.title = `${t.tip} (${t.key})`;
      btn.append(el("span", "ed-tool-name", t.label), el("span", "ed-key", t.key));
      btn.addEventListener("click", () => {
        this.state.tool = t.id;
        this.refresh();
        this.cb.onChange();
      });
      this.toolBtns.set(t.id, btn);
      toolGrid.append(btn);
    }
    toolSec.append(toolGrid);
    this.root.append(toolSec);

    // Brush size section.
    this.brushSection = el("div", "ed-sec");
    this.brushSection.append(el("div", "ed-sec-title k-label", "Brush Size"));
    const sizeRow = el("div", "ed-seg-row");
    for (const sz of [1, 2, 3] as const) {
      const btn = el("button", "ed-btn ed-seg-btn", `${sz}×${sz}`);
      btn.type = "button";
      btn.addEventListener("click", () => {
        this.state.brushSize = sz;
        this.refresh();
        this.cb.onChange();
      });
      this.sizeBtns.set(sz, btn);
      sizeRow.append(btn);
    }
    this.brushSection.append(sizeRow);
    this.root.append(this.brushSection);

    // Paint layer tabs.
    this.layerSection = el("div", "ed-sec");
    this.layerSection.append(el("div", "ed-sec-title k-label", "Paint Layer"));
    const layerRow = el("div", "ed-seg-row");
    for (const l of LAYERS) {
      const btn = el("button", "ed-btn ed-seg-btn", l.label);
      btn.type = "button";
      btn.addEventListener("click", () => {
        this.state.layer = l.id;
        if (this.state.tool === "entity" || this.state.tool === "select") this.state.tool = "brush";
        this.refresh();
        this.cb.onChange();
      });
      this.layerBtns.set(l.id, btn);
      layerRow.append(btn);
    }
    this.layerSection.append(layerRow);
    this.root.append(this.layerSection);

    // Dynamic palette (material swatches or entity catalog).
    this.paletteBody = el("div", "ed-sec ed-palette");
    this.root.append(this.paletteBody);

    this.refresh();
  }

  refresh(): void {
    const s = this.state;
    for (const [id, btn] of this.toolBtns) btn.classList.toggle("is-active", s.tool === id);
    for (const [sz, btn] of this.sizeBtns) btn.classList.toggle("is-active", s.brushSize === sz);
    for (const [id, btn] of this.layerBtns) btn.classList.toggle("is-active", s.layer === id);

    const tileMode = s.tool === "brush" || s.tool === "rect" || s.tool === "fill" || s.tool === "eyedropper";
    this.brushSection.hidden = s.tool !== "brush";
    this.layerSection.hidden = !tileMode;
    this.renderPalette();
  }

  private renderPalette(): void {
    const s = this.state;
    this.paletteBody.replaceChildren();

    if (s.tool === "select") {
      this.paletteBody.append(
        el("div", "ed-sec-title k-label", "Select & Move [V]"),
        el("p", "ed-note", "Click any spawn, lamp, vehicle, door, rack, prop, waypoint, or region on the live 3D map."),
        el("p", "ed-note", "Shift+Click multi-selects · Shift+Drag marquee selects · Ctrl+C/V/D copies, pastes & duplicates · R rotates · Del removes."),
      );
      return;
    }

    if (s.tool === "entity") {
      this.renderEntityPalette();
      return;
    }

    if (s.tool === "erase") {
      this.paletteBody.append(
        el("div", "ed-sec-title k-label", "Eraser [X]"),
        el("p", "ed-note", "Click removes the nearest object/spawn/lamp, or lowers a solid wall tile back to open floor live."),
      );
      return;
    }

    if (s.layer === "solid") {
      this.paletteBody.append(el("div", "ed-sec-title k-label", "2.5D Wall Height"));
      const list = el("div", "ed-swatch-col");
      for (const item of SOLID_SWATCHES) {
        const btn = el("button", "ed-btn ed-swatch-row");
        btn.type = "button";
        btn.classList.toggle("is-active", s.solidValue === item.id);
        const chip = el("i", "ed-chip");
        chip.style.background = item.color;
        btn.append(chip, el("span", "ed-swatch-name", item.name), el("span", "ed-swatch-meta", item.height));
        btn.addEventListener("click", () => {
          s.solidValue = item.id;
          this.refresh();
          this.cb.onChange();
        });
        list.append(btn);
      }
      this.paletteBody.append(list);
      return;
    }

    if (s.layer === "floor") {
      this.paletteBody.append(el("div", "ed-sec-title k-label", "Floor Material"));
      const grid = el("div", "ed-swatch-grid");
      for (const item of FLOOR_SWATCHES) {
        const btn = el("button", "ed-btn ed-swatch-tile");
        btn.type = "button";
        btn.classList.toggle("is-active", s.floorValue === item.id);
        const chip = el("i", "ed-chip");
        chip.style.background = item.color;
        btn.append(chip, el("span", "ed-swatch-name", item.name));
        btn.addEventListener("click", () => {
          s.floorValue = item.id;
          this.refresh();
          this.cb.onChange();
        });
        grid.append(btn);
      }
      this.paletteBody.append(grid);
      return;
    }

    if (s.layer === "wall") {
      this.paletteBody.append(el("div", "ed-sec-title k-label", "Wall Material"));
      const grid = el("div", "ed-swatch-grid");
      for (const item of WALL_SWATCHES) {
        const btn = el("button", "ed-btn ed-swatch-tile");
        btn.type = "button";
        btn.classList.toggle("is-active", s.wallValue === item.id);
        const chip = el("i", "ed-chip");
        chip.style.background = item.color;
        btn.append(chip, el("span", "ed-swatch-name", item.name));
        btn.addEventListener("click", () => {
          s.wallValue = item.id;
          this.refresh();
          this.cb.onChange();
        });
        grid.append(btn);
      }
      this.paletteBody.append(grid);
      return;
    }

    this.paletteBody.append(el("div", "ed-sec-title k-label", "Covered Roof Flag"));
    const row = el("div", "ed-seg-row");
    for (const val of [true, false]) {
      const btn = el("button", "ed-btn ed-seg-btn", val ? "Roof On" : "Open Sky");
      btn.type = "button";
      btn.classList.toggle("is-active", s.coveredValue === val);
      btn.addEventListener("click", () => {
        s.coveredValue = val;
        this.refresh();
        this.cb.onChange();
      });
      row.append(btn);
    }
    this.paletteBody.append(row, el("p", "ed-note", "Covered tiles cast indoor shade and block rain & sunlight while staying visible top-down."));
  }

  private renderEntityPalette(): void {
    const s = this.state;
    const groups = ["Spawns", "Lights", "Vehicles", "Objects", "Regions"] as const;
    for (const group of groups) {
      this.paletteBody.append(el("div", "ed-sec-title k-label", group));
      const grid = el("div", "ed-swatch-grid");
      for (const item of ENTITY_PALETTE.filter((e) => e.group === group)) {
        const btn = el("button", "ed-btn ed-swatch-tile");
        btn.type = "button";
        btn.classList.toggle("is-active", s.entityKind === item.id);
        const dot = el("i", "ed-dot");
        dot.style.background = item.color;
        btn.append(dot, el("span", "ed-swatch-name", item.label));
        btn.addEventListener("click", () => {
          s.entityKind = item.id;
          this.refresh();
          this.cb.onChange();
        });
        grid.append(btn);
      }
      this.paletteBody.append(grid);
    }

    const active = ENTITY_PALETTE.find((e) => e.id === s.entityKind);
    if (!active) return;

    const propsBox = el("div", "ed-entity-opts");
    if (active.hasWeapon) {
      const sel = el("select", "ed-select");
      for (const w of RACK_WEAPONS) {
        const opt = el("option", "", w.label);
        opt.value = w.id;
        opt.selected = s.entityWeapon === w.id;
        sel.append(opt);
      }
      sel.addEventListener("change", () => {
        s.entityWeapon = sel.value;
      });
      propsBox.append(fieldRow("Weapon", sel));
    }
    if (active.hasDoor) {
      const sel = el("select", "ed-select");
      for (const d of DOOR_OPTIONS) {
        const opt = el("option", "", d.label);
        opt.value = d.id;
        opt.selected = s.entityDoorDef === d.id;
        sel.append(opt);
      }
      sel.addEventListener("change", () => {
        s.entityDoorDef = sel.value;
      });
      propsBox.append(fieldRow("Type", sel));
    }
    if (active.hasTeam) {
      const row = el("div", "ed-seg-row");
      for (const [team, lbl] of [[0, "Team A"], [1, "Team B"]] as const) {
        const btn = el("button", "ed-btn ed-seg-btn", lbl);
        btn.type = "button";
        btn.classList.toggle("is-active", s.entityTeam === team);
        btn.addEventListener("click", () => {
          s.entityTeam = team;
          this.refresh();
        });
        row.append(btn);
      }
      propsBox.append(fieldRow("Team", row));
    }
    if (active.hasLabel) {
      const inp = el("input", "ed-input");
      inp.type = "text";
      inp.maxLength = 32;
      inp.value = s.entityLabel;
      inp.addEventListener("input", () => {
        s.entityLabel = inp.value;
      });
      propsBox.append(fieldRow("Name", inp));
    }
    if (active.hasSize) {
      const wrap = el("div", "ed-size-pair");
      const wIn = el("input", "ed-input ed-num");
      wIn.type = "number";
      wIn.min = "2";
      wIn.max = "64";
      wIn.value = String(s.entityRegionW);
      wIn.addEventListener("change", () => {
        s.entityRegionW = Math.max(2, Math.min(64, Number(wIn.value) || 6));
      });
      const hIn = el("input", "ed-input ed-num");
      hIn.type = "number";
      hIn.min = "2";
      hIn.max = "64";
      hIn.value = String(s.entityRegionH);
      hIn.addEventListener("change", () => {
        s.entityRegionH = Math.max(2, Math.min(64, Number(hIn.value) || 6));
      });
      wrap.append(wIn, el("span", "ed-dim-x", "×"), hIn);
      propsBox.append(fieldRow("Size (m)", wrap));
    }

    if (propsBox.childElementCount > 0) this.paletteBody.append(propsBox);
    this.paletteBody.append(el("p", "ed-note", "Click to place · Right-click to remove · R rotates 90°."));
  }
}

function fieldRow(label: string, control: HTMLElement): HTMLElement {
  const row = el("div", "ed-field");
  row.append(el("span", "ed-field-lbl k-label", label), control);
  return row;
}

/** Modal dialog for creating a new blank map with configurable dimensions & base floor. */
export function buildNewMapModal(onCreate: (w: number, h: number, name: string, floor: FloorMaterial) => void): {
  readonly root: HTMLElement;
  open(curW: number, curH: number): void;
  close(): void;
} {
  const root = el("div", "ed-modal-backdrop");
  root.hidden = true;
  const card = el("div", "ed-modal");
  card.append(el("h2", "ed-modal-title", "New Blank Map"));

  const nameIn = el("input", "ed-input");
  nameIn.type = "text";
  nameIn.maxLength = 64;
  nameIn.value = "Custom Arena";

  const wIn = el("input", "ed-input ed-num");
  wIn.type = "number";
  wIn.min = String(MIN_MAP_SIZE);
  wIn.max = String(MAX_MAP_SIZE);
  wIn.value = "32";

  const hIn = el("input", "ed-input ed-num");
  hIn.type = "number";
  hIn.min = String(MIN_MAP_SIZE);
  hIn.max = String(MAX_MAP_SIZE);
  hIn.value = "24";

  const floorSel = el("select", "ed-select");
  for (const f of FLOOR_SWATCHES) {
    const opt = el("option", "", f.name);
    opt.value = String(f.id);
    if (f.id === FLOOR.sand) opt.selected = true;
    floorSel.append(opt);
  }

  const sizeWrap = el("div", "ed-size-pair");
  sizeWrap.append(wIn, el("span", "ed-dim-x", "×"), hIn);

  const actions = el("div", "ed-modal-actions");
  const cancelBtn = el("button", "ed-btn", "Cancel");
  cancelBtn.type = "button";
  const createBtn = el("button", "ed-btn ed-btn--gold", "Create Map");
  createBtn.type = "button";
  actions.append(cancelBtn, createBtn);

  card.append(fieldRow("Name", nameIn), fieldRow("Size (m)", sizeWrap), fieldRow("Base Floor", floorSel), actions);
  root.append(card);

  const close = (): void => {
    root.hidden = true;
  };
  cancelBtn.addEventListener("click", close);
  root.addEventListener("click", (e) => {
    if (e.target === root) close();
  });
  createBtn.addEventListener("click", () => {
    const w = Math.max(MIN_MAP_SIZE, Math.min(MAX_MAP_SIZE, Number(wIn.value) || 32));
    const h = Math.max(MIN_MAP_SIZE, Math.min(MAX_MAP_SIZE, Number(hIn.value) || 24));
    const floor = (Number(floorSel.value) || FLOOR.sand) as FloorMaterial;
    onCreate(w, h, nameIn.value.trim() || "Custom Arena", floor);
    close();
  });

  return {
    root,
    open(curW: number, curH: number) {
      wIn.value = String(curW);
      hIn.value = String(curH);
      root.hidden = false;
      nameIn.focus();
      nameIn.select();
    },
    close,
  };
}
