/**
 * Scrim Tools Workshop Studio — main application controller.
 *
 * Orchestrates:
 * 1. Workshop Project Launcher (`WorkshopLauncher`)
 * 2. Custom Game Studio Workspace with top header (`← Projects`, Title + ID + Version,
 *    4 Studio Tabs, `Build .scrimpack`, and `▶ Launch in Scrim` / `■ Stop` with live status)
 * 3. Embedded Live WebGL2 Scrim Hammer (`MapEditor` with `embedded: true`) in Tab 1
 * 4. Visual Manifest, Attributes & Teams, and Scripts & `.scrimpack` Tabs (Tabs 2–4)
 * 5. Real desktop test launch (`toolsBridge.launchTestGame`) + browser fallback Test Play
 *    with floating `← Back to Scrim Tools [F9]` bar.
 */
import {
  addonMetas,
  addonPackageBundle,
  canOpenAddonsFolder,
  openAddonsFolder,
  refreshAddons,
  saveAddonPackageMap,
} from "../client/addons";
import type { AddonMeta } from "../client/addon-meta";
import type { Game, GameOptions } from "../client/game";
import type { Session } from "../client/session/session";
import type { MatchPlan } from "../client/session/spec";
import type { StarterCustomGame } from "../custom-games/catalog";
import { MapEditor } from "../editor/editor";
import { resolveEditorMap } from "../editor/palette";
import { parseJsonMap } from "../maps/json-map";
import { parseAttributesData, parseTeamsData, type PackageDataBundle } from "../packages/data";
import { parseItemsData } from "../packages/items";
import { parseModelsData } from "../packages/models";
import { isPackageMapPath, parsePackageManifest, parseSafeJson, type PackageManifest } from "../packages/manifest";
import type { MapDef } from "../sim/map-types";
import { el } from "../ui/dom";
import {
  MemoryProjectStore,
  toolsBridge,
  type TestGameStatus,
  type ToolsPackageFiles,
} from "./bridge";
import { DataTab } from "./data-tab";
import { WorkshopLauncher } from "./launcher";
import { ManifestTab } from "./manifest-tab";
import { PackTab, scaffoldCustomUi } from "./pack-tab";
import {
  cloneStarterWorkflow,
  createProjectWorkflow,
  filterWorkshopPackages,
  type NewProjectSpec,
} from "./project-factory";

export type StudioTabId = "hammer" | "manifest" | "data" | "pack";

export interface ToolsStudioOptions {
  onTestPlay(plan: MatchPlan): void;
  onReturnFromTestPlay(options: GameOptions, prepare: (game: Game) => void): void;
  onToast?(title: string, text: string): void;
}

export class ToolsStudio {
  readonly root: HTMLElement;
  readonly memory = new MemoryProjectStore();
  readonly hammer: MapEditor;

  private readonly launcher: WorkshopLauncher;
  private readonly workspace: HTMLElement;
  private readonly hammerHost: HTMLElement;
  private readonly manifestTab: ManifestTab;
  private readonly dataTab: DataTab;
  private readonly packTab: PackTab;
  private readonly returnBar: HTMLElement;
  private readonly returnLabel: HTMLElement;

  private readonly projTitleEl: HTMLElement;
  private readonly projIdEl: HTMLElement;
  private readonly projVerEl: HTMLElement;
  private readonly dirtyDot: HTMLElement;
  private readonly tabButtons: Record<StudioTabId, HTMLButtonElement>;
  private readonly tabsBar: HTMLElement;
  private readonly buildPackBtn: HTMLButtonElement;
  private readonly launchBtn: HTMLButtonElement;
  private readonly statusPill: HTMLElement;

  private project: ToolsPackageFiles | null = null;
  private quickHammerMode = false;
  private activeView: "launcher" | "studio" = "launcher";
  private activeTab: StudioTabId = "hammer";
  private isOpen = false;
  private inBrowserTest = false;
  private hammerDirty = false;
  private manifestDirty = false;
  private dataDirty = false;
  private desktopTestRunning = false;
  private unsubscribeTestStatus: (() => void) | null = null;

  constructor(private readonly opts: ToolsStudioOptions) {
    this.root = el("div", "kit tools-studio");
    this.root.id = "scrim-tools";
    this.root.hidden = true;

    // --------------------------------------------------------- Launcher
    this.launcher = new WorkshopLauncher({
      onRefresh: () => this.refreshProjects(),
      onOpenProject: (id) => this.openProject(id),
      onRevealProject: (id) => this.revealProject(id),
      onRevealAddonsRoot: async () => {
        await openAddonsFolder();
      },
      onLaunchProject: (meta) => this.launchFromLauncher(meta),
      onCreateProject: (spec) => this.createProject(spec),
      onCloneStarter: (starter) => this.cloneStarter(starter),
      onQuickOpenHammer: (mapId) => this.openQuickHammer(mapId),
      canRevealFolder: () => Boolean(toolsBridge()?.revealProject) || canOpenAddonsFolder(),
    });

    // --------------------------------------------------------- Studio Workspace
    this.workspace = el("div", "st-workspace");
    this.workspace.hidden = true;

    const head = el("header", "st-header");
    const leftGroup = el("div", "st-head-left");
    const backBtn = el("button", "ed-btn", "← Projects");
    backBtn.type = "button";
    backBtn.addEventListener("click", () => this.showLauncher());

    const projMeta = el("div", "st-head-proj");
    this.projTitleEl = el("span", "st-head-title", "Custom Game");
    this.projIdEl = el("span", "st-tag st-tag--dim", "");
    this.projVerEl = el("span", "st-tag", "v1.0.0");
    this.dirtyDot = el("span", "st-dirty-dot", "● UNSAVED");
    this.dirtyDot.hidden = true;
    projMeta.append(this.projTitleEl, this.projIdEl, this.projVerEl, this.dirtyDot);
    leftGroup.append(backBtn, projMeta);

    this.tabsBar = el("nav", "st-tabs");
    const tabSpecs: readonly { readonly id: StudioTabId; readonly label: string }[] = [
      { id: "hammer", label: "Hammer (Map)" },
      { id: "manifest", label: "Manifest & Rules" },
      { id: "data", label: "Attributes & Teams" },
      { id: "pack", label: "Scripts & Pack" },
    ];
    const btns = {} as Record<StudioTabId, HTMLButtonElement>;
    for (const t of tabSpecs) {
      const b = el("button", "st-tab-btn", t.label);
      b.type = "button";
      b.addEventListener("click", () => this.selectTab(t.id));
      btns[t.id] = b;
      this.tabsBar.append(b);
    }
    this.tabButtons = btns;

    const rightGroup = el("div", "st-head-right");
    this.buildPackBtn = el("button", "ed-btn", "Build .scrimpack");
    this.buildPackBtn.type = "button";
    this.buildPackBtn.addEventListener("click", () => {
      this.selectTab("pack");
      void this.packTab.runBuild();
    });

    this.statusPill = el("span", "st-test-status", "");
    this.statusPill.hidden = true;

    this.launchBtn = el("button", "ed-btn ed-btn--gold st-launch-btn", "▶ Launch in Scrim");
    this.launchBtn.type = "button";
    this.launchBtn.addEventListener("click", () => void this.handleLaunchOrStop());

    rightGroup.append(this.buildPackBtn, this.statusPill, this.launchBtn);
    head.append(leftGroup, this.tabsBar, rightGroup);

    // Tab bodies container
    const body = el("div", "st-body");
    this.hammerHost = el("div", "st-tab-pane st-hammer-host");

    this.hammer = new MapEditor({
      embedded: true,
      mountInto: this.hammerHost,
      initialMap: resolveEditorMap("dust-yard"),
      onSavePackage: (json) => this.saveHammerMap(json),
      onDirty: () => {
        this.hammerDirty = true;
        this.syncDirtyIndicator();
      },
      onTestPlay: () => void this.handleLaunchOrStop(),
      onReturnFromTestPlay: (options, prepare) => this.opts.onReturnFromTestPlay(options, prepare),
      onExitToMenu: () => this.showLauncher(),
      onToast: (title, text) => this.opts.onToast?.(title, text),
    });

    this.manifestTab = new ManifestTab({
      onSave: (json, manifest) => this.saveManifest(json, manifest),
      onDirtyChange: (d) => {
        this.manifestDirty = d;
        this.syncDirtyIndicator();
      },
    });
    this.manifestTab.root.hidden = true;

    this.dataTab = new DataTab({
      onSaveAttributes: (json) => this.saveDataFile("attributes", "data/attributes.json", json),
      onSaveTeams: (json) => this.saveDataFile("teams", "data/teams.json", json),
      onSaveItems: (json) => this.saveDataFile("items", "data/items.json", json),
      onSaveModels: (json) => this.saveDataFile("models", "data/models.json", json),
      onDirtyChange: (d) => {
        this.dataDirty = d;
        this.syncDirtyIndicator();
      },
    });
    this.dataTab.root.hidden = true;

    this.packTab = new PackTab({
      getLatestProject: () => this.snapshotCurrentProject(),
      onRevealFolder: () => (this.project ? this.revealProject(this.project.id) : Promise.resolve()),
      canRevealFolder: () => Boolean(toolsBridge()?.revealProject) || canOpenAddonsFolder(),
      onCreateCustomUi: () => this.createCustomUi(),
    });
    this.packTab.root.hidden = true;

    body.append(this.hammerHost, this.manifestTab.root, this.dataTab.root, this.packTab.root);
    this.workspace.append(head, body);

    this.root.append(this.launcher.root, this.workspace);
    document.body.append(this.root);

    // Floating Return-to-Scrim-Tools bar for browser fallback Test Play.
    this.returnBar = el("div", "kit ed-return-bar st-return-bar");
    this.returnBar.hidden = true;
    this.returnLabel = el("span", "ed-return-label k-label");
    const returnBtn = el("button", "ed-btn ed-btn--gold ed-return-btn", "← Back to Scrim Tools [F9]");
    returnBtn.type = "button";
    returnBtn.addEventListener("click", () => this.returnFromBrowserTestPlay());
    this.returnBar.append(this.returnLabel, returnBtn);
    document.body.append(this.returnBar);

    window.addEventListener("keydown", this.onKeyDown);
    const tb = toolsBridge();
    if (tb?.onTestStatus) {
      this.unsubscribeTestStatus = tb.onTestStatus((status) => this.applyDesktopTestStatus(status));
    }
  }

  get open(): boolean {
    return this.isOpen;
  }

  get inTestPlay(): boolean {
    return this.inBrowserTest;
  }

  attachSession(session: Session): void {
    this.hammer.attachSession(session);
  }

  bootWorldSpec(): { readonly options: GameOptions; readonly prepare: (game: Game) => void } {
    return this.hammer.bootWorldSpec();
  }

  /** Show Scrim Tools (optionally opening a specific project id immediately). */
  async show(initialProjectId?: string | null, reloadHammer = true): Promise<void> {
    this.isOpen = true;
    this.inBrowserTest = false;
    this.returnBar.hidden = true;
    this.root.hidden = false;
    document.body.classList.add("tools-on");
    await this.refreshProjects();
    if (initialProjectId) {
      await this.openProject(initialProjectId);
    } else if (this.activeView === "studio" && (this.project || this.quickHammerMode)) {
      this.enterStudioView(reloadHammer && this.activeTab === "hammer");
    } else {
      this.showLauncher();
    }
  }

  hide(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.hammer.hide();
    this.root.hidden = true;
    document.body.classList.remove("tools-on");
  }

  clearBrowserTestPlay(): void {
    this.inBrowserTest = false;
    this.returnBar.hidden = true;
  }

  dispose(): void {
    this.hide();
    this.hammer.dispose();
    this.unsubscribeTestStatus?.();
    this.unsubscribeTestStatus = null;
    window.removeEventListener("keydown", this.onKeyDown);
    this.returnBar.remove();
    this.root.remove();
  }

  async refreshProjects(): Promise<void> {
    await refreshAddons();
    const disk = filterWorkshopPackages(addonMetas());
    const mem = this.memory.listMetas();
    const seen = new Set(disk.map((d) => d.file));
    const merged = [...disk, ...mem.filter((m) => !seen.has(m.file))].sort((a, b) => a.title.localeCompare(b.title));
    this.launcher.renderProjects(merged);
  }

  showLauncher(): void {
    this.activeView = "launcher";
    this.hammer.hide();
    this.workspace.hidden = true;
    this.launcher.root.hidden = false;
    this.root.classList.remove("is-hammer-active");
    void this.refreshProjects();
  }

  async openProject(id: string): Promise<void> {
    const files = await this.loadProjectFiles(id);
    if (!files) {
      this.opts.onToast?.("Could Not Open Project", `Package "${id}" could not be read.`);
      this.showLauncher();
      return;
    }
    this.project = files;
    this.quickHammerMode = false;
    this.hammerDirty = false;
    this.manifestDirty = false;
    this.dataDirty = false;

    this.hammer.bindPackage(files.id);
    this.hammer.loadMapDef(this.resolveProjectMapDef(files));
    this.manifestTab.load(files);
    this.dataTab.load(files);
    this.packTab.load(files);
    this.syncProjectHeader();
    this.syncDirtyIndicator();
    this.enterStudioView(true);
    this.selectTab("hammer");
  }

  openQuickHammer(mapId: string): void {
    const def = resolveEditorMap(mapId);
    this.project = null;
    this.quickHammerMode = true;
    this.hammerDirty = false;
    this.manifestDirty = false;
    this.dataDirty = false;

    this.hammer.bindPackage(null);
    this.hammer.loadMapDef(def);
    this.syncProjectHeader();
    this.syncDirtyIndicator();
    this.enterStudioView(true);
    this.selectTab("hammer");
  }

  selectTab(tab: StudioTabId): void {
    if (this.quickHammerMode && tab !== "hammer") return;
    this.activeTab = tab;
    for (const [id, btn] of Object.entries(this.tabButtons) as [StudioTabId, HTMLButtonElement][]) {
      btn.classList.toggle("is-active", id === tab);
    }
    this.hammerHost.hidden = tab !== "hammer";
    this.manifestTab.root.hidden = tab !== "manifest";
    this.dataTab.root.hidden = tab !== "data";
    this.packTab.root.hidden = tab !== "pack";

    if (tab === "hammer") {
      this.root.classList.add("is-hammer-active");
      this.hammer.show(true);
    } else {
      this.root.classList.remove("is-hammer-active");
      this.hammer.hide();
      if (tab === "pack" && this.project) {
        this.packTab.load(this.snapshotCurrentProject() ?? this.project);
      }
    }
  }

  private enterStudioView(reloadHammer: boolean): void {
    this.activeView = "studio";
    this.launcher.root.hidden = true;
    this.workspace.hidden = false;
    this.tabsBar.hidden = this.quickHammerMode;
    this.buildPackBtn.hidden = this.quickHammerMode;
    if (this.activeTab === "hammer") {
      this.root.classList.add("is-hammer-active");
      this.hammer.show(reloadHammer);
    }
  }

  private async loadProjectFiles(id: string): Promise<ToolsPackageFiles | null> {
    const tb = toolsBridge();
    if (tb) {
      const fromDisk = await tb.readProject(id).catch(() => null);
      if (fromDisk) return fromDisk;
    }
    const fromMem = this.memory.get(id);
    if (fromMem) return fromMem;

    // Fallback when desktop bridge has `addons` but not yet `tools.readProject`.
    const meta = addonMetas().find((m) => m.file === id && m.isPackage);
    if (!meta) return null;
    const bundle = addonPackageBundle(id);
    const manifestObj = {
      id: meta.id ?? meta.file,
      title: meta.title,
      blurb: meta.blurb,
      version: meta.version ?? "1.0.0",
      ...(meta.author ? { author: meta.author } : {}),
      baseMode: meta.mode,
      ...(meta.map ? { map: meta.map } : {}),
      ...(meta.defaultHour !== undefined ? { defaultHour: meta.defaultHour } : {}),
      ...(meta.defaultWeather ? { defaultWeather: meta.defaultWeather } : {}),
      ...(meta.bots ? { bots: meta.bots } : {}),
      ...(meta.maxPlayers !== undefined ? { maxPlayers: meta.maxPlayers } : {}),
      ...(meta.rules ? { rules: meta.rules } : {}),
      ...(meta.modeOptions ? { modeOptions: meta.modeOptions } : {}),
      scripts: ["scripts/main.ts"],
      ...(meta.data ? { data: meta.data } : {}),
    };
    return {
      id: meta.file,
      dir: `addons/${meta.file}`,
      manifestJson: `${JSON.stringify(manifestObj, null, 2)}\n`,
      ...(meta.customMapPath ? { mapPath: meta.customMapPath } : {}),
      ...(bundle?.customMap ? { mapJson: `${JSON.stringify(bundle.customMap, null, 2)}\n` } : {}),
      ...(bundle?.data?.attributes ? { attributesJson: `${JSON.stringify(bundle.data.attributes, null, 2)}\n` } : {}),
      ...(bundle?.data?.teams ? { teamsJson: `${JSON.stringify(bundle.data.teams, null, 2)}\n` } : {}),
      ...(bundle?.data?.items ? { itemsJson: `${JSON.stringify(bundle.data.items, null, 2)}\n` } : {}),
      ...(bundle?.data?.models ? { modelsJson: `${JSON.stringify(bundle.data.models, null, 2)}\n` } : {}),
      scripts: ["scripts/main.ts"],
    };
  }

  private resolveProjectMapDef(files: ToolsPackageFiles): MapDef {
    if (files.mapJson) {
      try {
        return parseJsonMap(files.mapJson);
      } catch {
        // Fall through to manifest map id.
      }
    }
    const parsed = parsePackageManifest(files.id, files.manifestJson);
    const mapRef = parsed.ok ? parsed.manifest.map : undefined;
    if (mapRef && !isPackageMapPath(mapRef)) return resolveEditorMap(mapRef);
    return resolveEditorMap("dust-yard");
  }

  private async writeFile(id: string, relPath: string, content: string): Promise<{ readonly ok: boolean; readonly error?: string }> {
    const tb = toolsBridge();
    if (tb) {
      const res = await tb.writeProjectFile(id, relPath, content);
      if (res.ok) await refreshAddons();
      return res;
    }
    if (relPath.endsWith(".scrimmap.json")) {
      const saved = await saveAddonPackageMap(id, content);
      if (saved) return { ok: true };
    }
    if (this.memory.has(id)) {
      return this.memory.writeFile(id, relPath, content);
    }
    return { ok: true };
  }

  private async saveHammerMap(json: string): Promise<boolean> {
    if (!this.project) {
      this.opts.onToast?.("Quick Hammer", "Create or open a Custom Game project to save maps into addons/.");
      return false;
    }
    const mapPath = this.project.mapPath ?? "maps/main.scrimmap.json";
    const res = await this.writeFile(this.project.id, mapPath, json);
    if (!res.ok) {
      this.opts.onToast?.("Map Save Failed", res.error ?? "Could not write map file.");
      return false;
    }
    this.project = { ...this.project, mapPath, mapJson: json };
    this.hammerDirty = false;
    this.syncDirtyIndicator();
    this.opts.onToast?.("Map Saved", `${this.project.id}/${mapPath}`);
    return true;
  }

  private async saveManifest(json: string, manifest: PackageManifest): Promise<boolean> {
    if (!this.project) return false;
    const res = await this.writeFile(this.project.id, "scrim.json", json);
    if (!res.ok) {
      this.opts.onToast?.("Manifest Save Failed", res.error ?? "Could not write scrim.json.");
      return false;
    }
    this.project = { ...this.project, manifestJson: json };
    this.syncProjectHeader(manifest);
    this.opts.onToast?.("Manifest Saved", `${this.project.id}/scrim.json`);
    return true;
  }

  private async saveDataFile(kind: "attributes" | "teams" | "items" | "models", relPath: string, json: string): Promise<boolean> {
    if (!this.project) return false;
    const res = await this.writeFile(this.project.id, relPath, json);
    if (!res.ok) {
      this.opts.onToast?.("Save Failed", res.error ?? `Could not write ${relPath}.`);
      return false;
    }
    const field = ({ attributes: "attributesJson", teams: "teamsJson", items: "itemsJson", models: "modelsJson" } as const)[kind];
    this.project = { ...this.project, [field]: json };
    await this.ensureManifestDataRef(kind, relPath);
    this.opts.onToast?.("Data Saved", `${this.project.id}/${relPath}`);
    return true;
  }

  private async ensureManifestDataRef(kind: "attributes" | "teams" | "items" | "models", relPath: string): Promise<void> {
    if (!this.project) return;
    try {
      const obj = parseSafeJson(this.project.manifestJson) as Record<string, unknown>;
      const prevData =
        obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)
          ? { ...(obj.data as Record<string, unknown>) }
          : {};
      if (prevData[kind] === relPath) return;
      prevData[kind] = relPath;
      const nextJson = `${JSON.stringify({ ...obj, data: prevData }, null, 2)}\n`;
      const check = parsePackageManifest(this.project.id, nextJson);
      if (!check.ok) return;
      const res = await this.writeFile(this.project.id, "scrim.json", nextJson);
      if (res.ok) this.project = { ...this.project, manifestJson: nextJson };
    } catch {
      // Non-fatal: manifest already checked elsewhere.
    }
  }

  private openFreshProject(files: ToolsPackageFiles): void {
    this.project = files;
    this.quickHammerMode = false;
    this.hammerDirty = this.manifestDirty = this.dataDirty = false;
    this.hammer.bindPackage(files.id);
    this.hammer.loadMapDef(this.resolveProjectMapDef(files));
    this.manifestTab.load(files);
    this.dataTab.load(files);
    this.packTab.load(files);
    this.syncProjectHeader();
    this.syncDirtyIndicator();
    this.enterStudioView(true);
    this.selectTab("hammer");
  }

  private async createProject(spec: NewProjectSpec): Promise<string | null> {
    const res = await createProjectWorkflow(spec, this.memory);
    if (!res.ok) return res.error;
    await this.refreshProjects();
    this.openFreshProject(res.files);
    this.opts.onToast?.("Custom Game Created", `${res.files.id} is ready in Scrim Tools.`);
    return null;
  }

  private async cloneStarter(starter: StarterCustomGame): Promise<void> {
    const res = await cloneStarterWorkflow(starter, this.memory);
    if (!res.ok) {
      this.opts.onToast?.("Clone Failed", res.error);
      return;
    }
    await this.refreshProjects();
    this.openFreshProject(res.files);
    this.opts.onToast?.("Starter Cloned", `Created addons/${res.files.id}/ from ${starter.title}.`);
  }

  private async createCustomUi(): Promise<void> {
    if (!this.project) return;
    const res = await scaffoldCustomUi(this.project, (id, rel, text) => this.writeFile(id, rel, text));
    if (!res.ok) { this.opts.onToast?.("Custom UI Failed", res.error); return; }
    this.project = res.project;
    this.manifestTab.load(res.project);
    this.packTab.load(res.project);
    this.opts.onToast?.("Custom UI Created", "Scaffolded ui/index.html, ui/style.css, ui/main.ts, and scrim-ui.d.ts.");
  }

  private async revealProject(id: string): Promise<void> {
    const tb = toolsBridge();
    if (tb?.revealProject) {
      await tb.revealProject(id);
      return;
    }
    await openAddonsFolder();
  }

  private async saveAllPending(): Promise<boolean> {
    if (!this.project) return true;
    let ok = true;
    if (this.hammerDirty) ok = (await this.hammer.saveNow()) && ok;
    if (this.manifestDirty) ok = (await this.manifestTab.save()) && ok;
    if (this.dataDirty) ok = (await this.dataTab.saveAll()) && ok;
    return ok;
  }

  private snapshotCurrentProject(): ToolsPackageFiles | null {
    if (!this.project) return null;
    return {
      ...this.project,
      mapJson: this.hammer.getMapJson(),
    };
  }

  private async launchFromLauncher(meta: AddonMeta): Promise<void> {
    const tb = toolsBridge();
    if (tb) {
      const bots = meta.bots?.join("v");
      const res = await tb.launchTestGame({
        addon: meta.file,
        mode: meta.mode,
        ...(bots ? { bots } : {}),
      });
      if (!res.ok) this.opts.onToast?.("Launch Failed", res.error);
      else this.opts.onToast?.("Launching Scrim", `${meta.title} on port ${res.port}`);
      return;
    }
    await this.openProject(meta.file);
    await this.handleLaunchOrStop();
  }

  private async handleLaunchOrStop(): Promise<void> {
    const tb = toolsBridge();
    if (tb && this.desktopTestRunning) {
      await tb.stopTestGame();
      this.applyDesktopTestStatus({ running: false, message: "Stopped" });
      return;
    }

    if (this.project) {
      const saved = await this.saveAllPending();
      if (!saved) {
        this.opts.onToast?.("Fix Validation Errors", "Save pending edits before launching.");
        return;
      }
    }

    if (tb && this.project) {
      const parsed = parsePackageManifest(this.project.id, this.project.manifestJson);
      const m = parsed.ok ? parsed.manifest : undefined;
      this.applyDesktopTestStatus({ running: false, message: "Launching…" });
      const res = await tb.launchTestGame({
        addon: this.project.id,
        ...(m?.baseMode ? { mode: m.baseMode } : {}),
        ...(m?.bots ? { bots: m.bots.join("v") } : {}),
      });
      if (!res.ok) {
        this.applyDesktopTestStatus({ running: false, message: res.error });
        this.opts.onToast?.("Launch Failed", res.error);
        return;
      }
      this.applyDesktopTestStatus({ running: true, addon: this.project.id, port: res.port });
      this.opts.onToast?.("Scrim Running", `${this.project.id} · port ${res.port}`);
      return;
    }

    // Browser fallback: run local in-page Test Play with `← Back to Scrim Tools [F9]` bar.
    this.startBrowserTestPlay();
  }

  private startBrowserTestPlay(): void {
    const v = this.hammer.validate();
    if (!v.valid) {
      this.opts.onToast?.("Fix Map Errors First", v.errors[0]?.message ?? "Map has validation errors.");
      this.selectTab("hammer");
      return;
    }
    const def = this.hammer.getMapDef();
    let mode = "tdm";
    let bots: number[] = [2, 3];
    let packageData: PackageDataBundle | undefined;
    let packageRules: PackageManifest["rules"] | undefined;
    let modeOptions: PackageManifest["modeOptions"] | undefined;
    let title = def.name;

    if (this.project) {
      const parsed = parsePackageManifest(this.project.id, this.project.manifestJson);
      if (parsed.ok) {
        const m = parsed.manifest;
        title = m.title;
        if (m.baseMode) mode = m.baseMode;
        if (m.bots) bots = [...m.bots];
        packageRules = m.rules;
        modeOptions = m.modeOptions;
      }
      const tryParse = <T>(raw: string | undefined, fn: (s: string) => T): T | undefined => {
        if (!raw) return undefined;
        try { return fn(raw); } catch { return undefined; }
      };
      const attributes = tryParse(this.project.attributesJson, parseAttributesData);
      const teams = tryParse(this.project.teamsJson, parseTeamsData);
      const items = tryParse(this.project.itemsJson, parseItemsData);
      const models = tryParse(this.project.modelsJson, parseModelsData);
      if (attributes || teams || items || models) {
        packageData = {
          ...(attributes ? { attributes } : {}),
          ...(teams ? { teams } : {}),
          ...(items ? { items } : {}),
          ...(models ? { models } : {}),
        };
      }
    }

    const plan: MatchPlan = {
      map: def,
      mode,
      bots,
      settings: { botsAi: true },
      ...(packageRules ? { packageRules } : {}),
      ...(modeOptions ? { modeOptions } : {}),
      ...(packageData ? { packageData } : {}),
      record: false,
    };

    this.hide();
    this.inBrowserTest = true;
    this.returnLabel.textContent = `TEST PLAY · ${title} (${mode.toUpperCase()})`;
    this.returnBar.hidden = false;
    this.opts.onTestPlay(plan);
  }

  private returnFromBrowserTestPlay(): void {
    if (!this.inBrowserTest) return;
    this.inBrowserTest = false;
    this.returnBar.hidden = true;
    const saved = this.hammer.camera.snapshot();
    const opts = this.hammer.live.buildOptions(this.hammer.state);
    this.opts.onReturnFromTestPlay(opts, (game) => {
      this.hammer.camera.setMapBounds(this.hammer.state.w, this.hammer.state.h);
      this.hammer.camera.restore(saved);
      this.hammer.live.prepareGame(game, this.hammer.state, this.hammer.camera);
    });
  }

  private applyDesktopTestStatus(status: TestGameStatus): void {
    this.desktopTestRunning = status.running;
    if (status.running) {
      this.launchBtn.textContent = "■ Stop";
      this.launchBtn.classList.remove("ed-btn--gold");
      this.launchBtn.classList.add("ed-btn--danger");
      this.statusPill.hidden = false;
      this.statusPill.classList.add("is-running");
      this.statusPill.textContent = status.port ? `RUNNING · PORT ${status.port}` : "RUNNING";
    } else {
      this.launchBtn.textContent = "▶ Launch in Scrim";
      this.launchBtn.classList.remove("ed-btn--danger");
      this.launchBtn.classList.add("ed-btn--gold");
      this.statusPill.classList.remove("is-running");
      if (status.message) {
        this.statusPill.hidden = false;
        this.statusPill.textContent = status.message;
      } else {
        this.statusPill.hidden = true;
      }
    }
  }

  private syncProjectHeader(explicitManifest?: PackageManifest): void {
    if (this.quickHammerMode || !this.project) {
      this.projTitleEl.textContent = this.hammer.state.name || "Quick Hammer";
      this.projIdEl.textContent = "QUICK HAMMER";
      this.projVerEl.hidden = true;
      return;
    }
    const parsed = explicitManifest
      ? { ok: true as const, manifest: explicitManifest }
      : parsePackageManifest(this.project.id, this.project.manifestJson);
    const m = parsed.ok ? parsed.manifest : null;
    this.projTitleEl.textContent = m?.title ?? this.project.id;
    this.projIdEl.textContent = m?.id ?? this.project.id;
    this.projVerEl.hidden = false;
    this.projVerEl.textContent = `v${m?.version ?? "1.0.0"}`;
  }

  private syncDirtyIndicator(): void {
    this.dirtyDot.hidden = !(this.hammerDirty || this.manifestDirty || this.dataDirty);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.inBrowserTest && e.code === "F9") {
      e.preventDefault();
      this.returnFromBrowserTestPlay();
    }
  };
}
