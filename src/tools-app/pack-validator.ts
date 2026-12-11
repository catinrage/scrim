/**
 * Pure, browser-safe Pre-Export Validation Checklist for Scrim Tools (`src/tools-app/`).
 *
 * Inspects a live `ToolsPackageFiles` snapshot before exporting `.scrimpack` or Test Playing,
 * surfacing actionable pass / warning / error items for manifest metadata, maps, data JSON
 * schemas, server scripts, Surface UI files, and `.scrimpack` size/file budgets.
 */
import { MAPS } from "../maps";
import { parseJsonMap, validateMapDef } from "../maps/json-map";
import {
  isPackageMapPath,
  PACK_FILES_MAX,
  PACK_UNCOMPRESSED_MAX,
  parseAttributesData,
  parseItemsData,
  parseModelsData,
  parsePackageManifest,
  parseTeamsData,
  parseVfxData,
  resolveUiRelativePath,
  type PackageManifest,
} from "../packages";
import type { ToolsPackageFiles } from "./bridge";

export type ChecklistStatus = "pass" | "warn" | "error";

export interface PackChecklistItem {
  readonly id: string;
  readonly label: string;
  readonly status: ChecklistStatus;
  readonly detail: string;
  readonly hint?: string;
}

export interface PackChecklistReport {
  readonly ready: boolean;
  readonly passed: number;
  readonly warnings: number;
  readonly errors: number;
  readonly estimatedBytes: number;
  readonly estimatedFiles: number;
  readonly items: readonly PackChecklistItem[];
}

const KNOWN_MAPS = new Set(MAPS.map((m) => m.id));
const HTML_REF_RE = /<(?:script\b[^>]*\bsrc|link\b[^>]*\bhref)\s*=\s*["']([^"']+)["']/gi;
const enc = new TextEncoder();

function byteLen(text: string | undefined): number {
  return text ? enc.encode(text).byteLength : 0;
}

function checkManifest(project: ToolsPackageFiles, items: PackChecklistItem[]): PackageManifest | null {
  const parsed = parsePackageManifest(project.id, project.manifestJson);
  if (!parsed.ok) {
    items.push({
      id: "manifest",
      label: "Manifest (scrim.json)",
      status: "error",
      detail: parsed.error,
      hint: "Open the Manifest & Rules tab to fix invalid fields and save.",
    });
    return null;
  }
  const m = parsed.manifest;
  const missingMeta: string[] = [];
  if (!m.author) missingMeta.push("author");
  if (!m.blurb) missingMeta.push("blurb");
  if (missingMeta.length > 0) {
    items.push({
      id: "manifest",
      label: "Manifest (scrim.json)",
      status: "warn",
      detail: `Valid schema (${m.id} v${m.version}), missing optional ${missingMeta.join(" & ")}.`,
      hint: "Add author and description in Manifest & Rules so players see credit in the browser.",
    });
  } else {
    items.push({
      id: "manifest",
      label: "Manifest (scrim.json)",
      status: "pass",
      detail: `${m.title} (${m.id} v${m.version}) by ${m.author}.`,
    });
  }
  return m;
}

function checkMap(project: ToolsPackageFiles, manifest: PackageManifest, items: PackChecklistItem[]): void {
  if (!manifest.map) {
    items.push({
      id: "map",
      label: "Map Reference",
      status: "pass",
      detail: "Uses the host's default map when unspecified.",
    });
    return;
  }
  if (!isPackageMapPath(manifest.map)) {
    if (KNOWN_MAPS.has(manifest.map)) {
      items.push({
        id: "map",
        label: "Built-in Map",
        status: "pass",
        detail: `Uses built-in map "${manifest.map}".`,
      });
    } else {
      items.push({
        id: "map",
        label: "Built-in Map",
        status: "error",
        detail: `Unknown built-in map "${manifest.map}".`,
        hint: `Select a known map or save a custom .scrimmap.json in Hammer.`,
      });
    }
    return;
  }

  if (!project.mapJson) {
    items.push({
      id: "map",
      label: "Custom Map",
      status: "error",
      detail: `Declared custom map "${manifest.map}" is missing.`,
      hint: "Save your map in the Hammer (Map) tab or switch to a built-in map.",
    });
    return;
  }

  try {
    const def = parseJsonMap(project.mapJson);
    const val = validateMapDef(def);
    if (!val.valid) {
      items.push({
        id: "map",
        label: "Custom Map",
        status: "error",
        detail: `Map "${manifest.map}" has validation errors: ${val.errors[0]?.message ?? "invalid layout"}.`,
        hint: "Open Hammer (Map) to add missing spawn points or fix invalid tiles.",
      });
    } else if (val.warnings.length > 0) {
      items.push({
        id: "map",
        label: "Custom Map",
        status: "warn",
        detail: `${def.name} (${val.stats.w}×${val.stats.h}) — ${val.warnings[0]?.message}`,
        hint: "Review map warnings in Hammer (Map).",
      });
    } else {
      items.push({
        id: "map",
        label: "Custom Map",
        status: "pass",
        detail: `${def.name} (${val.stats.w}×${val.stats.h}) parsed cleanly.`,
      });
    }
  } catch (err) {
    items.push({
      id: "map",
      label: "Custom Map",
      status: "error",
      detail: `Failed to parse "${manifest.map}": ${err instanceof Error ? err.message : String(err)}`,
      hint: "Fix or re-save the map in Hammer (Map).",
    });
  }
}

function checkDataFiles(project: ToolsPackageFiles, manifest: PackageManifest, items: PackChecklistItem[]): void {
  const specs: readonly [string, string | undefined, string | undefined, (raw: string) => unknown][] = [
    ["Attributes", manifest.data?.attributes, project.attributesJson, parseAttributesData],
    ["Teams", manifest.data?.teams, project.teamsJson, parseTeamsData],
    ["Custom Items", manifest.data?.items, project.itemsJson, parseItemsData],
    ["3D Models", manifest.data?.models, project.modelsJson, parseModelsData],
    ["VFX Recipes", manifest.data?.vfx, project.vfxJson, parseVfxData],
  ];

  const declared = specs.filter(([, ref]) => Boolean(ref));
  if (declared.length === 0) {
    items.push({
      id: "data",
      label: "Data Tables (data/*.json)",
      status: "pass",
      detail: "No custom data overrides declared (uses engine defaults).",
    });
    return;
  }

  let okCount = 0;
  const failures: string[] = [];
  for (const [label, ref, raw, parseFn] of declared) {
    if (!raw) {
      failures.push(`${label} (${ref}) is missing`);
      continue;
    }
    try {
      parseFn(raw);
      okCount++;
    } catch (err) {
      failures.push(`${label} (${ref}): ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (failures.length > 0) {
    items.push({
      id: "data",
      label: "Data Tables (data/*.json)",
      status: "error",
      detail: failures.join("; "),
      hint: "Open Attributes & Teams to fix JSON syntax or schema fields.",
    });
  } else {
    items.push({
      id: "data",
      label: "Data Tables (data/*.json)",
      status: "pass",
      detail: `${okCount} declared data file${okCount === 1 ? "" : "s"} validated cleanly.`,
    });
  }
}

function checkScripts(project: ToolsPackageFiles, manifest: PackageManifest, items: PackChecklistItem[]): void {
  if (manifest.scripts.length === 0) {
    items.push({
      id: "scripts",
      label: "Server Scripts (scripts/)",
      status: "pass",
      detail: "Data/map-only package (0 server scripts declared).",
    });
    return;
  }

  const known = new Set(project.scripts);
  const missing = manifest.scripts.filter((s) => !known.has(s));
  if (missing.length > 0) {
    items.push({
      id: "scripts",
      label: "Server Scripts (scripts/)",
      status: "error",
      detail: `Declared script(s) missing from project: ${missing.join(", ")}.`,
      hint: "Create the script file in your project folder or remove it from scrim.json.",
    });
    return;
  }
  items.push({
    id: "scripts",
    label: "Server Scripts (scripts/)",
    status: "pass",
    detail: `${manifest.scripts.length} server-only script${manifest.scripts.length === 1 ? "" : "s"} present (strictly excluded from .scrimpack).`,
  });
}

function checkUi(project: ToolsPackageFiles, manifest: PackageManifest, items: PackChecklistItem[]): void {
  const uiFiles = new Set(project.uiFiles ?? []);
  const entry = manifest.ui?.entry;
  if (!entry && uiFiles.size === 0) {
    items.push({
      id: "ui",
      label: "Scrim Surface UI (ui/)",
      status: "pass",
      detail: `Uses "${manifest.ui?.hud ?? "default"}" HUD (no custom ui/ files).`,
    });
    return;
  }

  const resolvedEntry = entry ?? (uiFiles.has("ui/index.html") ? "ui/index.html" : undefined);
  if (entry && !uiFiles.has(entry)) {
    items.push({
      id: "ui",
      label: "Scrim Surface UI (ui/)",
      status: "error",
      detail: `Declared UI entry "${entry}" was not found in ui/.`,
      hint: 'Click "Create Custom UI (ui/)" or fix "ui.entry" in scrim.json.',
    });
    return;
  }

  if (resolvedEntry && project.uiSources?.[resolvedEntry]) {
    const html = project.uiSources[resolvedEntry]!;
    const missingRefs: string[] = [];
    const externalRefs: string[] = [];
    HTML_REF_RE.lastIndex = 0;
    for (let m = HTML_REF_RE.exec(html); m; m = HTML_REF_RE.exec(html)) {
      const href = m[1]!.trim();
      if (/^https?:\/\//i.test(href)) {
        externalRefs.push(href);
        continue;
      }
      const target = resolveUiRelativePath(resolvedEntry, href);
      if (!target) {
        missingRefs.push(href);
        continue;
      }
      const tsFallback = target.endsWith(".js") ? target.replace(/\.js$/i, ".ts") : null;
      if (!uiFiles.has(target) && !(tsFallback && uiFiles.has(tsFallback))) {
        missingRefs.push(target);
      }
    }
    if (missingRefs.length > 0) {
      items.push({
        id: "ui",
        label: "Scrim Surface UI (ui/)",
        status: "error",
        detail: `${resolvedEntry} references missing asset(s): ${missingRefs.join(", ")}.`,
        hint: "Add the missing file(s) under ui/ (note: ui/*.ts auto-compiles to ui/*.js).",
      });
      return;
    }
    if (externalRefs.length > 0) {
      items.push({
        id: "ui",
        label: "Scrim Surface UI (ui/)",
        status: "warn",
        detail: `${resolvedEntry} has external URL(s) blocked by offline CSP: ${externalRefs[0]}.`,
        hint: "Bundle assets locally under ui/ instead of external CDNs.",
      });
      return;
    }
  }

  items.push({
    id: "ui",
    label: "Scrim Surface UI (ui/)",
    status: "pass",
    detail: `${uiFiles.size} UI file${uiFiles.size === 1 ? "" : "s"} ready (${resolvedEntry ?? "overlay"}).`,
  });
}

function estimateBudgets(project: ToolsPackageFiles, items: PackChecklistItem[]): { readonly bytes: number; readonly files: number } {
  let bytes = byteLen(project.manifestJson);
  let files = 1;
  if (project.mapJson) {
    bytes += byteLen(project.mapJson);
    files++;
  }
  for (const dataJson of [project.attributesJson, project.teamsJson, project.itemsJson, project.modelsJson, project.vfxJson]) {
    if (dataJson !== undefined) {
      bytes += byteLen(dataJson);
      files++;
    }
  }
  if (project.uiSources) {
    for (const content of Object.values(project.uiSources)) {
      bytes += byteLen(content);
      files++;
    }
  }

  const kb = (bytes / 1024).toFixed(1);
  if (files > PACK_FILES_MAX) {
    items.push({
      id: "budgets",
      label: "Client Pack Budgets",
      status: "error",
      detail: `${files} client files exceeds maximum of ${PACK_FILES_MAX}.`,
      hint: "Combine JSON tables or trim unused UI/media files.",
    });
  } else if (bytes > PACK_UNCOMPRESSED_MAX) {
    items.push({
      id: "budgets",
      label: "Client Pack Budgets",
      status: "error",
      detail: `Estimated payload (${(bytes / (1024 * 1024)).toFixed(2)} MB) exceeds 32 MB uncompressed cap.`,
      hint: "Reduce asset sizes before exporting .scrimpack.",
    });
  } else if (files > PACK_FILES_MAX * 0.8 || bytes > PACK_UNCOMPRESSED_MAX * 0.8) {
    items.push({
      id: "budgets",
      label: "Client Pack Budgets",
      status: "warn",
      detail: `${files}/${PACK_FILES_MAX} files · ${kb} KB uncompressed (approaching pack limit).`,
    });
  } else {
    items.push({
      id: "budgets",
      label: "Client Pack Budgets",
      status: "pass",
      detail: `${files}/${PACK_FILES_MAX} client files · ${kb} KB raw (well within 16 MB gzip / 32 MB raw caps).`,
    });
  }

  return { bytes, files };
}

/** Run the full pre-export validation checklist on a Scrim Tools project. */
export function validateToolsProject(project: ToolsPackageFiles): PackChecklistReport {
  const items: PackChecklistItem[] = [];
  const manifest = checkManifest(project, items);
  if (manifest) {
    checkMap(project, manifest, items);
    checkDataFiles(project, manifest, items);
    checkScripts(project, manifest, items);
    checkUi(project, manifest, items);
  }
  const est = estimateBudgets(project, items);

  let passed = 0;
  let warnings = 0;
  let errors = 0;
  for (const item of items) {
    if (item.status === "pass") passed++;
    else if (item.status === "warn") warnings++;
    else errors++;
  }

  return {
    ready: errors === 0,
    passed,
    warnings,
    errors,
    estimatedBytes: est.bytes,
    estimatedFiles: est.files,
    items,
  };
}
