/**
 * Tab 2: Manifest & Rules visual editor for `scrim.json`.
 *
 * Provides pure round-trip serialization & validation helpers (`manifestToForm`,
 * `formToManifestJson`, `validateManifestForm`) plus the dark-studio DOM form.
 * Preserves `scripts`, `data`, `assets`, and any advanced `rules`/`modeOptions`
 * fields untouched while editing common metadata and `mp.*` rule toggles.
 */
import { formatClockHour } from "../editor/live-bridge";
import { templateMaps, WEATHER_OPTIONS } from "../editor/palette";
import {
  isPackageMapPath,
  parsePackageManifest,
  parseSafeJson,
  type PackageManifest,
} from "../packages/manifest";
import type { WeatherKind } from "../sim/weather-mix";
import { el } from "../ui/dom";
import type { ToolsPackageFiles } from "./bridge";
import { BASE_MODE_OPTIONS } from "./project-factory";

export interface ManifestRuleToggles {
  friendlyFire: boolean;
  fogOfWar: boolean;
  infiniteAmmo: boolean;
  building: boolean;
}

export interface ManifestFormState {
  title: string;
  blurb: string;
  version: string;
  author: string;
  baseMode: string;
  map: string;
  defaultHour: number;
  defaultWeather: WeatherKind;
  botsText: string;
  maxPlayers: number;
  scoreLimit: number | null;
  timeLimit: number | null;
  rules: ManifestRuleToggles;
}

/** Format a bots-per-team array as readable `"4v4"` or `"6"` text. */
export function formatBotsString(bots?: readonly number[]): string {
  if (!bots || bots.length === 0) return "";
  return bots.join("v");
}

/** Parse `"4v4"`, `"4,4"`, or `"6"` into a validated bots-per-team array (null if empty or invalid). */
export function parseBotsString(raw: string): readonly number[] | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/[vV,\s]+/).filter(Boolean);
  if (parts.length === 0 || parts.length > 8) return null;
  const out: number[] = [];
  let sum = 0;
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 64) return null;
    sum += n;
    if (sum > 64) return null;
    out.push(n);
  }
  return out;
}

/** Parse raw `scrim.json` into a structured `ManifestFormState` for editing. */
export function manifestToForm(
  manifestJson: string,
  folderName: string,
): { readonly form: ManifestFormState; readonly manifest?: PackageManifest; readonly error?: string } {
  const res = parsePackageManifest(folderName, manifestJson);
  if (!res.ok) {
    return {
      error: res.error,
      form: {
        title: folderName,
        blurb: "",
        version: "1.0.0",
        author: "",
        baseMode: "tdm",
        map: "maps/main.scrimmap.json",
        defaultHour: 16.5,
        defaultWeather: "clear",
        botsText: "4v4",
        maxPlayers: 10,
        scoreLimit: null,
        timeLimit: null,
        rules: { friendlyFire: false, fogOfWar: true, infiniteAmmo: false, building: false },
      },
    };
  }
  const m = res.manifest;
  return {
    manifest: m,
    form: {
      title: m.title,
      blurb: m.blurb ?? "",
      version: m.version,
      author: m.author ?? "",
      baseMode: m.baseMode ?? "tdm",
      map: m.map ?? "dust-yard",
      defaultHour: m.defaultHour ?? 16.5,
      defaultWeather: m.defaultWeather ?? "clear",
      botsText: formatBotsString(m.bots),
      maxPlayers: m.maxPlayers ?? 10,
      scoreLimit: typeof m.modeOptions?.scoreLimit === "number" ? m.modeOptions.scoreLimit : null,
      timeLimit: typeof m.modeOptions?.timeLimit === "number" ? m.modeOptions.timeLimit : null,
      rules: {
        friendlyFire: m.rules?.friendlyFire === true,
        fogOfWar: m.rules?.fogOfWar !== false,
        infiniteAmmo: m.rules?.infiniteAmmo === true,
        building: m.rules?.building === true,
      },
    },
  };
}

export type ManifestSerializeResult =
  | { readonly ok: true; readonly json: string; readonly manifest: PackageManifest }
  | { readonly ok: false; readonly error: string };

/**
 * Merge edited `ManifestFormState` back onto `baseJson` (preserving `scripts`, `data`,
 * `assets`, and custom `rules`/`modeOptions`), then validate with `parsePackageManifest`.
 */
export function formToManifestJson(
  baseJson: string,
  folderName: string,
  form: ManifestFormState,
): ManifestSerializeResult {
  let baseObj: Record<string, unknown> = {};
  try {
    const parsed = parseSafeJson(baseJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      baseObj = { ...(parsed as Record<string, unknown>) };
    }
  } catch {
    baseObj = {};
  }

  const botsTrim = form.botsText.trim();
  let bots: readonly number[] | undefined;
  if (botsTrim !== "") {
    const parsedBots = parseBotsString(botsTrim);
    if (!parsedBots) {
      return { ok: false, error: 'Bots must be integers like "4v4" or "6" (max 64 total).' };
    }
    bots = parsedBots;
  }

  const prevRules =
    baseObj.rules && typeof baseObj.rules === "object" && !Array.isArray(baseObj.rules)
      ? { ...(baseObj.rules as Record<string, unknown>) }
      : {};
  const nextRules: Record<string, unknown> = {
    ...prevRules,
    friendlyFire: form.rules.friendlyFire,
    fogOfWar: form.rules.fogOfWar,
    infiniteAmmo: form.rules.infiniteAmmo,
    building: form.rules.building,
  };

  const prevOpts =
    baseObj.modeOptions && typeof baseObj.modeOptions === "object" && !Array.isArray(baseObj.modeOptions)
      ? { ...(baseObj.modeOptions as Record<string, unknown>) }
      : {};
  const nextOpts: Record<string, unknown> = { ...prevOpts };
  if (form.scoreLimit !== null && Number.isFinite(form.scoreLimit) && form.scoreLimit >= 0) {
    nextOpts.scoreLimit = Math.round(form.scoreLimit);
  } else {
    delete nextOpts.scoreLimit;
  }
  if (form.timeLimit !== null && Number.isFinite(form.timeLimit) && form.timeLimit >= 0) {
    nextOpts.timeLimit = Math.round(form.timeLimit);
  } else {
    delete nextOpts.timeLimit;
  }

  const id = typeof baseObj.id === "string" && baseObj.id.trim() ? baseObj.id.trim() : folderName;
  const out: Record<string, unknown> = {
    ...baseObj,
    id,
    title: form.title.trim(),
    version: form.version.trim() || "1.0.0",
    baseMode: form.baseMode.trim(),
    map: form.map.trim(),
    defaultHour: Number(form.defaultHour),
    defaultWeather: form.defaultWeather,
    maxPlayers: Math.round(Number(form.maxPlayers)),
    rules: nextRules,
  };
  delete out.mode;

  if (form.blurb.trim()) out.blurb = form.blurb.trim();
  else delete out.blurb;

  if (form.author.trim()) out.author = form.author.trim();
  else delete out.author;

  if (bots) out.bots = [...bots];
  else delete out.bots;

  if (Object.keys(nextOpts).length > 0) out.modeOptions = nextOpts;
  else delete out.modeOptions;

  const json = `${JSON.stringify(out, null, 2)}\n`;
  const check = parsePackageManifest(folderName, json);
  if (!check.ok) return { ok: false, error: check.error };
  return { ok: true, json, manifest: check.manifest };
}

export interface ManifestTabHooks {
  onSave(json: string, manifest: PackageManifest): Promise<boolean>;
  onDirtyChange(dirty: boolean): void;
}

export class ManifestTab {
  readonly root: HTMLElement;
  private project: ToolsPackageFiles | null = null;
  private form!: ManifestFormState;
  private isDirty = false;

  private readonly titleInput: HTMLInputElement;
  private readonly blurbInput: HTMLTextAreaElement;
  private readonly versionInput: HTMLInputElement;
  private readonly authorInput: HTMLInputElement;
  private readonly modeSelect: HTMLSelectElement;
  private readonly mapSelect: HTMLSelectElement;
  private readonly hourSlider: HTMLInputElement;
  private readonly hourReadout: HTMLElement;
  private readonly weatherSelect: HTMLSelectElement;
  private readonly botsInput: HTMLInputElement;
  private readonly maxPlayersInput: HTMLInputElement;
  private readonly scoreLimitInput: HTMLInputElement;
  private readonly timeLimitInput: HTMLInputElement;
  private readonly timeHint: HTMLElement;
  private readonly ruleChecks: Record<keyof ManifestRuleToggles, HTMLInputElement>;
  private readonly statusBanner: HTMLElement;
  private readonly saveBtn: HTMLButtonElement;

  constructor(private readonly hooks: ManifestTabHooks) {
    this.root = el("div", "st-panel st-manifest-tab");

    const topBar = el("div", "st-panel-head");
    const heading = el("div", "st-panel-title-wrap");
    heading.append(
      el("span", "k-label k-label--gold", "PACKAGE MANIFEST"),
      el("h2", "st-panel-title", "scrim.json & Match Rules"),
    );
    const actions = el("div", "st-panel-actions");
    this.statusBanner = el("span", "st-valid-pill is-ok", "VALID");
    this.saveBtn = el("button", "ed-btn ed-btn--gold", "Save scrim.json");
    this.saveBtn.type = "button";
    this.saveBtn.addEventListener("click", () => void this.save());
    actions.append(this.statusBanner, this.saveBtn);
    topBar.append(heading, actions);

    const grid = el("div", "st-form-grid");

    // Card 1: Identity
    const idCard = el("section", "st-card");
    idCard.append(el("h3", "st-card-title k-label k-label--gold", "Identity"));
    this.titleInput = this.textInput(48, "Custom Game Title");
    this.blurbInput = el("textarea", "st-textarea");
    this.blurbInput.maxLength = 160;
    this.blurbInput.rows = 3;
    this.blurbInput.placeholder = "Short description shown in Custom Games browser…";
    this.versionInput = this.textInput(24, "1.0.0");
    this.authorInput = this.textInput(48, "Author name");

    idCard.append(
      this.fieldRow("Title", this.titleInput),
      this.fieldRow("Blurb", this.blurbInput),
      this.twoCol(this.fieldRow("Version", this.versionInput), this.fieldRow("Author", this.authorInput)),
    );

    // Card 2: Gameplay & Environment
    const playCard = el("section", "st-card");
    playCard.append(el("h3", "st-card-title k-label k-label--gold", "Gameplay & World"));

    this.modeSelect = el("select", "st-select");
    for (const m of BASE_MODE_OPTIONS) {
      const opt = el("option", "", m.label);
      opt.value = m.id;
      this.modeSelect.append(opt);
    }

    this.mapSelect = el("select", "st-select");
    this.rebuildMapOptions(undefined);

    const hourWrap = el("div", "st-range-row");
    this.hourSlider = el("input", "st-range");
    this.hourSlider.type = "range";
    this.hourSlider.min = "0";
    this.hourSlider.max = "24";
    this.hourSlider.step = "0.25";
    this.hourReadout = el("span", "st-mono-val k-label k-label--gold", "16:30");
    hourWrap.append(this.hourSlider, this.hourReadout);

    this.weatherSelect = el("select", "st-select");
    for (const w of WEATHER_OPTIONS) {
      const opt = el("option", "", w.label);
      opt.value = w.id;
      this.weatherSelect.append(opt);
    }

    playCard.append(
      this.fieldRow("Base Mode", this.modeSelect),
      this.fieldRow("Map", this.mapSelect),
      this.fieldRow("Default Hour (0–24)", hourWrap),
      this.fieldRow("Default Weather", this.weatherSelect),
    );

    // Card 3: Roster & Limits
    const matchCard = el("section", "st-card");
    matchCard.append(el("h3", "st-card-title k-label k-label--gold", "Roster & Match Limits"));
    this.botsInput = this.textInput(32, "e.g. 4v4 or 6");
    this.maxPlayersInput = this.numInput(1, 64, 1);
    this.scoreLimitInput = this.numInput(0, 1000, 1);
    this.scoreLimitInput.placeholder = "Mode default";
    this.timeLimitInput = this.numInput(0, 7200, 30);
    this.timeLimitInput.placeholder = "Mode default (sec)";
    this.timeHint = el("span", "st-hint", "");

    const timeBox = el("div", "st-inline-stack");
    timeBox.append(this.timeLimitInput, this.timeHint);

    matchCard.append(
      this.twoCol(this.fieldRow("Bots (e.g. 4v4)", this.botsInput), this.fieldRow("Max Players", this.maxPlayersInput)),
      this.twoCol(this.fieldRow("Score Limit", this.scoreLimitInput), this.fieldRow("Time Limit (sec)", timeBox)),
    );

    // Card 4: Common mp.* Rules
    const rulesCard = el("section", "st-card");
    rulesCard.append(el("h3", "st-card-title k-label k-label--gold", "Match Rules (mp.*)"));

    const ruleSpecs: readonly { readonly key: keyof ManifestRuleToggles; readonly label: string; readonly desc: string }[] = [
      { key: "friendlyFire", label: "mp.friendlyFire", desc: "Teammates' bullets, blades, and blasts hurt each other." },
      { key: "fogOfWar", label: "mp.fogOfWar", desc: "Hide enemies outside line of sight and team vision." },
      { key: "infiniteAmmo", label: "mp.infiniteAmmo", desc: "Reserve ammo and grenades never run dry." },
      { key: "building", label: "mp.building", desc: "Allow soldiers to place defensive structures with a builder kit." },
    ];
    const togglesWrap = el("div", "st-toggle-list");
    const checks = {} as Record<keyof ManifestRuleToggles, HTMLInputElement>;
    for (const r of ruleSpecs) {
      const row = el("label", "st-toggle-row");
      const cb = el("input", "st-checkbox");
      cb.type = "checkbox";
      checks[r.key] = cb;
      const meta = el("div", "st-toggle-meta");
      meta.append(el("span", "st-toggle-name", r.label), el("span", "st-toggle-desc", r.desc));
      row.append(cb, meta);
      togglesWrap.append(row);
    }
    this.ruleChecks = checks;
    rulesCard.append(togglesWrap);

    grid.append(idCard, playCard, matchCard, rulesCard);
    this.root.append(topBar, grid);
    this.bindEvents();
  }

  get dirty(): boolean {
    return this.isDirty;
  }

  load(project: ToolsPackageFiles): void {
    this.project = project;
    const parsed = manifestToForm(project.manifestJson, project.id);
    this.form = parsed.form;
    this.rebuildMapOptions(project.mapPath ?? (isPackageMapPath(this.form.map) ? this.form.map : undefined));
    this.syncDomFromForm();
    this.setDirty(false);
    this.revalidate();
  }

  async save(): Promise<boolean> {
    if (!this.project) return false;
    this.readFormFromDom();
    const res = formToManifestJson(this.project.manifestJson, this.project.id, this.form);
    if (!res.ok) {
      this.showValidation(false, res.error);
      return false;
    }
    const ok = await this.hooks.onSave(res.json, res.manifest);
    if (ok) {
      this.project = { ...this.project, manifestJson: res.json };
      this.setDirty(false);
      this.showValidation(true, "Saved scrim.json");
    }
    return ok;
  }

  private bindEvents(): void {
    const onInput = (): void => {
      this.readFormFromDom();
      this.setDirty(true);
      this.revalidate();
    };
    for (const ctrl of [
      this.titleInput,
      this.blurbInput,
      this.versionInput,
      this.authorInput,
      this.modeSelect,
      this.mapSelect,
      this.hourSlider,
      this.weatherSelect,
      this.botsInput,
      this.maxPlayersInput,
      this.scoreLimitInput,
      this.timeLimitInput,
      ...Object.values(this.ruleChecks),
    ]) {
      ctrl.addEventListener("input", onInput);
      ctrl.addEventListener("change", onInput);
    }
  }

  private rebuildMapOptions(pkgMapPath?: string): void {
    this.mapSelect.replaceChildren();
    if (pkgMapPath) {
      const opt = el("option", "", `Package Map (${pkgMapPath})`);
      opt.value = pkgMapPath;
      this.mapSelect.append(opt);
    }
    for (const m of templateMaps()) {
      const opt = el("option", "", `Built-in · ${m.name} (${m.id})`);
      opt.value = m.id;
      this.mapSelect.append(opt);
    }
  }

  private syncDomFromForm(): void {
    const f = this.form;
    this.titleInput.value = f.title;
    this.blurbInput.value = f.blurb;
    this.versionInput.value = f.version;
    this.authorInput.value = f.author;
    if (![...this.modeSelect.options].some((o) => o.value === f.baseMode)) {
      const extra = el("option", "", f.baseMode);
      extra.value = f.baseMode;
      this.modeSelect.append(extra);
    }
    this.modeSelect.value = f.baseMode;
    if (![...this.mapSelect.options].some((o) => o.value === f.map)) {
      const extra = el("option", "", f.map);
      extra.value = f.map;
      this.mapSelect.append(extra);
    }
    this.mapSelect.value = f.map;
    this.hourSlider.value = String(f.defaultHour);
    this.hourReadout.textContent = formatClockHour(f.defaultHour);
    this.weatherSelect.value = f.defaultWeather;
    this.botsInput.value = f.botsText;
    this.maxPlayersInput.value = String(f.maxPlayers);
    this.scoreLimitInput.value = f.scoreLimit !== null ? String(f.scoreLimit) : "";
    this.timeLimitInput.value = f.timeLimit !== null ? String(f.timeLimit) : "";
    this.updateTimeHint();
    this.ruleChecks.friendlyFire.checked = f.rules.friendlyFire;
    this.ruleChecks.fogOfWar.checked = f.rules.fogOfWar;
    this.ruleChecks.infiniteAmmo.checked = f.rules.infiniteAmmo;
    this.ruleChecks.building.checked = f.rules.building;
  }

  private readFormFromDom(): void {
    const scoreRaw = this.scoreLimitInput.value.trim();
    const timeRaw = this.timeLimitInput.value.trim();
    const hour = Number(this.hourSlider.value);
    this.hourReadout.textContent = formatClockHour(hour);
    this.form = {
      title: this.titleInput.value,
      blurb: this.blurbInput.value,
      version: this.versionInput.value,
      author: this.authorInput.value,
      baseMode: this.modeSelect.value,
      map: this.mapSelect.value,
      defaultHour: Number.isFinite(hour) ? hour : 16.5,
      defaultWeather: this.weatherSelect.value as WeatherKind,
      botsText: this.botsInput.value,
      maxPlayers: Number(this.maxPlayersInput.value) || 10,
      scoreLimit: scoreRaw === "" ? null : Number(scoreRaw),
      timeLimit: timeRaw === "" ? null : Number(timeRaw),
      rules: {
        friendlyFire: this.ruleChecks.friendlyFire.checked,
        fogOfWar: this.ruleChecks.fogOfWar.checked,
        infiniteAmmo: this.ruleChecks.infiniteAmmo.checked,
        building: this.ruleChecks.building.checked,
      },
    };
    this.updateTimeHint();
  }

  private updateTimeHint(): void {
    const sec = this.form.timeLimit;
    if (sec === null || !Number.isFinite(sec)) this.timeHint.textContent = "Blank uses mode default";
    else if (sec === 0) this.timeHint.textContent = "No time limit";
    else this.timeHint.textContent = `= ${(sec / 60).toFixed(1)} min`;
  }

  private revalidate(): void {
    if (!this.project) return;
    const res = formToManifestJson(this.project.manifestJson, this.project.id, this.form);
    this.showValidation(res.ok, res.ok ? (this.isDirty ? "VALID · UNSAVED" : "VALID") : res.error);
    this.saveBtn.disabled = !res.ok;
  }

  private showValidation(ok: boolean, message: string): void {
    this.statusBanner.classList.toggle("is-ok", ok);
    this.statusBanner.classList.toggle("is-err", !ok);
    this.statusBanner.textContent = message;
  }

  private setDirty(dirty: boolean): void {
    if (this.isDirty === dirty) return;
    this.isDirty = dirty;
    this.hooks.onDirtyChange(dirty);
  }

  private textInput(maxLength: number, placeholder: string): HTMLInputElement {
    const inp = el("input", "st-input");
    inp.type = "text";
    inp.maxLength = maxLength;
    inp.placeholder = placeholder;
    return inp;
  }

  private numInput(min: number, max: number, step: number): HTMLInputElement {
    const inp = el("input", "st-input st-input--num");
    inp.type = "number";
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    return inp;
  }

  private fieldRow(label: string, control: HTMLElement): HTMLElement {
    const wrap = el("label", "st-field");
    wrap.append(el("span", "st-field-lbl k-label k-label--dim", label), control);
    return wrap;
  }

  private twoCol(a: HTMLElement, b: HTMLElement): HTMLElement {
    const row = el("div", "st-two-col");
    row.append(a, b);
    return row;
  }
}
