/**
 * Scrim Tools 3D Models Editor (`data/models.json`) & Starter Templates.
 *
 * Provides one-click SDF model templates ("Energy Blade", "Plasma Carbine", "Crystal Obelisk"),
 * live part & material editing, bounding-box & atlas-budget telemetry, and strict JSON validation.
 */
import { MATERIALS, MODELS } from "../client/looks/models";
import {
  compileCustomModels,
  CUSTOM_MATERIAL_PATTERNS,
  CUSTOM_MODEL_KINDS,
  CUSTOM_PART_OPS,
  CUSTOM_PART_SHAPES,
  MAX_CUSTOM_ITEM_PARTS,
  MAX_CUSTOM_MATERIALS,
  MAX_CUSTOM_MODEL_PARTS,
  MAX_CUSTOM_MODELS,
  parseModelsData,
  type CustomMaterialPattern,
  type CustomMaterialSpec,
  type CustomModelKind,
  type CustomModelSpec,
  type CustomPartOp,
  type CustomPartShape,
  type PackageModelsData,
} from "../packages/models";
import { atlasRows, MAX_MATERIALS, MAX_ROWS, modelBounds } from "../render/model-atlas";
import { el } from "../ui/dom";

export type ModelStarterKey = "energy-blade" | "plasma-carbine" | "crystal-obelisk";

export interface ModelStarterTemplate {
  readonly key: ModelStarterKey;
  readonly label: string;
  readonly materials: Readonly<Record<string, CustomMaterialSpec>>;
  readonly modelId: string;
  readonly model: CustomModelSpec;
}

/** One-click starter 3D SDF models modders can insert directly into `data/models.json`. */
export const MODEL_STARTER_TEMPLATES: readonly ModelStarterTemplate[] = [
  {
    key: "energy-blade",
    label: "Energy Blade",
    materials: {
      "dark-titanium": { color: "#2b303a", roughness: 0.35, metallic: 0.85, pattern: "metal" },
      "plasma-cyan": { color: "#19d4ff", roughness: 0.2, emissive: "#22e6ff", emissiveStrength: 2.6, pattern: "emissive" },
    },
    modelId: "energy-blade",
    model: {
      kind: "item",
      scale: 1,
      parts: [
        { shape: "cylinder", pos: [-0.07, 0, 0], size: [0.14, 0.026, 0.026], material: "dark-titanium", detail: "ribs", n: 6 },
        { shape: "sphere", pos: [-0.145, 0, 0], size: [0.032, 0.032, 0.032], material: "plasma-cyan", anim: "pulse" },
        { shape: "box", pos: [0.005, 0, 0], size: [0.02, 0.095, 0.024], round: 0.006, material: "dark-titanium" },
        { shape: "capsule", pos: [0.04, 0, 0], size: [0.06, 0.024, 0.024], material: "plasma-cyan" },
        { shape: "box", pos: [0.24, 0, 0], size: [0.38, 0.034, 0.008], round: 0.003, taper: 0.15, material: "plasma-cyan" },
        { shape: "box", pos: [0.18, 0, 0], size: [0.24, 0.012, 0.014], material: "dark-titanium", op: "smooth", blend: 0.004 },
      ],
    },
  },
  {
    key: "plasma-carbine",
    label: "Plasma Carbine",
    materials: {
      "cobalt-alloy": { color: "#26334a", roughness: 0.38, metallic: 0.78, pattern: "metal" },
      "plasma-core": { color: "#38f5b8", roughness: 0.2, emissive: "#38f5b8", emissiveStrength: 2.8, pattern: "emissive" },
    },
    modelId: "plasma-carbine",
    model: {
      kind: "item",
      scale: 1,
      parts: [
        { shape: "box", pos: [-0.21, 0, 0.035], size: [0.16, 0.044, 0.072], round: 0.006, material: "cobalt-alloy" },
        { shape: "box", pos: [0.02, 0, 0.048], size: [0.28, 0.036, 0.056], round: 0.004, material: "cobalt-alloy" },
        { shape: "box", pos: [0.04, 0, 0.082], size: [0.12, 0.024, 0.016], material: "black", anim: "recoil", travel: 0.045 },
        { shape: "box", pos: [0.0, 0, -0.025], size: [0.035, 0.028, 0.095], rot: [0, 18, 0], material: "polymer" },
        { shape: "capsule", pos: [0.17, 0, 0.054], size: [0.14, 0.028, 0.028], material: "plasma-core", anim: "pulse" },
        { shape: "cylinder", pos: [0.34, 0, 0.05], size: [0.26, 0.022, 0.022], material: "gunmetal", detail: "holes", n: 5 },
        { shape: "cone", pos: [0.49, 0, 0.05], size: [0.05, 0.028, 0.028], material: "cobalt-alloy" },
        { shape: "tube", pos: [0.03, 0, 0.112], size: [0.12, 0.032, 0.032], material: "black" },
      ],
    },
  },
  {
    key: "crystal-obelisk",
    label: "Crystal Obelisk",
    materials: {
      "obsidian-stone": { color: "#1c1f29", roughness: 0.72, metallic: 0.15, pattern: "plain" },
      "aether-crystal": { color: "#9b5cff", roughness: 0.12, emissive: "#b370ff", emissiveStrength: 2.5, pattern: "emissive" },
    },
    modelId: "crystal-obelisk",
    model: {
      kind: "prop",
      scale: 1,
      parts: [
        { shape: "disc", pos: [0, 0, 0.08], size: [0.9, 0.9, 0.16], material: "obsidian-stone" },
        { shape: "disc", pos: [0, 0, 0.22], size: [0.68, 0.68, 0.12], material: "obsidian-stone" },
        { shape: "box", pos: [0, 0, 0.85], size: [0.42, 0.42, 1.15], taper: 0.65, material: "obsidian-stone" },
        { shape: "cone", pos: [0, 0, 1.65], size: [0.46, 0.28, 0.28], rot: [0, 90, 0], material: "aether-crystal" },
        { shape: "sphere", pos: [0, 0, 1.15], size: [0.34, 0.34, 0.42], material: "aether-crystal", anim: "pulse" },
        { shape: "ring", pos: [0, 0, 1.15], size: [0.58, 0.05, 0.05], material: "aether-crystal", anim: "spin" },
      ],
    },
  },
];

export interface ModelItemStats {
  readonly id: string;
  readonly kind: CustomModelKind;
  readonly partCount: number;
  readonly maxParts: number;
  readonly size: readonly [number, number, number];
}

export interface ModelsBundleSummary {
  readonly customModels: number;
  readonly customMaterials: number;
  readonly atlasRowsUsed: number;
  readonly atlasRowsLimit: number;
  readonly atlasMaterialsUsed: number;
  readonly atlasMaterialsLimit: number;
  readonly models: readonly ModelItemStats[];
}

export function validateModelsJson(
  rawJson: string,
): { readonly ok: true; readonly data: PackageModelsData } | { readonly ok: false; readonly error: string } {
  try {
    return { ok: true, data: parseModelsData(rawJson) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function modelsToBundle(
  rawJson?: string,
): { readonly ok: true; readonly data: PackageModelsData } | { readonly ok: false; readonly error: string } {
  if (!rawJson || !rawJson.trim()) return { ok: true, data: { materials: {}, models: {} } };
  return validateModelsJson(rawJson);
}

export function bundleToModelsJson(
  data: PackageModelsData,
): { readonly ok: true; readonly json: string; readonly data: PackageModelsData } | { readonly ok: false; readonly error: string } {
  const out: Record<string, unknown> = {};
  if (data.materials && Object.keys(data.materials).length > 0) out.materials = data.materials;
  out.models = data.models;
  const json = `${JSON.stringify(out, null, 2)}\n`;
  const checked = validateModelsJson(json);
  if (!checked.ok) return checked;
  return { ok: true, json, data: checked.data };
}

/** Insert a named starter template into `bundle`, generating a unique model id if one already exists. */
export function insertStarterTemplate(bundle: PackageModelsData, key: ModelStarterKey): PackageModelsData {
  const tpl = MODEL_STARTER_TEMPLATES.find((t) => t.key === key);
  if (!tpl) return bundle;
  const materials: Record<string, CustomMaterialSpec> = { ...(bundle.materials ?? {}) };
  for (const [mId, mSpec] of Object.entries(tpl.materials)) {
    if (!materials[mId]) materials[mId] = { ...mSpec };
  }
  const models: Record<string, CustomModelSpec> = { ...bundle.models };
  let id = tpl.modelId;
  let suffix = 2;
  while (Object.hasOwn(models, id)) {
    id = `${tpl.modelId}-${suffix++}`;
  }
  models[id] = JSON.parse(JSON.stringify(tpl.model)) as CustomModelSpec;
  return { materials, models };
}

/** Compute per-model part counts, bounding boxes, and overall atlas row/material budget usage. */
export function summarizeModelsBundle(bundle: PackageModelsData): ModelsBundleSummary {
  const compiled = compileCustomModels(bundle);
  const { rows } = atlasRows([...MODELS.all, ...compiled.models]);
  const atlasMaterialsUsed = MATERIALS.size + compiled.materials.length;
  const models: ModelItemStats[] = compiled.models.map((m) => {
    const kind = compiled.kinds[m.id] ?? "item";
    const b = modelBounds(m);
    const sx = Math.round((b.max[0] - b.min[0]) * 1000) / 1000;
    const sy = Math.round((b.max[1] - b.min[1]) * 1000) / 1000;
    const sz = Math.round((b.max[2] - b.min[2]) * 1000) / 1000;
    return {
      id: m.id,
      kind,
      partCount: m.parts.length,
      maxParts: kind === "item" ? MAX_CUSTOM_ITEM_PARTS : MAX_CUSTOM_MODEL_PARTS,
      size: [sx, sy, sz],
    };
  });
  return {
    customModels: compiled.models.length,
    customMaterials: compiled.materials.length,
    atlasRowsUsed: Math.max(rows, atlasMaterialsUsed),
    atlasRowsLimit: MAX_ROWS,
    atlasMaterialsUsed,
    atlasMaterialsLimit: MAX_MATERIALS,
    models,
  };
}

const ANIM_CHOICES = ["none", "recoil", "pulse", "spin", "heat", "light", "mag", "turret", "barrel"] as const;
const COMMON_BUILTIN_MATS = ["gunmetal", "steel", "black", "polymer", "tan", "wood", "brass", "glass", "glow-red", "glow-green", "glow-amber"] as const;

type MutableBundle = {
  materials: Record<string, Record<string, unknown>>;
  models: Record<string, { kind: CustomModelKind; scale?: number; parts: Record<string, unknown>[] }>;
};

export interface ModelsCardHooks {
  onSave(json: string): Promise<boolean>;
  onDirtyChange(): void;
}

/** Self-contained 3D Models (`data/models.json`) card mounted inside Scrim Tools' `DataTab`. */
export class ModelsCard {
  readonly root: HTMLElement;
  private bundle: MutableBundle = { materials: {}, models: {} };
  private rawMode = false;
  private isDirty = false;
  private readonly statusPill: HTMLElement;
  private readonly modeBtn: HTMLButtonElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly visualWrap: HTMLElement;
  private readonly rawArea: HTMLTextAreaElement;
  private readonly budgetBar: HTMLElement;
  private readonly matsHost: HTMLElement;
  private readonly modelsHost: HTMLElement;

  constructor(private readonly hooks: ModelsCardHooks) {
    this.root = el("section", "st-card st-data-card");
    const head = el("div", "st-card-head");
    head.append(el("h3", "st-card-title k-label k-label--gold", "data/models.json"));
    const btns = el("div", "st-card-actions");
    this.statusPill = el("span", "st-valid-pill is-ok", "VALID");
    this.modeBtn = el("button", "ed-btn", "Raw JSON");
    this.modeBtn.type = "button";
    this.saveBtn = el("button", "ed-btn ed-btn--gold", "Save Models");
    this.saveBtn.type = "button";
    btns.append(this.statusPill, this.modeBtn, this.saveBtn);
    head.append(btns);

    this.budgetBar = el("div", "st-note");
    this.visualWrap = el("div", "st-data-visual");

    // Starter templates toolbar
    const tplBar = el("div", "st-subsec-head");
    tplBar.append(el("span", "st-subsec-lbl k-label k-label--dim", "3D SDF Templates"));
    const tplBtns = el("div", "st-add-bar");
    for (const tpl of MODEL_STARTER_TEMPLATES) {
      const btn = el("button", "ed-btn", `+ ${tpl.label}`);
      btn.type = "button";
      btn.addEventListener("click", () => this.addTemplate(tpl.key));
      tplBtns.append(btn);
    }
    tplBar.append(tplBtns);

    // Materials list
    const matsHead = el("div", "st-subsec-head");
    matsHead.append(el("span", "st-subsec-lbl k-label k-label--dim", "Custom Materials"));
    const addMatBtn = el("button", "ed-btn", "+ Material");
    addMatBtn.type = "button";
    addMatBtn.addEventListener("click", () => this.addMaterial());
    matsHead.append(addMatBtn);
    this.matsHost = el("div", "st-override-list");

    // Models list
    const modelsHead = el("div", "st-subsec-head");
    modelsHead.append(el("span", "st-subsec-lbl k-label k-label--dim", "Custom 3D Models"));
    const addModelBtn = el("button", "ed-btn", "+ Blank Model");
    addModelBtn.type = "button";
    addModelBtn.addEventListener("click", () => this.addBlankModel());
    modelsHead.append(addModelBtn);
    this.modelsHost = el("div", "st-override-list");

    this.visualWrap.append(tplBar, this.budgetBar, matsHead, this.matsHost, modelsHead, this.modelsHost);

    this.rawArea = el("textarea", "st-json-editor");
    this.rawArea.spellcheck = false;
    this.rawArea.hidden = true;

    this.root.append(head, this.visualWrap, this.rawArea);

    this.modeBtn.addEventListener("click", () => this.toggleRawMode());
    this.saveBtn.addEventListener("click", () => void this.save());
    this.rawArea.addEventListener("input", () => {
      this.isDirty = true;
      this.hooks.onDirtyChange();
      this.revalidate();
    });
  }

  get dirty(): boolean {
    return this.isDirty;
  }

  load(modelsJson?: string): void {
    const parsed = modelsToBundle(modelsJson);
    this.bundle = parsed.ok
      ? (JSON.parse(JSON.stringify({ materials: parsed.data.materials ?? {}, models: parsed.data.models })) as MutableBundle)
      : { materials: {}, models: {} };
    this.rawArea.value = modelsJson?.trim() ? modelsJson : `${JSON.stringify({ materials: {}, models: {} }, null, 2)}\n`;
    this.isDirty = false;
    this.renderVisual();
    this.revalidate();
  }

  async save(): Promise<boolean> {
    const cur = this.currentJson();
    if (!cur.ok) {
      this.setPill(false, cur.error);
      return false;
    }
    const ok = await this.hooks.onSave(cur.json);
    if (ok) {
      this.rawArea.value = cur.json;
      this.isDirty = false;
      this.hooks.onDirtyChange();
      this.setPill(true, "Saved models.json");
    }
    return ok;
  }

  private addTemplate(key: ModelStarterKey): void {
    const next = insertStarterTemplate(this.bundle as unknown as PackageModelsData, key);
    this.bundle = JSON.parse(JSON.stringify({ materials: next.materials ?? {}, models: next.models })) as MutableBundle;
    this.renderVisual();
    this.markDirty();
  }

  private addMaterial(): void {
    let n = Object.keys(this.bundle.materials).length + 1;
    let id = `custom-mat-${n}`;
    while (Object.hasOwn(this.bundle.materials, id)) id = `custom-mat-${++n}`;
    this.bundle.materials[id] = { color: "#4aa8ff", roughness: 0.4, metallic: 0.3, pattern: "paint" };
    this.renderVisual();
    this.markDirty();
  }

  private addBlankModel(): void {
    let n = Object.keys(this.bundle.models).length + 1;
    let id = `custom-model-${n}`;
    while (Object.hasOwn(this.bundle.models, id)) id = `custom-model-${++n}`;
    this.bundle.models[id] = {
      kind: "item",
      scale: 1,
      parts: [{ shape: "box", pos: [0.1, 0, 0.04], size: [0.28, 0.04, 0.05], material: "gunmetal" }],
    };
    this.renderVisual();
    this.markDirty();
  }

  private toggleRawMode(): void {
    if (!this.rawMode) {
      const res = bundleToModelsJson(this.bundle as unknown as PackageModelsData);
      if (res.ok) this.rawArea.value = res.json;
      this.rawMode = true;
    } else {
      const parsed = modelsToBundle(this.rawArea.value);
      if (!parsed.ok) {
        this.setPill(false, parsed.error);
        return;
      }
      this.bundle = JSON.parse(JSON.stringify({ materials: parsed.data.materials ?? {}, models: parsed.data.models })) as MutableBundle;
      this.renderVisual();
      this.rawMode = false;
    }
    this.visualWrap.hidden = this.rawMode;
    this.rawArea.hidden = !this.rawMode;
    this.modeBtn.textContent = this.rawMode ? "Visual Editor" : "Raw JSON";
    this.revalidate();
  }

  private materialChoices(): string[] {
    return [...Object.keys(this.bundle.materials), ...COMMON_BUILTIN_MATS];
  }

  private renderVisual(): void {
    this.matsHost.replaceChildren();
    const matEntries = Object.entries(this.bundle.materials);
    if (matEntries.length === 0) {
      this.matsHost.append(el("p", "st-empty-note", "No custom materials yet. Add one or insert a 3D starter template above."));
    } else {
      for (const [id, m] of matEntries) {
        const row = el("div", "st-override-row");
        const head = el("div", "st-override-head");
        head.append(el("span", "st-override-name", id));
        const del = el("button", "ed-btn ed-btn--danger ed-btn--compact", "Remove");
        del.type = "button";
        del.addEventListener("click", () => {
          delete this.bundle.materials[id];
          this.renderVisual();
          this.markDirty();
        });
        head.append(del);

        const colorInp = el("input", "st-color-swatch");
        colorInp.type = "color";
        colorInp.value = typeof m.color === "string" ? m.color : "#4aa8ff";
        const roughInp = this.numInp(0, 1, 0.05, Number(m.roughness ?? 0.45));
        const metalInp = this.numInp(0, 1, 0.05, Number(m.metallic ?? 0));
        const emiInp = this.numInp(0, 4, 0.1, Number(m.emissiveStrength ?? 0));
        const patSel = el("select", "st-select st-select--sm");
        for (const p of CUSTOM_MATERIAL_PATTERNS) {
          const opt = el("option", "", p);
          opt.value = p;
          opt.selected = (m.pattern ?? "paint") === p;
          patSel.append(opt);
        }

        const syncMat = (): void => {
          m.color = colorInp.value.toLowerCase();
          m.roughness = Number(roughInp.value);
          m.metallic = Number(metalInp.value);
          m.pattern = patSel.value as CustomMaterialPattern;
          const es = Number(emiInp.value);
          if (es > 0) {
            m.emissive = typeof m.emissive === "string" ? m.emissive : m.color;
            m.emissiveStrength = es;
          } else {
            delete m.emissive;
            delete m.emissiveStrength;
          }
          this.markDirty();
        };
        for (const c of [colorInp, roughInp, metalInp, emiInp]) c.addEventListener("input", syncMat);
        patSel.addEventListener("change", syncMat);

        const grid = el("div", "st-three-col");
        grid.append(this.field("Color", colorInp), this.field("Rough", roughInp), this.field("Metal", metalInp), this.field("Glow", emiInp), this.field("Pattern", patSel));
        row.append(head, grid);
        this.matsHost.append(row);
      }
    }

    this.modelsHost.replaceChildren();
    const modelEntries = Object.entries(this.bundle.models);
    if (modelEntries.length === 0) {
      this.modelsHost.append(el("p", "st-empty-note", "No custom 3D models yet. Click Energy Blade, Plasma Carbine, or Crystal Obelisk above."));
      return;
    }
    const mats = this.materialChoices();
    for (const [id, spec] of modelEntries) {
      const card = el("div", "st-override-row");
      const head = el("div", "st-override-head");
      const maxParts = spec.kind === "item" ? MAX_CUSTOM_ITEM_PARTS : MAX_CUSTOM_MODEL_PARTS;
      head.append(el("span", "st-override-name", `${id} (${spec.kind} · ${spec.parts.length}/${maxParts} parts)`));
      const actions = el("div", "st-card-actions");
      const addPartBtn = el("button", "ed-btn ed-btn--compact", "+ Part");
      addPartBtn.type = "button";
      addPartBtn.addEventListener("click", () => {
        spec.parts.push({ shape: "box", pos: [0, 0, 0.05], size: [0.12, 0.04, 0.04], material: mats[0] ?? "gunmetal" });
        this.renderVisual();
        this.markDirty();
      });
      const delBtn = el("button", "ed-btn ed-btn--danger ed-btn--compact", "Remove");
      delBtn.type = "button";
      delBtn.addEventListener("click", () => {
        delete this.bundle.models[id];
        this.renderVisual();
        this.markDirty();
      });
      actions.append(addPartBtn, delBtn);
      head.append(actions);

      const kindSel = el("select", "st-select st-select--sm");
      for (const k of CUSTOM_MODEL_KINDS) {
        const opt = el("option", "", k);
        opt.value = k;
        opt.selected = spec.kind === k;
        kindSel.append(opt);
      }
      const scaleInp = this.numInp(0.2, 4, 0.1, spec.scale ?? 1);
      kindSel.addEventListener("change", () => {
        spec.kind = kindSel.value as CustomModelKind;
        this.renderVisual();
        this.markDirty();
      });
      scaleInp.addEventListener("input", () => {
        spec.scale = Number(scaleInp.value) || 1;
        this.markDirty();
      });

      const metaRow = el("div", "st-two-col");
      metaRow.append(this.field("Kind", kindSel), this.field("Scale", scaleInp));
      card.append(head, metaRow);

      for (let pi = 0; pi < spec.parts.length; pi++) {
        const p = spec.parts[pi] as Record<string, unknown>;
        const prow = el("div", "st-three-col");
        const shapeSel = el("select", "st-select st-select--sm");
        for (const s of CUSTOM_PART_SHAPES) {
          const opt = el("option", "", s);
          opt.value = s;
          opt.selected = p.shape === s;
          shapeSel.append(opt);
        }
        const matSel = el("select", "st-select st-select--sm");
        const curMat = String(p.material ?? "gunmetal");
        const matList = mats.includes(curMat) ? mats : [curMat, ...mats];
        for (const mName of matList) {
          const opt = el("option", "", mName);
          opt.value = mName;
          opt.selected = curMat === mName;
          matSel.append(opt);
        }
        const opSel = el("select", "st-select st-select--sm");
        for (const o of CUSTOM_PART_OPS) {
          const opt = el("option", "", o);
          opt.value = o;
          opt.selected = (p.op ?? "add") === o;
          opSel.append(opt);
        }
        const animSel = el("select", "st-select st-select--sm");
        for (const a of ANIM_CHOICES) {
          const opt = el("option", "", a);
          opt.value = a;
          opt.selected = (p.anim ?? "none") === a;
          animSel.append(opt);
        }
        const rmPart = el("button", "ed-btn ed-btn--danger ed-btn--compact", "×");
        rmPart.type = "button";
        rmPart.disabled = spec.parts.length <= 1;
        rmPart.addEventListener("click", () => {
          spec.parts.splice(pi, 1);
          this.renderVisual();
          this.markDirty();
        });

        const syncPart = (): void => {
          p.shape = shapeSel.value as CustomPartShape;
          p.material = matSel.value;
          p.op = opSel.value as CustomPartOp;
          if (animSel.value === "none") delete p.anim;
          else p.anim = animSel.value;
          this.markDirty();
        };
        for (const s of [shapeSel, matSel, opSel, animSel]) s.addEventListener("change", syncPart);
        prow.append(this.field(`#${pi + 1} Shape`, shapeSel), this.field("Material", matSel), this.field("Anim", animSel), rmPart);
        card.append(prow);
      }

      this.modelsHost.append(card);
    }
  }

  private currentJson(): { readonly ok: true; readonly json: string; readonly data: PackageModelsData } | { readonly ok: false; readonly error: string } {
    if (this.rawMode) {
      const checked = validateModelsJson(this.rawArea.value);
      return checked.ok ? { ok: true, json: this.rawArea.value, data: checked.data } : checked;
    }
    return bundleToModelsJson(this.bundle as unknown as PackageModelsData);
  }

  private markDirty(): void {
    this.isDirty = true;
    const res = bundleToModelsJson(this.bundle as unknown as PackageModelsData);
    if (res.ok) this.rawArea.value = res.json;
    this.hooks.onDirtyChange();
    this.revalidate();
  }

  private revalidate(): void {
    const res = this.currentJson();
    if (res.ok) {
      const sum = summarizeModelsBundle(res.data);
      const dims = sum.models.map((m) => `${m.id}: ${m.partCount}p (${m.size[0]}×${m.size[1]}×${m.size[2]}m)`).join(" · ");
      this.budgetBar.textContent =
        `Atlas OK · Models ${sum.customModels}/${MAX_CUSTOM_MODELS} · Materials ${sum.customMaterials}/${MAX_CUSTOM_MATERIALS} · Rows ${sum.atlasRowsUsed}/${sum.atlasRowsLimit}` +
        (dims ? ` · ${dims}` : "");
      this.setPill(true, this.isDirty ? "VALID · UNSAVED" : "VALID");
    } else {
      this.budgetBar.textContent = `Atlas validation error: ${res.error}`;
      this.setPill(false, res.error);
    }
    this.saveBtn.disabled = !res.ok;
  }

  private setPill(ok: boolean, text: string): void {
    this.statusPill.classList.toggle("is-ok", ok);
    this.statusPill.classList.toggle("is-err", !ok);
    this.statusPill.textContent = text;
  }

  private numInp(min: number, max: number, step: number, val: number): HTMLInputElement {
    const inp = el("input", "st-input st-input--num");
    inp.type = "number";
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(val);
    return inp;
  }

  private field(label: string, control: HTMLElement): HTMLElement {
    const wrap = el("label", "st-field");
    wrap.append(el("span", "st-field-lbl k-label k-label--dim", label), control);
    return wrap;
  }
}
