/**
 * Tab 4: Scripts & `.scrimpack` Client Bundle Builder / Inspector.
 *
 * Lists the project's server-only `scripts/*.ts` files, offers Open Project Folder
 * to edit TypeScript in an external editor (e.g. VS Code), and runs
 * `packAddonClientBundle` right inside the studio to display compressed size,
 * compression ratio, SHA-256 hash, client-safe file table, and the explicit
 * security guarantee that 0 server `.ts`/`.js` scripts are packed.
 */
import {
  isPackageMapPath,
  isServerScriptPath,
  PACKAGE_MANIFEST,
  parsePackageManifest,
  parseSafeJson,
} from "../packages/manifest";
import { packClientBundle, unpackClientBundle, type PackedBundle } from "../packages/pack";
import { DEFAULT_UI_ENTRY, isUiPath } from "../packages/ui";
import { el } from "../ui/dom";
import { buildStarterUiFiles } from "../ui/surface/starter";
import type { ToolsPackageFiles } from "./bridge";
import { validateToolsProject, type PackChecklistReport } from "./pack-validator";

export interface PackedFileEntry {
  readonly path: string;
  readonly category: "Manifest" | "Map" | "Data" | "UI" | "Asset";
  readonly bytes: number;
}

export type StudioPackPreview =
  | {
      readonly ok: true;
      readonly bundle: PackedBundle;
      readonly compressedBytes: number;
      readonly uncompressedBytes: number;
      readonly compressedKb: string;
      readonly uncompressedKb: string;
      readonly ratioPercent: number;
      readonly hash: string;
      readonly entries: readonly PackedFileEntry[];
      readonly serverScriptsDeclared: readonly string[];
      readonly packedScriptFiles: readonly string[];
      readonly scriptsExcludedConfirmed: boolean;
    }
  | { readonly ok: false; readonly error: string };

const enc = new TextEncoder();

/** Encode raw binary bytes to base64 in chunks (safe for large Uint8Arrays, zero blob:/ObjectURL usage). */
export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + CHUNK));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/** Build a CSP-safe `data:application/octet-stream;base64,...` URI for downloading a `.scrimpack` bundle. */
export function buildScrimpackDataUri(bytes: Uint8Array): string {
  return `data:application/octet-stream;base64,${bytesToBase64(bytes)}`;
}

function classifyPackPath(path: string): PackedFileEntry["category"] {
  if (path === PACKAGE_MANIFEST) return "Manifest";
  if (isPackageMapPath(path)) return "Map";
  if (isUiPath(path)) return "UI";
  if (path.endsWith(".json")) return "Data";
  return "Asset";
}

/**
 * Scaffold a starter Scrim Surface Custom UI (`ui/index.html`, `ui/style.css`, `ui/main.ts`)
 * and update `scrim.json` with `"ui": { "entry": "ui/index.html" }`.
 */
export async function scaffoldCustomUi(
  project: ToolsPackageFiles,
  writeFile: (id: string, relPath: string, content: string) => Promise<{ readonly ok: boolean; readonly error?: string }>,
): Promise<{ readonly ok: true; readonly project: ToolsPackageFiles } | { readonly ok: false; readonly error: string }> {
  const parsed = parsePackageManifest(project.id, project.manifestJson);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const starter = buildStarterUiFiles(parsed.manifest.title);
  for (const [rel, content] of Object.entries(starter)) {
    const res = await writeFile(project.id, rel, content);
    if (!res.ok) return { ok: false, error: res.error ?? `Could not write ${rel}.` };
  }
  let nextManifestJson = project.manifestJson;
  try {
    const raw = parseSafeJson(project.manifestJson);
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>;
      const uiObj = obj.ui && typeof obj.ui === "object" && !Array.isArray(obj.ui) ? { ...(obj.ui as Record<string, unknown>) } : {};
      if (!uiObj.entry) uiObj.entry = DEFAULT_UI_ENTRY;
      nextManifestJson = `${JSON.stringify({ ...obj, ui: uiObj }, null, 2)}\n`;
      const check = parsePackageManifest(project.id, nextManifestJson);
      if (!check.ok) return { ok: false, error: check.error };
      const mRes = await writeFile(project.id, PACKAGE_MANIFEST, nextManifestJson);
      if (!mRes.ok) return { ok: false, error: mRes.error ?? "Could not update scrim.json." };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not update scrim.json." };
  }
  const uiFiles = [...new Set([...(project.uiFiles ?? []), ...Object.keys(starter)])].sort();
  const uiSources = { ...(project.uiSources ?? {}), ...starter };
  return { ok: true, project: { ...project, manifestJson: nextManifestJson, uiFiles, uiSources } };
}

/**
 * Build and inspect a client-safe `.scrimpack` bundle directly from a project's files.
 * Strictly strips server scripts (even if extra script entries are supplied) and verifies
 * the unpacked bundle contains 0 `.ts`/`.js` files.
 */
export async function packAddonClientBundle(
  files: ToolsPackageFiles,
  extraFiles?: ReadonlyMap<string, Uint8Array>,
): Promise<StudioPackPreview> {
  const parsed = parsePackageManifest(files.id, files.manifestJson);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const manifest = parsed.manifest;

  const packageFiles = new Map<string, Uint8Array>();
  if (files.mapPath && files.mapJson !== undefined) {
    packageFiles.set(files.mapPath, enc.encode(files.mapJson));
  }
  if (files.attributesJson !== undefined) {
    const attrPath = manifest.data?.attributes ?? "data/attributes.json";
    packageFiles.set(attrPath, enc.encode(files.attributesJson));
  }
  if (files.teamsJson !== undefined) {
    const teamsPath = manifest.data?.teams ?? "data/teams.json";
    packageFiles.set(teamsPath, enc.encode(files.teamsJson));
  }
  if (files.itemsJson !== undefined) {
    const itemsPath = manifest.data?.items ?? "data/items.json";
    packageFiles.set(itemsPath, enc.encode(files.itemsJson));
  }
  if (files.modelsJson !== undefined) {
    const modelsPath = manifest.data?.models ?? "data/models.json";
    packageFiles.set(modelsPath, enc.encode(files.modelsJson));
  }
  if (files.vfxJson !== undefined) {
    const vfxPath = manifest.data?.vfx ?? "data/vfx.json";
    packageFiles.set(vfxPath, enc.encode(files.vfxJson));
  }
  if (files.uiSources) {
    for (const [k, v] of Object.entries(files.uiSources)) packageFiles.set(k, enc.encode(v));
  }
  if (extraFiles) {
    for (const [k, v] of extraFiles) packageFiles.set(k, v);
  }

  try {
    const bundle = await packClientBundle(manifest, packageFiles);
    const unpacked = await unpackClientBundle(bundle.bytes, bundle.hash);
    const entries: PackedFileEntry[] = bundle.files.map((path) => ({
      path,
      category: classifyPackPath(path),
      bytes: unpacked.files.get(path)?.byteLength ?? 0,
    }));
    const packedScriptFiles = bundle.files.filter((p) => isServerScriptPath(p));
    const manifestHasScripts = "scripts" in (bundle.manifest as Record<string, unknown>);
    const scriptsExcludedConfirmed = packedScriptFiles.length === 0 && !manifestHasScripts;
    const ratioPercent =
      bundle.uncompressedSize > 0
        ? Math.max(0, Math.round((1 - bundle.size / bundle.uncompressedSize) * 1000) / 10)
        : 0;
    const serverScriptsDeclared = [...new Set([...manifest.scripts, ...files.scripts])];

    return {
      ok: true,
      bundle,
      compressedBytes: bundle.size,
      uncompressedBytes: bundle.uncompressedSize,
      compressedKb: (bundle.size / 1024).toFixed(2),
      uncompressedKb: (bundle.uncompressedSize / 1024).toFixed(2),
      ratioPercent,
      hash: bundle.hash,
      entries,
      serverScriptsDeclared,
      packedScriptFiles,
      scriptsExcludedConfirmed,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface PackTabHooks {
  getLatestProject(): ToolsPackageFiles | null;
  onRevealFolder(): Promise<void>;
  canRevealFolder(): boolean;
  onCreateCustomUi?(): Promise<void>;
}

export class PackTab {
  readonly root: HTMLElement;
  private readonly scriptList: HTMLElement;
  private readonly uiList: HTMLElement;
  private readonly createUiBtn: HTMLButtonElement;
  private readonly folderPathLabel: HTMLElement;
  private readonly revealBtn: HTMLButtonElement;
  private readonly buildBtn: HTMLButtonElement;
  private readonly exportBtn: HTMLButtonElement;
  private readonly recheckBtn: HTMLButtonElement;
  private readonly checklistSummary: HTMLElement;
  private readonly checklistHost: HTMLElement;
  private readonly cliHintEl: HTMLElement;
  private readonly packResultHost: HTMLElement;
  private lastPreview: StudioPackPreview | null = null;
  private lastChecklist: PackChecklistReport | null = null;

  constructor(private readonly hooks: PackTabHooks) {
    this.root = el("div", "st-panel st-pack-tab");

    const topBar = el("div", "st-panel-head");
    const heading = el("div", "st-panel-title-wrap");
    heading.append(
      el("span", "k-label k-label--gold", "SERVER SCRIPTS & CLIENT DISTRIBUTION"),
      el("h2", "st-panel-title", "Scripts & .scrimpack Inspector"),
    );
    const headActions = el("div", "st-card-actions");
    this.buildBtn = el("button", "ed-btn ed-btn--gold", "Build & Inspect .scrimpack");
    this.buildBtn.type = "button";
    this.buildBtn.addEventListener("click", () => void this.runBuild());
    this.exportBtn = el("button", "ed-btn", "Export .scrimpack");
    this.exportBtn.type = "button";
    this.exportBtn.title = "Download the client-safe .scrimpack bundle directly";
    this.exportBtn.addEventListener("click", () => void this.exportScrimpack());
    headActions.append(this.buildBtn, this.exportBtn);
    topBar.append(heading, headActions);

    const cols = el("div", "st-pack-columns");

    // Left: Server scripts
    const scriptCard = el("section", "st-card");
    const scriptHead = el("div", "st-card-head");
    scriptHead.append(el("h3", "st-card-title k-label k-label--gold", "Server-Only Scripts (scripts/)"));
    this.revealBtn = el("button", "ed-btn", "Open Project Folder");
    this.revealBtn.type = "button";
    this.revealBtn.addEventListener("click", () => void this.hooks.onRevealFolder());
    scriptHead.append(this.revealBtn);

    this.folderPathLabel = el("div", "st-path-pill");
    const note = el(
      "p",
      "st-note",
      "TypeScript scripts run exclusively on the authoritative game server inside Scrim's sandbox. Open the project folder in VS Code to edit scripts — they are never sent to clients.",
    );
    this.scriptList = el("ul", "st-script-list");

    const uiHead = el("div", "st-card-head");
    uiHead.append(el("h3", "st-card-title k-label k-label--gold", "Sandboxed Custom UI (ui/)"));
    this.createUiBtn = el("button", "ed-btn ed-btn--gold", "Create Custom UI (ui/)");
    this.createUiBtn.type = "button";
    this.createUiBtn.addEventListener("click", () => void this.handleCreateUi());
    uiHead.append(this.createUiBtn);
    this.uiList = el("ul", "st-script-list");

    scriptCard.append(scriptHead, this.folderPathLabel, note, this.scriptList, uiHead, this.uiList);

    // Right: Pre-Export Checklist + Pack inspector
    const packCard = el("section", "st-card");
    const checkHead = el("div", "st-card-head");
    const checkTitleWrap = el("div", "st-check-head-left");
    checkTitleWrap.append(el("h3", "st-card-title k-label k-label--gold", "Pre-Export Validation Checklist"));
    this.checklistSummary = el("span", "st-tag", "NOT CHECKED");
    checkTitleWrap.append(this.checklistSummary);
    this.recheckBtn = el("button", "ed-btn", "Re-check");
    this.recheckBtn.type = "button";
    this.recheckBtn.addEventListener("click", () => this.runChecklist());
    checkHead.append(checkTitleWrap, this.recheckBtn);
    this.checklistHost = el("ul", "st-checklist");
    this.cliHintEl = el("code", "st-cli-hint", "bun run pack:check addons/my-game");

    const bundleHead = el("div", "st-card-head st-pack-subhead");
    bundleHead.append(el("h3", "st-card-title k-label k-label--gold", "Client Bundle (.scrimpack)"));
    this.packResultHost = el("div", "st-pack-result");
    packCard.append(checkHead, this.checklistHost, this.cliHintEl, bundleHead, this.packResultHost);

    cols.append(scriptCard, packCard);
    this.root.append(topBar, cols);
  }

  load(project: ToolsPackageFiles): void {
    this.folderPathLabel.textContent = project.dir;
    this.revealBtn.disabled = !this.hooks.canRevealFolder();
    this.revealBtn.title = this.hooks.canRevealFolder()
      ? "Open project folder in your OS file manager to edit scripts in VS Code"
      : "Folder reveal is available in the Scrim Desktop app";

    const parsed = parsePackageManifest(project.id, project.manifestJson);
    const scripts = [
      ...new Set([...(parsed.ok ? parsed.manifest.scripts : []), ...project.scripts]),
    ];

    this.scriptList.replaceChildren();
    if (scripts.length === 0) {
      this.scriptList.append(el("li", "st-empty-note", "No server scripts declared in scrim.json (data/map-only custom game)."));
    } else {
      for (const s of scripts) {
        const li = el("li", "st-script-item");
        li.append(el("span", "st-script-path", s), el("span", "st-tag st-tag--server", "SERVER ONLY"));
        this.scriptList.append(li);
      }
    }

    const uiFiles = project.uiFiles ?? [];
    const hasUiEntry = uiFiles.includes(DEFAULT_UI_ENTRY) || Boolean(parsed.ok && parsed.manifest.ui?.entry && uiFiles.includes(parsed.manifest.ui.entry));
    this.createUiBtn.hidden = hasUiEntry || !this.hooks.onCreateCustomUi;
    this.uiList.replaceChildren();
    if (uiFiles.length === 0) {
      this.uiList.append(el("li", "st-empty-note", "No custom UI yet. Click \"Create Custom UI (ui/)\" to scaffold a Surface HTML/CSS/TS HUD and scrim-ui.d.ts."));
    } else {
      for (const f of uiFiles) {
        const li = el("li", "st-script-item");
        li.append(el("span", "st-script-path", f), el("span", "st-tag", "SURFACE UI"));
        this.uiList.append(li);
      }
    }

    this.lastPreview = null;
    this.cliHintEl.textContent = `CLI: bun run pack:check ${project.dir || `addons/${project.id}`}`;
    this.renderChecklist(validateToolsProject(project));
    this.packResultHost.replaceChildren(
      el("p", "st-empty-note", 'Click "Build & Inspect .scrimpack" to compress client-safe files and verify SHA-256 & script exclusion.'),
    );
  }

  /** Most recent pre-export validation checklist report. */
  get checklist(): PackChecklistReport | null {
    return this.lastChecklist;
  }

  /** Run pre-export validation against the latest live project snapshot. */
  runChecklist(): PackChecklistReport | null {
    const proj = this.hooks.getLatestProject();
    if (!proj) return null;
    const report = validateToolsProject(proj);
    this.renderChecklist(report);
    return report;
  }

  private renderChecklist(report: PackChecklistReport): void {
    this.lastChecklist = report;
    this.checklistSummary.className = report.errors > 0
      ? "st-tag st-tag--err"
      : report.warnings > 0
        ? "st-tag st-tag--warn"
        : "st-tag st-tag--server";
    this.checklistSummary.textContent = report.errors > 0
      ? `${report.errors} ERROR${report.errors === 1 ? "" : "S"}`
      : report.warnings > 0
        ? `READY · ${report.warnings} WARN`
        : "READY TO EXPORT";

    this.checklistHost.replaceChildren();
    for (const item of report.items) {
      const li = el("li", `st-check-item is-${item.status}`);
      const icon = item.status === "pass" ? "✓" : item.status === "warn" ? "!" : "✕";
      const top = el("div", "st-check-row");
      top.append(
        el("span", `st-check-icon is-${item.status}`, icon),
        el("strong", "st-check-label", item.label),
      );
      li.append(top, el("div", "st-check-detail", item.detail));
      if (item.hint) li.append(el("div", "st-check-hint", `Fix: ${item.hint}`));
      this.checklistHost.append(li);
    }
  }

  private async handleCreateUi(): Promise<void> {
    if (!this.hooks.onCreateCustomUi) return;
    this.createUiBtn.disabled = true;
    try {
      await this.hooks.onCreateCustomUi();
    } finally {
      this.createUiBtn.disabled = false;
    }
  }

  async runBuild(): Promise<StudioPackPreview | null> {
    const proj = this.hooks.getLatestProject();
    if (!proj) return null;
    this.renderChecklist(validateToolsProject(proj));
    this.buildBtn.disabled = true;
    this.buildBtn.textContent = "Packing…";
    try {
      const preview = await packAddonClientBundle(proj);
      this.lastPreview = preview;
      this.renderPreview(preview);
      return preview;
    } finally {
      this.buildBtn.disabled = false;
      this.buildBtn.textContent = "Build & Inspect .scrimpack";
    }
  }

  /** One-click CSP-safe download of the packed `.scrimpack` client bundle (`data:application/octet-stream;base64,...`). */
  async exportScrimpack(): Promise<boolean> {
    const proj = this.hooks.getLatestProject();
    if (!proj) return false;
    const report = validateToolsProject(proj);
    this.renderChecklist(report);
    if (!report.ready) return false;
    const preview = this.lastPreview?.ok ? this.lastPreview : await this.runBuild();
    if (!preview || !preview.ok) return false;
    const a = document.createElement("a");
    a.href = buildScrimpackDataUri(preview.bundle.bytes);
    a.download = `${proj.id || "custom-game"}.scrimpack`;
    a.click();
    return true;
  }

  private renderPreview(preview: StudioPackPreview): void {
    this.packResultHost.replaceChildren();
    if (!preview.ok) {
      const err = el("div", "st-pack-error", `Pack failed: ${preview.error}`);
      this.packResultHost.append(err);
      return;
    }

    // Security badge
    const badge = el(
      "div",
      preview.scriptsExcludedConfirmed ? "st-sec-badge is-safe" : "st-sec-badge is-err",
      preview.scriptsExcludedConfirmed
        ? `✓ Server scripts excluded (0 .ts/.js files packed)`
        : `⚠ Script leak detected (${preview.packedScriptFiles.length} script files)`,
    );

    // Metrics strip
    const metrics = el("div", "st-pack-metrics");
    metrics.append(
      this.metric("Compressed Size", `${preview.compressedKb} KB`, `${preview.compressedBytes} B`),
      this.metric("Uncompressed", `${preview.uncompressedKb} KB`, `${preview.uncompressedBytes} B`),
      this.metric("Compression", `${preview.ratioPercent.toFixed(1)}%`, "gzip savings"),
      this.metric("Client Files", String(preview.entries.length), `${preview.serverScriptsDeclared.length} scripts excluded`),
    );

    // SHA-256 block
    const hashBox = el("div", "st-hash-box");
    hashBox.append(
      el("span", "k-label k-label--dim", "SHA-256 Content Hash"),
      el("code", "st-hash-val", preview.hash),
    );

    // Included files table
    const table = el("table", "st-file-table");
    const thead = el("thead");
    const hrow = el("tr");
    hrow.append(el("th", "", "Client-Safe File"), el("th", "", "Type"), el("th", "st-num-col", "Size"));
    thead.append(hrow);
    const tbody = el("tbody");
    for (const entry of preview.entries) {
      const tr = el("tr");
      tr.append(
        el("td", "st-mono-cell", entry.path),
        el("td", "", entry.category),
        el("td", "st-num-col st-mono-cell", entry.bytes >= 1024 ? `${(entry.bytes / 1024).toFixed(2)} KB` : `${entry.bytes} B`),
      );
      tbody.append(tr);
    }
    table.append(thead, tbody);

    this.packResultHost.append(badge, metrics, hashBox, table);
  }

  private metric(label: string, val: string, sub: string): HTMLElement {
    const box = el("div", "st-metric-box");
    box.append(
      el("span", "k-label k-label--dim", label),
      el("span", "st-metric-val", val),
      el("span", "st-metric-sub", sub),
    );
    return box;
  }
}
