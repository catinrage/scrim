/**
 * Tab 3: Attributes & Teams structured visual + raw JSON editor for
 * `data/attributes.json` and `data/teams.json`.
 *
 * All edits are strictly validated via `parseAttributesData` and `parseTeamsData`
 * before saving. Weapon selection is 100% data-driven from `ITEMS.all` (zero
 * hardcoded weapon IDs).
 */
import {
  parseAttributesData,
  parseTeamsData,
  type PackageAttributesData,
  type PlayerAttributeOverride,
  type TeamDisplayOverride,
  type WeaponAttributeOverride,
} from "../packages/data";
import {
  CUSTOM_SOUND_RECIPES,
  parseItemsData,
  type CustomItemSpec,
} from "../packages/items";
import { ITEMS } from "../sim/content";
import type { SimRules } from "../sim/state";
import { el } from "../ui/dom";
import type { ToolsPackageFiles } from "./bridge";

export interface WeaponCatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly category: string;
}

/** Data-driven list of all shipped guns/weapons from `ITEMS` (excludes internal `test-*` defs). */
export function availableWeaponsCatalog(): readonly WeaponCatalogEntry[] {
  const out: WeaponCatalogEntry[] = [];
  for (const def of ITEMS.all) {
    if (def.id.startsWith("test-")) continue;
    if (def.category === "primary" || def.category === "secondary" || def.category === "heavy" || def.category === "melee") {
      out.push({ id: def.id, name: def.name, category: def.category });
    }
  }
  return out.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

export interface WeaponOverrideRow {
  itemId: string;
  damageScale?: number;
  fireRateScale?: number;
  reloadScale?: number;
  magScale?: number;
  spreadScale?: number;
  moveSpeedScale?: number;
}

export interface AttributesFormModel {
  player: {
    maxHp?: number;
    armour?: number;
    speedScale?: number;
    reloadScale?: number;
  };
  weapons: WeaponOverrideRow[];
  rules?: Partial<SimRules>;
  modeOptions?: Readonly<Record<string, number>>;
}

export function validateAttributesJson(
  rawJson: string,
): { readonly ok: true; readonly data: PackageAttributesData } | { readonly ok: false; readonly error: string } {
  try {
    return { ok: true, data: parseAttributesData(rawJson) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function validateTeamsJson(
  rawJson: string,
): { readonly ok: true; readonly data: readonly TeamDisplayOverride[] } | { readonly ok: false; readonly error: string } {
  try {
    return { ok: true, data: parseTeamsData(rawJson) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function validateItemsJson(
  rawJson: string,
): { readonly ok: true; readonly data: readonly CustomItemSpec[] } | { readonly ok: false; readonly error: string } {
  try {
    return { ok: true, data: parseItemsData(rawJson) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface CustomItemFormRow {
  id: string;
  base: string;
  name: string;
  damage?: number;
  fireRate?: number;
  magSize?: number;
  spread?: number;
  range?: number;
  weight?: number;
  tint?: string;
  sound?: string;
}

export function itemsToModel(
  rawJson?: string,
): { readonly ok: true; readonly items: CustomItemFormRow[] } | { readonly ok: false; readonly error: string } {
  if (!rawJson || !rawJson.trim()) {
    return { ok: true, items: [] };
  }
  const checked = validateItemsJson(rawJson);
  if (!checked.ok) return checked;
  return { ok: true, items: checked.data.map((it) => ({ ...it })) };
}

export function modelToItemsJson(
  items: readonly CustomItemFormRow[],
): { readonly ok: true; readonly json: string; readonly data: readonly CustomItemSpec[] } | { readonly ok: false; readonly error: string } {
  const cleaned = items.map((it) => ({
    id: it.id.trim().toLowerCase(),
    base: it.base.trim(),
    name: it.name.trim(),
    ...(it.damage !== undefined ? { damage: it.damage } : {}),
    ...(it.fireRate !== undefined ? { fireRate: it.fireRate } : {}),
    ...(it.magSize !== undefined ? { magSize: Math.round(it.magSize) } : {}),
    ...(it.spread !== undefined ? { spread: it.spread } : {}),
    ...(it.range !== undefined ? { range: it.range } : {}),
    ...(it.weight !== undefined ? { weight: it.weight } : {}),
    ...(it.tint?.trim() ? { tint: it.tint.trim().toLowerCase() } : {}),
    ...(it.sound?.trim() && it.sound.trim() !== "default" ? { sound: it.sound.trim() } : {}),
  }));
  const json = `${JSON.stringify(cleaned, null, 2)}\n`;
  const check = validateItemsJson(json);
  if (!check.ok) return check;
  return { ok: true, json, data: check.data };
}

export function attributesToModel(
  rawJson?: string,
): { readonly ok: true; readonly model: AttributesFormModel } | { readonly ok: false; readonly error: string } {
  if (!rawJson || !rawJson.trim()) {
    return { ok: true, model: { player: {}, weapons: [] } };
  }
  const checked = validateAttributesJson(rawJson);
  if (!checked.ok) return checked;
  const d = checked.data;
  const weapons: WeaponOverrideRow[] = Object.entries(d.weapons ?? {}).map(([itemId, spec]) => ({
    itemId,
    ...(spec.damageScale !== undefined ? { damageScale: spec.damageScale } : {}),
    ...(spec.fireRateScale !== undefined ? { fireRateScale: spec.fireRateScale } : {}),
    ...(spec.reloadScale !== undefined ? { reloadScale: spec.reloadScale } : {}),
    ...(spec.magScale !== undefined ? { magScale: spec.magScale } : {}),
    ...(spec.spreadScale !== undefined ? { spreadScale: spec.spreadScale } : {}),
    ...(spec.moveSpeedScale !== undefined ? { moveSpeedScale: spec.moveSpeedScale } : {}),
  }));
  return {
    ok: true,
    model: {
      player: { ...(d.player ?? {}) },
      weapons,
      ...(d.rules ? { rules: d.rules } : {}),
      ...(d.modeOptions ? { modeOptions: d.modeOptions } : {}),
    },
  };
}

export function modelToAttributesJson(
  model: AttributesFormModel,
): { readonly ok: true; readonly json: string; readonly data: PackageAttributesData } | { readonly ok: false; readonly error: string } {
  const playerOut: Record<string, number> = {};
  const p = model.player;
  if (p.maxHp !== undefined) playerOut.maxHp = p.maxHp;
  if (p.armour !== undefined) playerOut.armour = p.armour;
  if (p.speedScale !== undefined) playerOut.speedScale = p.speedScale;
  if (p.reloadScale !== undefined) playerOut.reloadScale = p.reloadScale;

  const weaponsOut: Record<string, WeaponAttributeOverride> = {};
  for (const w of model.weapons) {
    const id = w.itemId.trim();
    if (!id) continue;
    const spec: Record<string, number> = {};
    if (w.damageScale !== undefined) spec.damageScale = w.damageScale;
    if (w.fireRateScale !== undefined) spec.fireRateScale = w.fireRateScale;
    if (w.reloadScale !== undefined) spec.reloadScale = w.reloadScale;
    if (w.magScale !== undefined) spec.magScale = w.magScale;
    if (w.spreadScale !== undefined) spec.spreadScale = w.spreadScale;
    if (w.moveSpeedScale !== undefined) spec.moveSpeedScale = w.moveSpeedScale;
    if (Object.keys(spec).length > 0) weaponsOut[id] = spec as WeaponAttributeOverride;
  }

  const out: Record<string, unknown> = {};
  if (model.rules && Object.keys(model.rules).length > 0) out.rules = model.rules;
  if (model.modeOptions && Object.keys(model.modeOptions).length > 0) out.modeOptions = model.modeOptions;
  if (Object.keys(playerOut).length > 0) out.player = playerOut as PlayerAttributeOverride;
  if (Object.keys(weaponsOut).length > 0) out.weapons = weaponsOut;

  const json = `${JSON.stringify(out, null, 2)}\n`;
  const check = validateAttributesJson(json);
  if (!check.ok) return check;
  return { ok: true, json, data: check.data };
}

export function teamsToModel(
  rawJson?: string,
): { readonly ok: true; readonly teams: TeamDisplayOverride[] } | { readonly ok: false; readonly error: string } {
  if (!rawJson || !rawJson.trim()) {
    return {
      ok: true,
      teams: [
        { index: 0, name: "Raiders", shortName: "RDR", color: "#ff7556" },
        { index: 1, name: "Task Force", shortName: "TF", color: "#7eaaff" },
      ],
    };
  }
  const checked = validateTeamsJson(rawJson);
  if (!checked.ok) return checked;
  return { ok: true, teams: checked.data.map((t) => ({ ...t })) };
}

export function modelToTeamsJson(
  teams: readonly TeamDisplayOverride[],
): { readonly ok: true; readonly json: string; readonly data: readonly TeamDisplayOverride[] } | { readonly ok: false; readonly error: string } {
  const cleaned = teams.map((t, i) => ({
    index: t.index ?? i,
    ...(t.id ? { id: t.id } : {}),
    ...(t.name?.trim() ? { name: t.name.trim() } : {}),
    ...(t.shortName?.trim() ? { shortName: t.shortName.trim() } : {}),
    ...(t.color?.trim() ? { color: t.color.trim().toLowerCase() } : {}),
  }));
  const json = `${JSON.stringify(cleaned, null, 2)}\n`;
  const check = validateTeamsJson(json);
  if (!check.ok) return check;
  return { ok: true, json, data: check.data };
}

export interface DataTabHooks {
  onSaveAttributes(json: string): Promise<boolean>;
  onSaveTeams(json: string): Promise<boolean>;
  onSaveItems?(json: string): Promise<boolean>;
  onDirtyChange(dirty: boolean): void;
}

const optNum = (raw: string): number | undefined => {
  const t = raw.trim();
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
};

export class DataTab {
  readonly root: HTMLElement;
  private attrModel: AttributesFormModel = { player: {}, weapons: [] };
  private teamsModel: TeamDisplayOverride[] = [];
  private itemsModel: CustomItemFormRow[] = [];
  private attrRawMode = false;
  private teamsRawMode = false;
  private itemsRawMode = false;
  private attrDirty = false;
  private teamsDirty = false;
  private itemsDirty = false;

  private readonly weaponsCatalog = availableWeaponsCatalog();
  private readonly attrStatus: HTMLElement;
  private readonly attrSaveBtn: HTMLButtonElement;
  private readonly attrModeBtn: HTMLButtonElement;
  private readonly attrVisualWrap: HTMLElement;
  private readonly attrRawArea: HTMLTextAreaElement;
  private readonly maxHpInput: HTMLInputElement;
  private readonly armourInput: HTMLInputElement;
  private readonly speedInput: HTMLInputElement;
  private readonly reloadInput: HTMLInputElement;
  private readonly weaponAddSelect: HTMLSelectElement;
  private readonly weaponRowsHost: HTMLElement;

  private readonly teamsStatus: HTMLElement;
  private readonly teamsSaveBtn: HTMLButtonElement;
  private readonly teamsModeBtn: HTMLButtonElement;
  private readonly teamsVisualWrap: HTMLElement;
  private readonly teamsRawArea: HTMLTextAreaElement;
  private readonly teamRowsHost: HTMLElement;

  private readonly itemsStatus: HTMLElement;
  private readonly itemsSaveBtn: HTMLButtonElement;
  private readonly itemsModeBtn: HTMLButtonElement;
  private readonly itemsVisualWrap: HTMLElement;
  private readonly itemsRawArea: HTMLTextAreaElement;
  private readonly itemBaseSelect: HTMLSelectElement;
  private readonly itemRowsHost: HTMLElement;

  constructor(private readonly hooks: DataTabHooks) {
    this.root = el("div", "st-panel st-data-tab");

    const topBar = el("div", "st-panel-head");
    const heading = el("div", "st-panel-title-wrap");
    heading.append(
      el("span", "k-label k-label--gold", "STATIC PACKAGE DATA"),
      el("h2", "st-panel-title", "Attributes, Teams & Custom Items"),
    );
    topBar.append(heading);

    const columns = el("div", "st-data-columns");

    // --------------------------------------------------- Attributes Card
    const attrCard = el("section", "st-card st-data-card");
    const attrHead = el("div", "st-card-head");
    attrHead.append(el("h3", "st-card-title k-label k-label--gold", "data/attributes.json"));
    const attrBtns = el("div", "st-card-actions");
    this.attrStatus = el("span", "st-valid-pill is-ok", "VALID");
    this.attrModeBtn = el("button", "ed-btn", "Raw JSON");
    this.attrModeBtn.type = "button";
    this.attrSaveBtn = el("button", "ed-btn ed-btn--gold", "Save Attributes");
    this.attrSaveBtn.type = "button";
    attrBtns.append(this.attrStatus, this.attrModeBtn, this.attrSaveBtn);
    attrHead.append(attrBtns);

    this.attrVisualWrap = el("div", "st-data-visual");
    this.maxHpInput = this.numField("100", 1, 10000, 10);
    this.armourInput = this.numField("0", 0, 1000, 10);
    this.speedInput = this.numField("1.0", 0.2, 4, 0.05);
    this.reloadInput = this.numField("1.0", 0.1, 10, 0.05);

    const playerSection = el("div", "st-subsec");
    playerSection.append(el("span", "st-subsec-lbl k-label k-label--dim", "Player Tuning"));
    const playerGrid = el("div", "st-two-col");
    playerGrid.append(
      this.labeled("Max HP (1–10000)", this.maxHpInput),
      this.labeled("Armour (0–1000)", this.armourInput),
      this.labeled("Move Speed Scale (0.2–4×)", this.speedInput),
      this.labeled("Reload Scale (0.1–10×)", this.reloadInput),
    );
    playerSection.append(playerGrid);

    const weaponSection = el("div", "st-subsec");
    const weaponHead = el("div", "st-subsec-head");
    weaponHead.append(el("span", "st-subsec-lbl k-label k-label--dim", "Weapon Overrides"));
    const addBar = el("div", "st-add-bar");
    this.weaponAddSelect = el("select", "st-select st-select--sm");
    for (const w of this.weaponsCatalog) {
      const opt = el("option", "", `${w.name} (${w.id})`);
      opt.value = w.id;
      this.weaponAddSelect.append(opt);
    }
    const addWeaponBtn = el("button", "ed-btn", "+ Add Weapon");
    addWeaponBtn.type = "button";
    addWeaponBtn.addEventListener("click", () => this.addWeaponRow());
    addBar.append(this.weaponAddSelect, addWeaponBtn);
    weaponHead.append(addBar);
    this.weaponRowsHost = el("div", "st-override-list");
    weaponSection.append(weaponHead, this.weaponRowsHost);

    this.attrVisualWrap.append(playerSection, weaponSection);

    this.attrRawArea = el("textarea", "st-json-editor");
    this.attrRawArea.spellcheck = false;
    this.attrRawArea.hidden = true;

    attrCard.append(attrHead, this.attrVisualWrap, this.attrRawArea);

    // --------------------------------------------------- Teams Card
    const teamsCard = el("section", "st-card st-data-card");
    const teamsHead = el("div", "st-card-head");
    teamsHead.append(el("h3", "st-card-title k-label k-label--gold", "data/teams.json"));
    const teamsBtns = el("div", "st-card-actions");
    this.teamsStatus = el("span", "st-valid-pill is-ok", "VALID");
    this.teamsModeBtn = el("button", "ed-btn", "Raw JSON");
    this.teamsModeBtn.type = "button";
    this.teamsSaveBtn = el("button", "ed-btn ed-btn--gold", "Save Teams");
    this.teamsSaveBtn.type = "button";
    teamsBtns.append(this.teamsStatus, this.teamsModeBtn, this.teamsSaveBtn);
    teamsHead.append(teamsBtns);

    this.teamsVisualWrap = el("div", "st-data-visual");
    const teamsBar = el("div", "st-subsec-head");
    teamsBar.append(el("span", "st-subsec-lbl k-label k-label--dim", "Team Display Overrides"));
    const addTeamBtn = el("button", "ed-btn", "+ Add Team");
    addTeamBtn.type = "button";
    addTeamBtn.addEventListener("click", () => this.addTeamRow());
    teamsBar.append(addTeamBtn);
    this.teamRowsHost = el("div", "st-override-list");
    this.teamsVisualWrap.append(teamsBar, this.teamRowsHost);

    this.teamsRawArea = el("textarea", "st-json-editor");
    this.teamsRawArea.spellcheck = false;
    this.teamsRawArea.hidden = true;

    teamsCard.append(teamsHead, this.teamsVisualWrap, this.teamsRawArea);

    // --------------------------------------------------- Custom Items Card
    const itemsCard = el("section", "st-card st-data-card");
    const itemsHead = el("div", "st-card-head");
    itemsHead.append(el("h3", "st-card-title k-label k-label--gold", "data/items.json"));
    const itemsBtns = el("div", "st-card-actions");
    this.itemsStatus = el("span", "st-valid-pill is-ok", "VALID");
    this.itemsModeBtn = el("button", "ed-btn", "Raw JSON");
    this.itemsModeBtn.type = "button";
    this.itemsSaveBtn = el("button", "ed-btn ed-btn--gold", "Save Items");
    this.itemsSaveBtn.type = "button";
    itemsBtns.append(this.itemsStatus, this.itemsModeBtn, this.itemsSaveBtn);
    itemsHead.append(itemsBtns);

    this.itemsVisualWrap = el("div", "st-data-visual");
    const itemsBar = el("div", "st-subsec-head");
    itemsBar.append(el("span", "st-subsec-lbl k-label k-label--dim", "Data-Driven Custom Items"));
    const itemAddBar = el("div", "st-add-bar");
    this.itemBaseSelect = el("select", "st-select st-select--sm");
    for (const w of this.weaponsCatalog) {
      const opt = el("option", "", `${w.name} (${w.id})`);
      opt.value = w.id;
      this.itemBaseSelect.append(opt);
    }
    const addItemBtn = el("button", "ed-btn", "+ New Item");
    addItemBtn.type = "button";
    addItemBtn.addEventListener("click", () => this.addItemRow());
    itemAddBar.append(this.itemBaseSelect, addItemBtn);
    itemsBar.append(itemAddBar);
    this.itemRowsHost = el("div", "st-override-list");
    this.itemsVisualWrap.append(itemsBar, this.itemRowsHost);

    this.itemsRawArea = el("textarea", "st-json-editor");
    this.itemsRawArea.spellcheck = false;
    this.itemsRawArea.hidden = true;

    itemsCard.append(itemsHead, this.itemsVisualWrap, this.itemsRawArea);

    columns.append(attrCard, teamsCard, itemsCard);
    this.root.append(topBar, columns);
    this.bindEvents();
  }

  get dirty(): boolean {
    return this.attrDirty || this.teamsDirty || this.itemsDirty;
  }

  load(project: ToolsPackageFiles): void {
    const a = attributesToModel(project.attributesJson);
    this.attrModel = a.ok ? a.model : { player: {}, weapons: [] };
    this.attrRawArea.value = project.attributesJson?.trim()
      ? project.attributesJson
      : `${JSON.stringify({ player: { maxHp: 100 }, weapons: {} }, null, 2)}\n`;
    this.syncAttrVisual();

    const t = teamsToModel(project.teamsJson);
    this.teamsModel = t.ok ? t.teams : [];
    this.teamsRawArea.value = project.teamsJson?.trim()
      ? project.teamsJson
      : modelToTeamsJson(this.teamsModel).ok
        ? (modelToTeamsJson(this.teamsModel) as { readonly ok: true; readonly json: string }).json
        : "[]\n";
    this.syncTeamsVisual();

    const it = itemsToModel(project.itemsJson);
    this.itemsModel = it.ok ? it.items : [];
    this.itemsRawArea.value = project.itemsJson?.trim() ? project.itemsJson : "[]\n";
    this.syncItemsVisual();

    this.attrDirty = false;
    this.teamsDirty = false;
    this.itemsDirty = false;
    this.hooks.onDirtyChange(false);
    this.revalidateAttr();
    this.revalidateTeams();
    this.revalidateItems();
  }

  async saveAll(): Promise<boolean> {
    let ok = true;
    if (this.attrDirty) ok = (await this.saveAttributes()) && ok;
    if (this.teamsDirty) ok = (await this.saveTeams()) && ok;
    if (this.itemsDirty) ok = (await this.saveItems()) && ok;
    return ok;
  }

  async saveAttributes(): Promise<boolean> {
    const json = this.currentAttrJson();
    if (!json.ok) {
      this.setPill(this.attrStatus, false, json.error);
      return false;
    }
    const saved = await this.hooks.onSaveAttributes(json.json);
    if (saved) {
      this.attrRawArea.value = json.json;
      this.attrDirty = false;
      this.hooks.onDirtyChange(this.dirty);
      this.setPill(this.attrStatus, true, "Saved attributes.json");
    }
    return saved;
  }

  async saveTeams(): Promise<boolean> {
    const json = this.currentTeamsJson();
    if (!json.ok) {
      this.setPill(this.teamsStatus, false, json.error);
      return false;
    }
    const saved = await this.hooks.onSaveTeams(json.json);
    if (saved) {
      this.teamsRawArea.value = json.json;
      this.teamsDirty = false;
      this.hooks.onDirtyChange(this.dirty);
      this.setPill(this.teamsStatus, true, "Saved teams.json");
    }
    return saved;
  }

  async saveItems(): Promise<boolean> {
    const json = this.currentItemsJson();
    if (!json.ok) {
      this.setPill(this.itemsStatus, false, json.error);
      return false;
    }
    const saved = this.hooks.onSaveItems ? await this.hooks.onSaveItems(json.json) : true;
    if (saved) {
      this.itemsRawArea.value = json.json;
      this.itemsDirty = false;
      this.hooks.onDirtyChange(this.dirty);
      this.setPill(this.itemsStatus, true, "Saved items.json");
    }
    return saved;
  }

  private bindEvents(): void {
    const onPlayerEdit = (): void => {
      this.attrModel.player = {
        ...(optNum(this.maxHpInput.value) !== undefined ? { maxHp: optNum(this.maxHpInput.value) } : {}),
        ...(optNum(this.armourInput.value) !== undefined ? { armour: optNum(this.armourInput.value) } : {}),
        ...(optNum(this.speedInput.value) !== undefined ? { speedScale: optNum(this.speedInput.value) } : {}),
        ...(optNum(this.reloadInput.value) !== undefined ? { reloadScale: optNum(this.reloadInput.value) } : {}),
      };
      this.markAttrDirty();
    };
    for (const inp of [this.maxHpInput, this.armourInput, this.speedInput, this.reloadInput]) {
      inp.addEventListener("input", onPlayerEdit);
    }

    this.attrRawArea.addEventListener("input", () => {
      this.attrDirty = true;
      this.hooks.onDirtyChange(true);
      this.revalidateAttr();
    });

    this.teamsRawArea.addEventListener("input", () => {
      this.teamsDirty = true;
      this.hooks.onDirtyChange(true);
      this.revalidateTeams();
    });

    this.itemsRawArea.addEventListener("input", () => {
      this.itemsDirty = true;
      this.hooks.onDirtyChange(true);
      this.revalidateItems();
    });

    this.attrModeBtn.addEventListener("click", () => this.toggleAttrRawMode());
    this.teamsModeBtn.addEventListener("click", () => this.toggleTeamsRawMode());
    this.itemsModeBtn.addEventListener("click", () => this.toggleItemsRawMode());
    this.attrSaveBtn.addEventListener("click", () => void this.saveAttributes());
    this.teamsSaveBtn.addEventListener("click", () => void this.saveTeams());
    this.itemsSaveBtn.addEventListener("click", () => void this.saveItems());
  }

  private toggleAttrRawMode(): void {
    if (!this.attrRawMode) {
      const res = modelToAttributesJson(this.attrModel);
      if (res.ok) this.attrRawArea.value = res.json;
      this.attrRawMode = true;
    } else {
      const parsed = attributesToModel(this.attrRawArea.value);
      if (!parsed.ok) {
        this.setPill(this.attrStatus, false, parsed.error);
        return;
      }
      this.attrModel = parsed.model;
      this.syncAttrVisual();
      this.attrRawMode = false;
    }
    this.attrVisualWrap.hidden = this.attrRawMode;
    this.attrRawArea.hidden = !this.attrRawMode;
    this.attrModeBtn.textContent = this.attrRawMode ? "Visual Editor" : "Raw JSON";
    this.revalidateAttr();
  }

  private toggleTeamsRawMode(): void {
    if (!this.teamsRawMode) {
      const res = modelToTeamsJson(this.teamsModel);
      if (res.ok) this.teamsRawArea.value = res.json;
      this.teamsRawMode = true;
    } else {
      const parsed = teamsToModel(this.teamsRawArea.value);
      if (!parsed.ok) {
        this.setPill(this.teamsStatus, false, parsed.error);
        return;
      }
      this.teamsModel = parsed.teams;
      this.syncTeamsVisual();
      this.teamsRawMode = false;
    }
    this.teamsVisualWrap.hidden = this.teamsRawMode;
    this.teamsRawArea.hidden = !this.teamsRawMode;
    this.teamsModeBtn.textContent = this.teamsRawMode ? "Visual Editor" : "Raw JSON";
    this.revalidateTeams();
  }

  private toggleItemsRawMode(): void {
    if (!this.itemsRawMode) {
      const res = modelToItemsJson(this.itemsModel);
      if (res.ok) this.itemsRawArea.value = res.json;
      this.itemsRawMode = true;
    } else {
      const parsed = itemsToModel(this.itemsRawArea.value);
      if (!parsed.ok) {
        this.setPill(this.itemsStatus, false, parsed.error);
        return;
      }
      this.itemsModel = parsed.items;
      this.syncItemsVisual();
      this.itemsRawMode = false;
    }
    this.itemsVisualWrap.hidden = this.itemsRawMode;
    this.itemsRawArea.hidden = !this.itemsRawMode;
    this.itemsModeBtn.textContent = this.itemsRawMode ? "Visual Editor" : "Raw JSON";
    this.revalidateItems();
  }

  private syncAttrVisual(): void {
    const p = this.attrModel.player;
    this.maxHpInput.value = p.maxHp !== undefined ? String(p.maxHp) : "";
    this.armourInput.value = p.armour !== undefined ? String(p.armour) : "";
    this.speedInput.value = p.speedScale !== undefined ? String(p.speedScale) : "";
    this.reloadInput.value = p.reloadScale !== undefined ? String(p.reloadScale) : "";
    this.renderWeaponRows();
  }

  private addWeaponRow(): void {
    const id = this.weaponAddSelect.value;
    if (!id) return;
    if (this.attrModel.weapons.some((w) => w.itemId === id)) return;
    this.attrModel.weapons.push({ itemId: id, damageScale: 1, reloadScale: 1, magScale: 1 });
    this.renderWeaponRows();
    this.markAttrDirty();
  }

  private renderWeaponRows(): void {
    this.weaponRowsHost.replaceChildren();
    if (this.attrModel.weapons.length === 0) {
      this.weaponRowsHost.append(el("p", "st-empty-note", "No weapon overrides yet. Pick a weapon above to tune damage, reload, or magazine scale."));
      return;
    }
    for (let i = 0; i < this.attrModel.weapons.length; i++) {
      const w = this.attrModel.weapons[i]!;
      const card = el("div", "st-override-row");
      const head = el("div", "st-override-head");
      const def = this.weaponsCatalog.find((c) => c.id === w.itemId);
      head.append(el("span", "st-override-name", def ? `${def.name} (${w.itemId})` : w.itemId));
      const del = el("button", "ed-btn ed-btn--danger ed-btn--compact", "Remove");
      del.type = "button";
      del.addEventListener("click", () => {
        this.attrModel.weapons.splice(i, 1);
        this.renderWeaponRows();
        this.markAttrDirty();
      });
      head.append(del);

      const fields = el("div", "st-three-col");
      const dmg = this.numField("1.0", 0.05, 20, 0.05, w.damageScale);
      const rel = this.numField("1.0", 0.05, 20, 0.05, w.reloadScale);
      const mag = this.numField("1.0", 0.05, 20, 0.05, w.magScale);
      const sync = (): void => {
        w.damageScale = optNum(dmg.value);
        w.reloadScale = optNum(rel.value);
        w.magScale = optNum(mag.value);
        this.markAttrDirty();
      };
      dmg.addEventListener("input", sync);
      rel.addEventListener("input", sync);
      mag.addEventListener("input", sync);

      fields.append(this.labeled("Damage ×", dmg), this.labeled("Reload ×", rel), this.labeled("Mag ×", mag));
      card.append(head, fields);
      this.weaponRowsHost.append(card);
    }
  }

  private addTeamRow(): void {
    const nextIdx = Math.min(7, this.teamsModel.length);
    this.teamsModel.push({ index: nextIdx, name: `Team ${nextIdx + 1}`, shortName: `T${nextIdx + 1}`, color: "#fcc137" });
    this.syncTeamsVisual();
    this.markTeamsDirty();
  }

  private syncTeamsVisual(): void {
    this.teamRowsHost.replaceChildren();
    if (this.teamsModel.length === 0) {
      this.teamRowsHost.append(el("p", "st-empty-note", "No team overrides configured. Default mode teams will be used."));
      return;
    }
    for (let i = 0; i < this.teamsModel.length; i++) {
      const t = this.teamsModel[i]!;
      const row = el("div", "st-override-row");
      const head = el("div", "st-override-head");
      head.append(el("span", "st-override-name", `Team Slot #${t.index ?? i}`));
      const del = el("button", "ed-btn ed-btn--danger ed-btn--compact", "Remove");
      del.type = "button";
      del.addEventListener("click", () => {
        this.teamsModel.splice(i, 1);
        this.syncTeamsVisual();
        this.markTeamsDirty();
      });
      head.append(del);

      const fields = el("div", "st-team-grid");
      const nameInp = el("input", "st-input");
      nameInp.type = "text";
      nameInp.maxLength = 32;
      nameInp.value = t.name ?? "";
      nameInp.placeholder = "Team Name";

      const shortInp = el("input", "st-input");
      shortInp.type = "text";
      shortInp.maxLength = 8;
      shortInp.value = t.shortName ?? "";
      shortInp.placeholder = "Tag";

      const colorWrap = el("div", "st-color-pair");
      const picker = el("input", "st-color-swatch");
      picker.type = "color";
      picker.value = /^#[0-9a-fA-F]{6}$/.test(t.color ?? "") ? t.color! : "#fcc137";
      const hexInp = el("input", "st-input st-input--hex");
      hexInp.type = "text";
      hexInp.maxLength = 7;
      hexInp.value = t.color ?? "#fcc137";
      colorWrap.append(picker, hexInp);

      const update = (): void => {
        this.teamsModel[i] = {
          index: t.index ?? i,
          ...(nameInp.value.trim() ? { name: nameInp.value.trim() } : {}),
          ...(shortInp.value.trim() ? { shortName: shortInp.value.trim() } : {}),
          ...(hexInp.value.trim() ? { color: hexInp.value.trim().toLowerCase() } : {}),
        };
        this.markTeamsDirty();
      };
      nameInp.addEventListener("input", update);
      shortInp.addEventListener("input", update);
      picker.addEventListener("input", () => {
        hexInp.value = picker.value;
        update();
      });
      hexInp.addEventListener("input", () => {
        if (/^#[0-9a-fA-F]{6}$/.test(hexInp.value)) picker.value = hexInp.value;
        update();
      });

      fields.append(this.labeled("Name", nameInp), this.labeled("Short", shortInp), this.labeled("Hex Color", colorWrap));
      row.append(head, fields);
      this.teamRowsHost.append(row);
    }
  }

  private addItemRow(): void {
    const base = this.itemBaseSelect.value || this.weaponsCatalog[0]?.id;
    if (!base) return;
    const baseDef = this.weaponsCatalog.find((c) => c.id === base);
    let idx = this.itemsModel.length + 1;
    let id = `custom-${base}-${idx}`;
    while (this.itemsModel.some((it) => it.id === id)) {
      idx++;
      id = `custom-${base}-${idx}`;
    }
    this.itemsModel.push({
      id,
      base,
      name: `${baseDef?.name ?? base} Mk.${idx}`,
      tint: "#fcc137",
      sound: "default",
    });
    this.syncItemsVisual();
    this.markItemsDirty();
  }

  private syncItemsVisual(): void {
    this.itemRowsHost.replaceChildren();
    if (this.itemsModel.length === 0) {
      this.itemRowsHost.append(
        el("p", "st-empty-note", "No custom items yet. Pick a base weapon above to clone & tune damage, fire rate, magazine, tint, and sound recipe."),
      );
      return;
    }
    for (let i = 0; i < this.itemsModel.length; i++) {
      const it = this.itemsModel[i]!;
      const card = el("div", "st-override-row");
      const head = el("div", "st-override-head");
      head.append(el("span", "st-override-name", `${it.name || it.id} (${it.id}) · base: ${it.base}`));
      const del = el("button", "ed-btn ed-btn--danger ed-btn--compact", "Remove");
      del.type = "button";
      del.addEventListener("click", () => {
        this.itemsModel.splice(i, 1);
        this.syncItemsVisual();
        this.markItemsDirty();
      });
      head.append(del);

      const idInp = el("input", "st-input");
      idInp.type = "text";
      idInp.maxLength = 48;
      idInp.value = it.id;

      const nameInp = el("input", "st-input");
      nameInp.type = "text";
      nameInp.maxLength = 48;
      nameInp.value = it.name;

      const soundSel = el("select", "st-select");
      for (const r of CUSTOM_SOUND_RECIPES) {
        const opt = el("option", "", r);
        opt.value = r;
        opt.selected = (it.sound ?? "default") === r;
        soundSel.append(opt);
      }

      const dmg = this.numField("base", 0, 5000, 1, it.damage);
      const rpm = this.numField("base", 1, 3000, 10, it.fireRate);
      const mag = this.numField("base", 1, 1000, 1, it.magSize);
      const spr = this.numField("base", 0, 0.5, 0.005, it.spread);
      const rng = this.numField("base", 0.5, 500, 1, it.range);
      const wt = this.numField("base", 0, 100, 0.1, it.weight);

      const colorWrap = el("div", "st-color-pair");
      const picker = el("input", "st-color-swatch");
      picker.type = "color";
      picker.value = /^#[0-9a-fA-F]{6}$/.test(it.tint ?? "") ? it.tint! : "#fcc137";
      const hexInp = el("input", "st-input st-input--hex");
      hexInp.type = "text";
      hexInp.maxLength = 7;
      hexInp.value = it.tint ?? "";
      hexInp.placeholder = "#fcc137";
      colorWrap.append(picker, hexInp);

      const sync = (): void => {
        it.id = idInp.value.trim().toLowerCase();
        it.name = nameInp.value;
        it.damage = optNum(dmg.value);
        it.fireRate = optNum(rpm.value);
        it.magSize = optNum(mag.value);
        it.spread = optNum(spr.value);
        it.range = optNum(rng.value);
        it.weight = optNum(wt.value);
        it.tint = hexInp.value.trim() || undefined;
        it.sound = soundSel.value;
        this.markItemsDirty();
      };
      for (const inp of [idInp, nameInp, dmg, rpm, mag, spr, rng, wt]) inp.addEventListener("input", sync);
      soundSel.addEventListener("change", sync);
      picker.addEventListener("input", () => {
        hexInp.value = picker.value;
        sync();
      });
      hexInp.addEventListener("input", () => {
        if (/^#[0-9a-fA-F]{6}$/.test(hexInp.value)) picker.value = hexInp.value;
        sync();
      });

      const metaRow = el("div", "st-three-col");
      metaRow.append(this.labeled("Item ID", idInp), this.labeled("Display Name", nameInp), this.labeled("Sound Recipe", soundSel));
      const statRow1 = el("div", "st-three-col");
      statRow1.append(this.labeled("Damage", dmg), this.labeled("Fire Rate (RPM)", rpm), this.labeled("Mag Size", mag));
      const statRow2 = el("div", "st-three-col");
      statRow2.append(this.labeled("Spread (rad)", spr), this.labeled("Range (m)", rng), this.labeled("Weight (kg)", wt));
      const tintRow = el("div", "st-two-col");
      tintRow.append(this.labeled("Tint (#RRGGBB)", colorWrap));

      card.append(head, metaRow, statRow1, statRow2, tintRow);
      this.itemRowsHost.append(card);
    }
  }

  private currentAttrJson(): { readonly ok: true; readonly json: string } | { readonly ok: false; readonly error: string } {
    if (this.attrRawMode) {
      const checked = validateAttributesJson(this.attrRawArea.value);
      return checked.ok ? { ok: true, json: this.attrRawArea.value } : checked;
    }
    const res = modelToAttributesJson(this.attrModel);
    return res.ok ? { ok: true, json: res.json } : res;
  }

  private currentTeamsJson(): { readonly ok: true; readonly json: string } | { readonly ok: false; readonly error: string } {
    if (this.teamsRawMode) {
      const checked = validateTeamsJson(this.teamsRawArea.value);
      return checked.ok ? { ok: true, json: this.teamsRawArea.value } : checked;
    }
    const res = modelToTeamsJson(this.teamsModel);
    return res.ok ? { ok: true, json: res.json } : res;
  }

  private currentItemsJson(): { readonly ok: true; readonly json: string } | { readonly ok: false; readonly error: string } {
    if (this.itemsRawMode) {
      const checked = validateItemsJson(this.itemsRawArea.value);
      return checked.ok ? { ok: true, json: this.itemsRawArea.value } : checked;
    }
    const res = modelToItemsJson(this.itemsModel);
    return res.ok ? { ok: true, json: res.json } : res;
  }

  private markAttrDirty(): void {
    this.attrDirty = true;
    const res = modelToAttributesJson(this.attrModel);
    if (res.ok) this.attrRawArea.value = res.json;
    this.hooks.onDirtyChange(true);
    this.revalidateAttr();
  }

  private markTeamsDirty(): void {
    this.teamsDirty = true;
    const res = modelToTeamsJson(this.teamsModel);
    if (res.ok) this.teamsRawArea.value = res.json;
    this.hooks.onDirtyChange(true);
    this.revalidateTeams();
  }

  private markItemsDirty(): void {
    this.itemsDirty = true;
    const res = modelToItemsJson(this.itemsModel);
    if (res.ok) this.itemsRawArea.value = res.json;
    this.hooks.onDirtyChange(true);
    this.revalidateItems();
  }

  private revalidateAttr(): void {
    const res = this.currentAttrJson();
    this.setPill(this.attrStatus, res.ok, res.ok ? (this.attrDirty ? "VALID · UNSAVED" : "VALID") : res.error);
    this.attrSaveBtn.disabled = !res.ok;
  }

  private revalidateTeams(): void {
    const res = this.currentTeamsJson();
    this.setPill(this.teamsStatus, res.ok, res.ok ? (this.teamsDirty ? "VALID · UNSAVED" : "VALID") : res.error);
    this.teamsSaveBtn.disabled = !res.ok;
  }

  private revalidateItems(): void {
    const res = this.currentItemsJson();
    this.setPill(this.itemsStatus, res.ok, res.ok ? (this.itemsDirty ? "VALID · UNSAVED" : "VALID") : res.error);
    this.itemsSaveBtn.disabled = !res.ok;
  }

  private setPill(pill: HTMLElement, ok: boolean, text: string): void {
    pill.classList.toggle("is-ok", ok);
    pill.classList.toggle("is-err", !ok);
    pill.textContent = text;
  }

  private numField(placeholder: string, min: number, max: number, step: number, val?: number): HTMLInputElement {
    const inp = el("input", "st-input st-input--num");
    inp.type = "number";
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.placeholder = placeholder;
    if (val !== undefined) inp.value = String(val);
    return inp;
  }

  private labeled(label: string, control: HTMLElement): HTMLElement {
    const wrap = el("label", "st-field");
    wrap.append(el("span", "st-field-lbl k-label k-label--dim", label), control);
    return wrap;
  }
}
