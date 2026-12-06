/**
 * Shared Desktop IPC contract and query/slug helpers for Scrim Tools Workshop Studio.
 *
 * Reads `(desktopBridge() as { tools?: ToolsBridge } | null)?.tools` so this module
 * compiles cleanly standalone and binds seamlessly once Electron's preload exposes `tools`.
 * When running in a browser (no desktop bridge), `MemoryProjectStore` provides an in-memory
 * workspace so creating, cloning, editing, packing, and test-playing all work locally.
 */
import { desktopBridge, type DesktopBridge } from "../client/desktop-bridge";
import { parseAddonManifest, type AddonMeta } from "../client/addon-meta";

export interface ToolsPackageFiles {
  readonly id: string;
  readonly dir: string;
  readonly manifestJson: string;
  readonly mapPath?: string;
  readonly mapJson?: string;
  readonly attributesJson?: string;
  readonly teamsJson?: string;
  readonly scripts: readonly string[];
}

export interface LaunchTestRequest {
  readonly addon: string;
  readonly mode?: string;
  readonly bots?: string;
}

export type LaunchTestResult =
  | { readonly ok: true; readonly port: number; readonly pid: number }
  | { readonly ok: false; readonly error: string };

export interface TestGameStatus {
  readonly running: boolean;
  readonly addon?: string;
  readonly port?: number;
  readonly message?: string;
}

export interface ToolsBridge {
  readProject(name: string): Promise<ToolsPackageFiles | null>;
  writeProjectFile(name: string, relPath: string, content: string): Promise<{ readonly ok: boolean; readonly error?: string }>;
  revealProject(name: string): Promise<boolean>;
  launchTestGame(req: LaunchTestRequest): Promise<LaunchTestResult>;
  stopTestGame(): Promise<void>;
  onTestStatus(listener: (status: TestGameStatus) => void): () => void;
}

/** Return the desktop `tools` IPC bridge when running inside the Electron desktop app, else null. */
export function toolsBridge(bridge: DesktopBridge | null = desktopBridge()): ToolsBridge | null {
  const candidate = (bridge as (DesktopBridge & { readonly tools?: ToolsBridge }) | null)?.tools;
  return candidate && typeof candidate.readProject === "function" ? candidate : null;
}

/** True when the page URL requests the standalone Scrim Tools Workshop Studio (`?tools` or `?tools=1` or `?tools=<id>`). */
export function isToolsQuery(params: URLSearchParams): boolean {
  if (!params.has("tools")) return false;
  const val = (params.get("tools") ?? "").trim().toLowerCase();
  return val !== "0" && val !== "false";
}

/** Optional project id passed via `?tools=<project-id>` (null for `?tools` / `?tools=1` / `?tools=true`). */
export function toolsProjectFromQuery(params: URLSearchParams): string | null {
  if (!isToolsQuery(params)) return null;
  const raw = (params.get("tools") ?? "").trim();
  if (raw === "" || raw === "1" || raw.toLowerCase() === "true") return null;
  return raw;
}

/** Auto-slugify a human title into a valid package ID (`/^[a-z0-9][a-z0-9-]{0,31}$/`). */
export function slugifyPackageId(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
  if (slug === "") return "";
  return /^[a-z0-9]/.test(slug) ? slug : `mod-${slug}`.slice(0, 32);
}

/** Strict package ID validator matching `HOST_LIMITS.id` / `cleanCreateAddonPackage`. */
export const PACKAGE_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * In-memory project store used as a browser fallback when running Scrim Tools outside
 * Electron (e.g. `http://localhost:4433/?tools=1`) or in unit tests.
 */
export class MemoryProjectStore {
  private readonly projects = new Map<string, ToolsPackageFiles>();
  private readonly scriptSources = new Map<string, Map<string, string>>();

  put(files: ToolsPackageFiles, scripts?: Readonly<Record<string, string>>): void {
    this.projects.set(files.id, files);
    if (scripts) {
      const m = this.scriptSources.get(files.id) ?? new Map<string, string>();
      for (const [k, v] of Object.entries(scripts)) m.set(k, v);
      this.scriptSources.set(files.id, m);
    }
  }

  get(id: string): ToolsPackageFiles | null {
    return this.projects.get(id) ?? null;
  }

  has(id: string): boolean {
    return this.projects.has(id);
  }

  listMetas(): AddonMeta[] {
    const out: AddonMeta[] = [];
    for (const proj of this.projects.values()) {
      const parsed = parseAddonManifest(proj.id, proj.manifestJson);
      if (parsed.ok) out.push(parsed.meta);
    }
    return out.sort((a, b) => a.title.localeCompare(b.title));
  }

  writeFile(id: string, relPath: string, content: string): { readonly ok: boolean; readonly error?: string } {
    const existing = this.projects.get(id);
    if (!existing) return { ok: false, error: `Project "${id}" not found.` };
    const norm = relPath.replace(/^\/+/, "");
    if (norm === "scrim.json") {
      this.projects.set(id, { ...existing, manifestJson: content });
      return { ok: true };
    }
    if (norm.endsWith(".scrimmap.json")) {
      this.projects.set(id, { ...existing, mapPath: norm, mapJson: content });
      return { ok: true };
    }
    if (norm === "data/attributes.json") {
      this.projects.set(id, { ...existing, attributesJson: content });
      return { ok: true };
    }
    if (norm === "data/teams.json") {
      this.projects.set(id, { ...existing, teamsJson: content });
      return { ok: true };
    }
    if (norm.startsWith("scripts/")) {
      const m = this.scriptSources.get(id) ?? new Map<string, string>();
      m.set(norm, content);
      this.scriptSources.set(id, m);
      const scripts = existing.scripts.includes(norm) ? existing.scripts : [...existing.scripts, norm];
      this.projects.set(id, { ...existing, scripts });
      return { ok: true };
    }
    return { ok: true };
  }
}
