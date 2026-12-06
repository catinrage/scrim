/**
 * Compact right-side Inspector & Layers panel for Scrim Hammer:
 * - Live property inspector for the selected spawn, lamp, prop, rack, door,
 *   dummy, waypoint, or region (team, weapon, door type, lamp kind, label,
 *   size, coordinates, rotation, scale)
 * - Gizmo layer visibility toggles, Grid & Snap switches, and quick lighting presets.
 */
import type { LampKind } from "../maps/json-map";
import type { Team } from "../sim/types";
import { el } from "../ui/dom";
import { DOOR_OPTIONS, LAMP_OPTIONS, RACK_WEAPONS, TIME_PRESETS_UI } from "./palette";
import type { SelectedObjectPatch } from "./selection";
import type { EditorState, GizmoVisibility } from "./state";

export interface InspectorCallbacks {
  onPatch(patch: SelectedObjectPatch, structural: boolean): void;
  onRotate(deltaRad: number): void;
  onDelete(): void;
  onDuplicate?(): void;
  onToggleView(): void;
  onTimePreset(hour: number): void;
}

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

export class EditorInspector {
  readonly root: HTMLElement;
  private readonly selBody: HTMLElement;
  private readonly layersBody: HTMLElement;
  private readonly statsBody: HTMLElement;

  constructor(
    private readonly state: EditorState,
    private readonly cb: InspectorCallbacks,
  ) {
    this.root = el("aside", "ed-inspector");
    this.selBody = el("div", "ed-sec ed-ins-sel");
    this.layersBody = el("div", "ed-sec ed-ins-layers");
    this.statsBody = el("div", "ed-sec ed-ins-stats");
    this.root.append(this.selBody, this.layersBody, this.statsBody);
    this.refresh();
  }

  refresh(): void {
    this.renderSelection();
    this.renderLayers();
    this.renderStats();
  }

  private renderSelection(): void {
    this.selBody.replaceChildren();
    const count = this.state.selection.length;
    if (count > 1) {
      const head = el("div", "ed-sec-head");
      head.append(el("span", "ed-sec-title k-label k-label--gold", `${count} Objects Selected`));
      this.selBody.append(head);

      const actions = el("div", "ed-seg-row");
      const dupBtn = el("button", "ed-btn ed-seg-btn", "Dup [Ctrl+D]");
      dupBtn.type = "button";
      dupBtn.addEventListener("click", () => this.cb.onDuplicate?.());
      const delBtn = el("button", "ed-btn ed-seg-btn ed-btn--danger", "Delete All [Del]");
      delBtn.type = "button";
      delBtn.addEventListener("click", () => this.cb.onDelete());
      actions.append(dupBtn, delBtn);
      this.selBody.append(actions);

      this.selBody.append(
        el("p", "ed-note", "Drag any selected item to move the group together · R rotates all · Ctrl+C / Ctrl+V copies & pastes."),
      );
      return;
    }

    const info = this.state.inspectSelected();
    const head = el("div", "ed-sec-head");
    head.append(el("span", "ed-sec-title k-label k-label--gold", info ? info.title : "Inspector"));
    this.selBody.append(head);

    if (!info) {
      this.selBody.append(
        el("p", "ed-note", "Select [V] any spawn, lamp, vehicle, door, rack, prop, waypoint, or region on the live map. Shift+Click or Shift+Drag for multi-select."),
      );
      return;
    }

    // Quick action bar: Rotate / Delete.
    const actions = el("div", "ed-seg-row");
    if (info.canRotate) {
      const rotBtn = el("button", "ed-btn ed-seg-btn", "Rot 90° [R]");
      rotBtn.type = "button";
      rotBtn.addEventListener("click", () => this.cb.onRotate(Math.PI / 2));
      actions.append(rotBtn);
    }
    const delBtn = el("button", "ed-btn ed-seg-btn ed-btn--danger", "Delete [Del]");
    delBtn.type = "button";
    delBtn.addEventListener("click", () => this.cb.onDelete());
    actions.append(delBtn);
    this.selBody.append(actions);

    const fields = el("div", "ed-ins-fields");

    // X / Y coordinates.
    const posWrap = el("div", "ed-size-pair");
    const xIn = numInput(info.x, 0.25, this.state.w - 0.25, 0.25, (v) => this.cb.onPatch({ x: v }, info.ref.kind === "entity"));
    const yIn = numInput(info.y, 0.25, this.state.h - 0.25, 0.25, (v) => this.cb.onPatch({ y: v }, info.ref.kind === "entity"));
    posWrap.append(xIn, el("span", "ed-dim-x", ","), yIn);
    fields.append(fieldRow("Pos (m)", posWrap));

    // Angle (degrees).
    if (info.canRotate) {
      const deg = Math.round(info.angle * RAD_TO_DEG);
      const angIn = numInput(deg, -180, 180, 15, (v) => this.cb.onPatch({ angle: v * DEG_TO_RAD }, info.ref.kind === "entity"));
      fields.append(fieldRow("Angle (°)", angIn));
    }

    // Team selector (spawn, flag, buy-zone).
    if (info.team !== undefined) {
      const row = el("div", "ed-seg-row");
      for (const [team, lbl] of [[0, "Team A"], [1, "Team B"]] as const) {
        const btn = el("button", "ed-btn ed-seg-btn", lbl);
        btn.type = "button";
        btn.classList.toggle("is-active", info.team === team);
        btn.addEventListener("click", () => this.cb.onPatch({ team: team as Team }, false));
        row.append(btn);
      }
      fields.append(fieldRow("Team", row));
    }

    // Lamp kind & scale.
    if (info.lampKind !== undefined) {
      const sel = el("select", "ed-select");
      for (const l of LAMP_OPTIONS) {
        const opt = el("option", "", l.label);
        opt.value = l.id;
        opt.selected = info.lampKind === l.id;
        sel.append(opt);
      }
      sel.addEventListener("change", () => this.cb.onPatch({ lampKind: sel.value as LampKind }, true));
      fields.append(fieldRow("Lamp", sel));
      if (info.lightRadius !== undefined) {
        fields.append(fieldRow("Reach", el("span", "ed-ins-val k-label", `${info.lightRadius.toFixed(1)} m`)));
      }
    }

    // Weapon selector for racks.
    if (info.propKind === "rack") {
      const sel = el("select", "ed-select");
      for (const w of RACK_WEAPONS) {
        const opt = el("option", "", w.label);
        opt.value = w.id;
        opt.selected = info.weapon === w.id;
        sel.append(opt);
      }
      sel.addEventListener("change", () => this.cb.onPatch({ weapon: sel.value }, true));
      fields.append(fieldRow("Weapon", sel));
    }

    // Door definition selector.
    if (info.doorDef !== undefined) {
      const sel = el("select", "ed-select");
      for (const d of DOOR_OPTIONS) {
        const opt = el("option", "", d.label);
        opt.value = d.id;
        opt.selected = info.doorDef === d.id;
        sel.append(opt);
      }
      sel.addEventListener("change", () => this.cb.onPatch({ doorDef: sel.value }, true));
      fields.append(fieldRow("Door", sel));
    }

    // Scale for lamps & props.
    if (info.scale !== undefined) {
      const scIn = numInput(info.scale, 0.5, 2.0, 0.1, (v) => this.cb.onPatch({ scale: v }, true));
      fields.append(fieldRow("Scale", scIn));
    }

    // Label / Name for regions & beacons.
    if (info.label !== undefined) {
      const inp = el("input", "ed-input ed-ins-text");
      inp.type = "text";
      inp.maxLength = 32;
      inp.value = info.label;
      inp.addEventListener("change", () => this.cb.onPatch({ label: inp.value.trim() }, false));
      fields.append(fieldRow("Label", inp));
    }

    // Region width × height.
    if (info.w !== undefined && info.h !== undefined) {
      const szWrap = el("div", "ed-size-pair");
      const wIn = numInput(info.w, 2, 64, 1, (v) => this.cb.onPatch({ w: v }, false));
      const hIn = numInput(info.h, 2, 64, 1, (v) => this.cb.onPatch({ h: v }, false));
      szWrap.append(wIn, el("span", "ed-dim-x", "×"), hIn);
      fields.append(fieldRow("Size (m)", szWrap));
    }

    // Waypoint route.
    if (info.route !== undefined) {
      const inp = el("input", "ed-input ed-ins-text");
      inp.type = "text";
      inp.maxLength = 32;
      inp.placeholder = "shared";
      inp.value = info.route;
      inp.addEventListener("change", () => this.cb.onPatch({ route: inp.value.trim() }, false));
      fields.append(fieldRow("Route", inp));
    }

    this.selBody.append(fields);
  }

  private renderLayers(): void {
    this.layersBody.replaceChildren();
    this.layersBody.append(el("div", "ed-sec-title k-label", "Viewport & Gizmos"));

    const topRow = el("div", "ed-seg-row");
    const gridBtn = el("button", "ed-btn ed-seg-btn", "Grid [G]");
    gridBtn.type = "button";
    gridBtn.classList.toggle("is-active", this.state.showGrid);
    gridBtn.addEventListener("click", () => {
      this.state.showGrid = !this.state.showGrid;
      this.refresh();
      this.cb.onToggleView();
    });
    const snapBtn = el("button", "ed-btn ed-seg-btn", "Tile Snap");
    snapBtn.type = "button";
    snapBtn.classList.toggle("is-active", this.state.gridSnap);
    snapBtn.title = "Snap moved objects to tile centers (hold Shift to toggle temporarily)";
    snapBtn.addEventListener("click", () => {
      this.state.gridSnap = !this.state.gridSnap;
      this.refresh();
      this.cb.onToggleView();
    });
    topRow.append(gridBtn, snapBtn);
    this.layersBody.append(topRow);

    const gizmoGrid = el("div", "ed-swatch-grid");
    const toggles: readonly [keyof GizmoVisibility, string][] = [
      ["spawns", "Spawns"],
      ["lights", "Lights"],
      ["objects", "Props/Doors"],
      ["regions", "Regions"],
      ["waypoints", "Waypoints"],
    ];
    for (const [key, label] of toggles) {
      const btn = el("button", "ed-btn ed-swatch-tile", label);
      btn.type = "button";
      btn.classList.toggle("is-active", this.state.gizmos[key]);
      btn.addEventListener("click", () => {
        this.state.gizmos[key] = !this.state.gizmos[key];
        this.refresh();
        this.cb.onToggleView();
      });
      gizmoGrid.append(btn);
    }
    this.layersBody.append(gizmoGrid);

    this.layersBody.append(el("div", "ed-sec-title k-label", "Quick Lighting"));
    const lightRow = el("div", "ed-seg-row");
    for (const preset of TIME_PRESETS_UI) {
      const btn = el("button", "ed-btn ed-seg-btn", preset.label);
      btn.type = "button";
      btn.addEventListener("click", () => this.cb.onTimePreset(preset.hour));
      lightRow.append(btn);
    }
    this.layersBody.append(lightRow);
  }

  private renderStats(): void {
    this.statsBody.replaceChildren();
    const s = this.state;
    const doors = s.entities.filter((e) => e.kind === "door").length;
    const vehicles = s.entities.filter((e) => e.kind === "pickup" || e.kind === "humvee" || e.kind === "quad" || e.kind === "car" || e.kind === "tank").length;
    const regions = s.entities.length - doors - vehicles;
    const grid = el("div", "ed-stat-grid");
    grid.append(
      statItem("Spawns", String(s.spawns.length)),
      statItem("Lamps", String(s.lamps.length)),
      statItem("Props", String(s.props.length)),
      statItem("Vehicles", String(vehicles)),
      statItem("Doors", String(doors)),
      statItem("Regions", String(regions)),
    );
    this.statsBody.append(el("div", "ed-sec-title k-label", "Scene Summary"), grid);
  }
}

function statItem(label: string, value: string): HTMLElement {
  const cell = el("div", "ed-stat-cell");
  cell.append(el("span", "ed-stat-k", label), el("span", "ed-stat-v", value));
  return cell;
}

function numInput(value: number, min: number, max: number, step: number, onCommit: (val: number) => void): HTMLInputElement {
  const inp = el("input", "ed-input ed-num");
  inp.type = "number";
  inp.min = String(min);
  inp.max = String(max);
  inp.step = String(step);
  inp.value = String(Math.round(value * 100) / 100);
  inp.addEventListener("change", () => {
    const n = Number(inp.value);
    if (Number.isFinite(n)) onCommit(n);
  });
  return inp;
}

function fieldRow(label: string, control: HTMLElement): HTMLElement {
  const row = el("div", "ed-field");
  row.append(el("span", "ed-field-lbl k-label", label), control);
  return row;
}
