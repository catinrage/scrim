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
import { buildStarterUiFiles } from "../ui/surface/starter";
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

export type StudioStarterTemplate = "standard" | "surface-hud" | "stealth" | "content-pack";

export const STUDIO_TEMPLATE_OPTIONS: readonly { readonly id: StudioStarterTemplate; readonly label: string }[] = [
  { id: "standard", label: "Minimal Mode (Standard)" },
  { id: "surface-hud", label: "Scrim Surface HUD (ui/)" },
  { id: "stealth", label: "Stealth & Backstab (beforeDamage)" },
  { id: "content-pack", label: "Custom 3D Content Pack (SDF Weapon)" },
];

export interface NewProjectSpec {
  readonly id: string;
  readonly title: string;
  readonly author?: string;
  readonly baseMode: string;
  readonly startingMap: string;
  readonly blurb?: string;
  readonly scriptCode?: string;
  readonly template?: StudioStarterTemplate;
}

function templateScriptFor(template: StudioStarterTemplate, title: string): string {
  if (template === "surface-hud") {
    return [
      `// ${title} — Scrim Surface HUD starter (server-only script).`,
      `import { audio, on, player, tables, ui } from "scrim";`,
      ``,
      `let totalElims = 0;`,
      `tables.set("hud", "banner", ${JSON.stringify(`${title} live!`)});`,
      ``,
      `on("death", (e) => {`,
      `  if (e.killerId < 0 || e.killerId === e.victimId || e.switched) return;`,
      `  totalElims++;`,
      `  tables.set("hud", "totalElims", totalElims);`,
      `  const killer = player(e.killerId);`,
      `  const victim = player(e.victimId);`,
      `  if (killer && victim) ui.broadcast("toast", { message: \`\${killer.name} eliminated \${victim.name}\` });`,
      `});`,
      ``,
      `ui.on("ui:ping", (who) => {`,
      `  audio.play("pickup", { x: who.x, y: who.y, to: who.id });`,
      `  ui.send(who, "toast", { message: \`Server ack for \${who.name} · Elims: \${totalElims}\` });`,
      `});`,
      ``,
    ].join("\n");
  }
  if (template === "stealth") {
    return [
      `// ${title} — Stealth & Silent Backstab starter (server-only script).`,
      `import { audio, hook, match, math, on, player, tables } from "scrim";`,
      ``,
      `const MELEE = new Set(["knife", "machete"]);`,
      `let backstabs = 0;`,
      `let pendingBackstab: { attackerId: number; targetId: number } | null = null;`,
      `tables.set("stealth", "backstabs", 0);`,
      ``,
      `hook("beforeFootstep", (p) => {`,
      `  const who = player(p.soldierId);`,
      `  if (who && who.crouch >= 0.5) return null;`,
      `});`,
      ``,
      `hook("beforeDamage", (p) => {`,
      `  if (!MELEE.has(p.source) && p.damageType !== "melee") return;`,
      `  const a = player(p.attackerId);`,
      `  const t = player(p.targetId);`,
      `  if (!a || !t || !match.enemies(a.team, t.team)) return;`,
      `  const dx = a.x - t.x, dy = a.y - t.y, d = math.hypot(dx, dy);`,
      `  if (d > 0.001 && (dx / d) * math.cos(t.aim) + (dy / d) * math.sin(t.aim) < -0.35) {`,
      `    pendingBackstab = { attackerId: a.id, targetId: t.id };`,
      `    return { damage: Math.max(p.damage * 4, 250) };`,
      `  }`,
      `});`,
      ``,
      `on("hit", (e) => {`,
      `  if (!pendingBackstab || pendingBackstab.attackerId !== e.attackerId || pendingBackstab.targetId !== e.targetId) return;`,
      `  pendingBackstab = null;`,
      `  backstabs++;`,
      `  tables.set("stealth", "backstabs", backstabs);`,
      `  const a = player(e.attackerId);`,
      `  a?.centerPrint("SILENT TAKEDOWN");`,
      `  if (a) audio.play("pickup", { x: e.x, y: e.y, to: a.id, volume: 0.7 });`,
      `});`,
      ``,
    ].join("\n");
  }
  if (template === "content-pack") {
    return [
      `// ${title} — Custom 3D SDF Content Pack starter (server-only script).`,
      `import { after, hook, players } from "scrim";`,
      ``,
      `hook("beforeSpawnFinalize", () => ({ kit: ["pulse-carbine", "usp-s", "knife", "smoke"] }));`,
      `after(0.25, () => {`,
      `  for (const p of players.alive()) if (!p.has("pulse-carbine")) p.give("pulse-carbine");`,
      `});`,
      ``,
    ].join("\n");
  }
  return [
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
}

/** Build a complete `ToolsPackageFiles` bundle (manifest, map, attributes, starter script) purely in memory. */
export function buildNewProjectFiles(spec: NewProjectSpec): {
  readonly files: ToolsPackageFiles;
  readonly scriptCode: string;
} {
  const id = slugifyPackageId(spec.id || spec.title) || "custom-game";
  const title = spec.title.trim() || "Custom Game";
  const template: StudioStarterTemplate = spec.template ?? "standard";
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

  const dataRefs: Record<string, string> = {
    attributes: "data/attributes.json",
  };
  let itemsJson: string | undefined;
  let modelsJson: string | undefined;
  let teamsJson: string | undefined;
  if (template === "content-pack") {
    dataRefs.teams = "data/teams.json";
    dataRefs.items = "data/items.json";
    dataRefs.models = "data/models.json";
    teamsJson = `${JSON.stringify(
      [
        { index: 0, name: "Amber Vanguard", shortName: "AMB", color: "#f0a93a" },
        { index: 1, name: "Cobalt Wardens", shortName: "CBL", color: "#4da3ff" },
      ],
      null,
      2,
    )}\n`;
    itemsJson = `${JSON.stringify(
      {
        items: [
          {
            id: "pulse-carbine",
            base: "carbine",
            name: "Pulse Carbine",
            look: "pulse-carbine",
            damage: 34,
            fireRate: 720,
            magSize: 32,
            spread: 0.015,
            tint: "#22e6ff",
            sound: "crisp",
          },
        ],
      },
      null,
      2,
    )}\n`;
    modelsJson = `${JSON.stringify(
      {
        materials: {
          "gunmetal-frame": { color: "#1e2430", roughness: 0.32, metallic: 0.85, pattern: "metal" },
          "pulse-cyan": { color: "#22e6ff", roughness: 0.16, emissive: "#22e6ff", emissiveStrength: 3.0, pattern: "emissive" },
        },
        models: {
          "pulse-carbine": {
            kind: "item",
            scale: 1.05,
            parts: [
              { shape: "box", pos: [-0.18, 0, 0.035], size: [0.16, 0.044, 0.07], round: 0.006, material: "gunmetal-frame" },
              { shape: "box", pos: [0.04, 0, 0.05], size: [0.28, 0.044, 0.062], round: 0.006, material: "gunmetal-frame" },
              { shape: "capsule", pos: [0.24, 0, 0.052], size: [0.24, 0.016, 0.016], material: "pulse-cyan", anim: "pulse" },
            ],
          },
        },
      },
      null,
      2,
    )}\n`;
  }

  const starterUi = template === "surface-hud" ? buildStarterUiFiles(title) : undefined;
  const manifest = {
    id,
    title,
    blurb: spec.blurb?.trim() || `Custom ${modeDef.name} game built on ${mapLabel}.`,
    version: "1.0.0",
    ...(spec.author?.trim() ? { author: spec.author.trim() } : {}),
    baseMode: modeDef.id,
    map: "maps/main.scrimmap.json",
    defaultHour: template === "stealth" ? 23.0 : 16.5,
    defaultWeather: template === "stealth" ? "mist" : "clear",
    bots,
    maxPlayers: 10,
    rules: template === "stealth" ? { fogOfWar: true, spawnProtection: 0 } : {},
    modeOptions: { scoreLimit: 25, timeLimit: 600 },
    scripts: ["scripts/main.ts"],
    data: dataRefs,
    ...(starterUi ? { ui: { entry: "ui/index.html", hud: "overlay" } } : {}),
  };

  const attributes = {
    player: {
      maxHp: 100,
      speedScale: 1,
    },
    weapons: {},
  };

  const scriptCode = spec.scriptCode ?? templateScriptFor(template, title);

  const files: ToolsPackageFiles = {
    id,
    dir: `addons/${id}`,
    manifestJson: `${JSON.stringify(manifest, null, 2)}\n`,
    mapPath: "maps/main.scrimmap.json",
    mapJson: `${JSON.stringify(mapJsonObj, null, 2)}\n`,
    attributesJson: `${JSON.stringify(attributes, null, 2)}\n`,
    ...(teamsJson ? { teamsJson } : {}),
    ...(itemsJson ? { itemsJson } : {}),
    ...(modelsJson ? { modelsJson } : {}),
    ...(starterUi ? { uiFiles: Object.keys(starterUi).sort(), uiSources: starterUi } : {}),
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
      if (spec.scriptCode || (spec.template && spec.template !== "standard")) {
        await tools.writeProjectFile(id, "scripts/main.ts", built.scriptCode);
      }
      if (spec.blurb || (spec.template && spec.template !== "standard")) {
        await tools.writeProjectFile(id, "scrim.json", built.files.manifestJson);
      }
      if (built.files.teamsJson) await tools.writeProjectFile(id, "data/teams.json", built.files.teamsJson);
      if (built.files.itemsJson) await tools.writeProjectFile(id, "data/items.json", built.files.itemsJson);
      if (built.files.modelsJson) await tools.writeProjectFile(id, "data/models.json", built.files.modelsJson);
      if (built.files.uiSources) {
        for (const [rel, content] of Object.entries(built.files.uiSources)) {
          await tools.writeProjectFile(id, rel, content);
        }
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
