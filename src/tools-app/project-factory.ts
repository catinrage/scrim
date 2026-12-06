/**
 * Project scaffolding, starter template cloning, and project listing helpers
 * for Scrim Tools Workshop Studio.
 *
 * Works seamlessly both on Desktop (Electron `addons` + `tools` IPC bridges) and
 * in Browser fallback (`MemoryProjectStore`) with identical package layout.
 */
import { addonMetas, createNewAddonPackage, refreshAddons } from "../client/addons";
import type { AddonMeta } from "../client/addon-meta";
import type { DesktopBridge } from "../client/desktop-bridge";
import { desktopBridge } from "../client/desktop-bridge";
import type { StarterCustomGame } from "../custom-games/catalog";
import { EditorState } from "../editor/state";
import { resolveEditorMap, templateMaps } from "../editor/palette";
import { serializeMapDef } from "../maps/json-map";
import { modes } from "../sim/teams/modes";
import {
  MemoryProjectStore,
  PACKAGE_ID_RE,
  slugifyPackageId,
  toolsBridge,
  type ToolsBridge,
  type ToolsPackageFiles,
} from "./bridge";

export const BLANK_ARENA_ID = "__blank__";

export const BASE_MODE_OPTIONS: readonly { readonly id: string; readonly label: string }[] = [
  { id: "tdm", label: "Team Deathmatch (tdm)" },
  { id: "dm", label: "Deathmatch (dm)" },
  { id: "elimination", label: "Elimination (elimination)" },
  { id: "strike", label: "Strike (strike)" },
  { id: "ctf", label: "Capture the Flag (ctf)" },
  { id: "sandbox", label: "Sandbox (sandbox)" },
];

export interface StartingMapOption {
  readonly id: string;
  readonly label: string;
}

/** Curated + full built-in starting maps plus Blank Arena for the New Custom Game modal. */
export function startingMapOptions(): readonly StartingMapOption[] {
  const preferred = ["dust-yard", "harbor", "frostpeak", "dust-strike", "depot", "old-town"];
  const all = templateMaps();
  const seen = new Set<string>();
  const out: StartingMapOption[] = [];
  for (const id of preferred) {
    const found = all.find((m) => m.id === id);
    if (found) {
      seen.add(found.id);
      out.push({ id: found.id, label: found.name });
    }
  }
  for (const m of all) {
    if (!seen.has(m.id)) {
      seen.add(m.id);
      out.push({ id: m.id, label: m.name });
    }
  }
  out.push({ id: BLANK_ARENA_ID, label: "Blank Arena (32×24)" });
  return out;
}

/** Filter `addonMetas()` down to Dota-style folder packages (`isPackage === true`), sorted by title. */
export function filterWorkshopPackages(metas: readonly AddonMeta[]): readonly AddonMeta[] {
  return metas
    .filter((m) => m.isPackage === true)
    .slice()
    .sort((a, b) => a.title.localeCompare(b.title));
}

export interface NewProjectSpec {
  readonly id: string;
  readonly title: string;
  readonly author?: string;
  readonly baseMode: string;
  readonly startingMap: string;
  readonly blurb?: string;
  readonly scriptCode?: string;
}

/** Build a complete `ToolsPackageFiles` bundle (manifest, map, attributes, starter script) purely in memory. */
export function buildNewProjectFiles(spec: NewProjectSpec): {
  readonly files: ToolsPackageFiles;
  readonly scriptCode: string;
} {
  const id = slugifyPackageId(spec.id || spec.title) || "custom-game";
  const title = spec.title.trim() || "Custom Game";
  const modeDef = modes()[spec.baseMode] ?? modes().tdm!;
  const bots = modeDef.teams.map((_, idx) => modeDef.bots?.[idx] ?? 2);

  let mapJsonObj: Record<string, unknown>;
  let mapLabel: string;
  if (spec.startingMap === BLANK_ARENA_ID) {
    const blank = new EditorState(32, 24, `${title} Arena`);
    mapJsonObj = { ...blank.toJsonMap(), id: `${id}-map`, name: `${title} Arena` };
    mapLabel = "Blank Arena";
  } else {
    const baseMap = resolveEditorMap(spec.startingMap);
    mapJsonObj = { ...serializeMapDef(baseMap), id: `${id}-map`, name: `${title} Map` };
    mapLabel = baseMap.name;
  }

  const manifest = {
    id,
    title,
    blurb: spec.blurb?.trim() || `Custom ${modeDef.name} game built on ${mapLabel}.`,
    version: "1.0.0",
    ...(spec.author?.trim() ? { author: spec.author.trim() } : {}),
    baseMode: modeDef.id,
    map: "maps/main.scrimmap.json",
    defaultHour: 16.5,
    defaultWeather: "clear",
    bots,
    maxPlayers: 10,
    rules: {},
    modeOptions: { scoreLimit: 25, timeLimit: 600 },
    scripts: ["scripts/main.ts"],
    data: {
      attributes: "data/attributes.json",
    },
  };

  const attributes = {
    player: {
      maxHp: 100,
      speedScale: 1,
    },
    weapons: {},
  };

  const scriptCode =
    spec.scriptCode ??
    [
      `// ${title} — server-only game logic (never sent to clients).`,
      `import { on, store } from "scrim";`,
      ``,
      `store.set("title", ${JSON.stringify(title)});`,
      `store.set("kills", 0);`,
      ``,
      `on("death", () => {`,
      `  const prev = Number(store.get("kills") ?? 0);`,
      `  store.set("kills", prev + 1);`,
      `});`,
      ``,
    ].join("\n");

  const files: ToolsPackageFiles = {
    id,
    dir: `addons/${id}`,
    manifestJson: `${JSON.stringify(manifest, null, 2)}\n`,
    mapPath: "maps/main.scrimmap.json",
    mapJson: `${JSON.stringify(mapJsonObj, null, 2)}\n`,
    attributesJson: `${JSON.stringify(attributes, null, 2)}\n`,
    scripts: ["scripts/main.ts"],
  };

  return { files, scriptCode };
}

/** Build a complete editable package bundle cloning a shipped starter custom game (script + default map). */
export function buildStarterCloneFiles(
  starter: StarterCustomGame,
  existingIds: ReadonlySet<string> = new Set(),
): {
  readonly files: ToolsPackageFiles;
  readonly scriptCode: string;
} {
  let id = slugifyPackageId(`${starter.id}-custom`);
  if (!PACKAGE_ID_RE.test(id)) id = "starter-custom";
  let suffix = 2;
  while (existingIds.has(id)) {
    const candidate = `${slugifyPackageId(starter.id).slice(0, 26)}-${suffix++}`;
    id = candidate;
  }
  return buildNewProjectFiles({
    id,
    title: `${starter.title} (Custom)`,
    baseMode: starter.mode,
    startingMap: starter.map,
    blurb: starter.blurb,
    scriptCode: starter.code,
  });
}

export type ProjectCreateOutcome =
  | { readonly ok: true; readonly files: ToolsPackageFiles }
  | { readonly ok: false; readonly error: string };

/**
 * Create a new custom game package (desktop disk via `createNewAddonPackage` + `tools.writeProjectFile`,
 * or browser fallback via `MemoryProjectStore`).
 */
export async function createProjectWorkflow(
  spec: NewProjectSpec,
  memory: MemoryProjectStore,
  deps: { readonly bridge?: DesktopBridge | null; readonly tools?: ToolsBridge | null } = {},
): Promise<ProjectCreateOutcome> {
  const id = slugifyPackageId(spec.id);
  if (!PACKAGE_ID_RE.test(id)) {
    return { ok: false, error: "Package ID must be lowercase letters, digits, or hyphens (1–32 chars)." };
  }
  if (!spec.title.trim()) {
    return { ok: false, error: "Title is required." };
  }
  const bridge = deps.bridge !== undefined ? deps.bridge : desktopBridge();
  const tools = deps.tools !== undefined ? deps.tools : toolsBridge(bridge);
  const built = buildNewProjectFiles({ ...spec, id });

  if (bridge?.addons?.createPackage) {
    const scaffoldMap = spec.startingMap === BLANK_ARENA_ID ? "dust-yard" : spec.startingMap;
    const res = await createNewAddonPackage(
      {
        id,
        title: spec.title.trim(),
        baseMode: spec.baseMode,
        baseMap: scaffoldMap,
        ...(spec.author?.trim() ? { author: spec.author.trim() } : {}),
      },
      bridge,
    );
    if (!res.ok) return { ok: false, error: res.error };

    if (tools) {
      if (spec.startingMap === BLANK_ARENA_ID && built.files.mapPath && built.files.mapJson) {
        await tools.writeProjectFile(id, built.files.mapPath, built.files.mapJson);
      }
      if (spec.scriptCode) {
        await tools.writeProjectFile(id, "scripts/main.ts", spec.scriptCode);
      }
      if (spec.blurb) {
        await tools.writeProjectFile(id, "scrim.json", built.files.manifestJson);
      }
      await refreshAddons(bridge);
      const loaded = await tools.readProject(id);
      if (loaded) return { ok: true, files: loaded };
    }
    return { ok: true, files: { ...built.files, dir: res.dir } };
  }

  if (memory.has(id)) {
    return { ok: false, error: `A project named "${id}" already exists in this session.` };
  }
  memory.put(built.files, { "scripts/main.ts": built.scriptCode });
  return { ok: true, files: built.files };
}

/**
 * Clone a shipped starter template into an editable package (disk on desktop, in-memory in browser).
 */
export async function cloneStarterWorkflow(
  starter: StarterCustomGame,
  memory: MemoryProjectStore,
  deps: { readonly bridge?: DesktopBridge | null; readonly tools?: ToolsBridge | null } = {},
): Promise<ProjectCreateOutcome> {
  const existing = new Set<string>([
    ...addonMetas().map((m) => m.file),
    ...memory.listMetas().map((m) => m.file),
  ]);
  const built = buildStarterCloneFiles(starter, existing);
  return createProjectWorkflow(
    {
      id: built.files.id,
      title: `${starter.title} (Custom)`,
      baseMode: starter.mode,
      startingMap: starter.map,
      blurb: starter.blurb,
      scriptCode: built.scriptCode,
    },
    memory,
    deps,
  );
}
