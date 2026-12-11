/**
 * Curated starter templates for Scrim custom game packages (`bun run pack:new`).
 *
 * Every template produces a complete, self-contained package targeting the blank `"scripted"`
 * runtime via `"scrim"` v1.19 + `"scrim/std"` and validates cleanly with `bun run pack:check`.
 */
import { EditorState } from "../src/editor/state";
import { buildStarterUiFiles } from "../src/ui/surface/starter";

export type PackTemplateId = "minimal" | "surface-hud" | "stealth" | "content-pack";

export interface PackTemplateMeta {
  readonly id: PackTemplateId;
  readonly name: string;
  readonly summary: string;
  readonly defaultMap: string;
  readonly hasUi: boolean;
}

export const PACK_TEMPLATES: readonly PackTemplateMeta[] = [
  {
    id: "minimal",
    name: "Minimal Standalone",
    summary: "Clean starter game mode on \"scrim\" v1.19 + \"scrim/std\" with score-limit match loop.",
    defaultMap: "dust-yard",
    hasUi: false,
  },
  {
    id: "surface-hud",
    name: "Scrim Surface HUD",
    summary: "Custom mode with a sandboxed Scrim Surface HTML/CSS/TS HUD (window.ScrimUI + SyncTables).",
    defaultMap: "dust-yard",
    hasUi: true,
  },
  {
    id: "stealth",
    name: "Stealth & Backstab",
    summary: "Tactical stealth/melee starter with beforeDamage backstabs, crouch silence, and bot patrol.",
    defaultMap: "depot",
    hasUi: false,
  },
  {
    id: "content-pack",
    name: "Custom Content Pack",
    summary: "Custom 3D SDF weapon, custom items/teams/attributes, and custom .scrimmap.json arena.",
    defaultMap: "maps/arena.scrimmap.json",
    hasUi: false,
  },
] as const;

export const TEMPLATE_NAMES: readonly PackTemplateId[] = PACK_TEMPLATES.map((t) => t.id);

export function isPackTemplateId(raw: string): raw is PackTemplateId {
  return (TEMPLATE_NAMES as readonly string[]).includes(raw);
}

export interface TemplateContext {
  readonly id: string;
  readonly title: string;
  readonly author: string;
  readonly map?: string;
}

export interface GeneratedTemplate {
  readonly template: PackTemplateId;
  readonly files: Readonly<Record<string, string>>;
  readonly needsUiTypes: boolean;
}

const SCRIPT_TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "bundler",
      lib: ["ES2022"],
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    },
    include: ["scrim.d.ts", "scripts/**/*.ts"],
  },
  null,
  2,
) + "\n";

const UI_TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "bundler",
      lib: ["ES2022", "DOM", "DOM.Iterable"],
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    },
    include: ["../scrim-ui.d.ts", "./**/*.ts"],
  },
  null,
  2,
) + "\n";

function buildReadme(ctx: TemplateContext, template: PackTemplateMeta): string {
  return [
    `# ${ctx.title}`,
    ``,
    `> ${template.summary}`,
    ``,
    `- **Package ID:** \`${ctx.id}\``,
    `- **Template:** \`${template.id}\``,
    `- **Author:** ${ctx.author}`,
    ``,
    `## Validate & Run`,
    ``,
    `\`\`\`bash`,
    `# Validate manifest, scripts, data files, UI, and .scrimpack bundle`,
    `bun run pack:check <path-to-${ctx.id}>`,
    ``,
    `# Host locally on a Scrim dedicated server`,
    `bun run server --port=4477 --addon=<path-to-${ctx.id}>`,
    `\`\`\``,
    ``,
    `## Docs`,
    ``,
    `- [Scrim SDK Documentation](https://catinrage.github.io/scrim/)`,
    `- [Creator Workflow Guide](https://catinrage.github.io/scrim/guide/creator-workflow)`,
    ``,
  ].join("\n");
}

function buildMinimal(ctx: TemplateContext): GeneratedTemplate {
  const map = ctx.map || "dust-yard";
  const manifest = {
    id: ctx.id,
    title: ctx.title,
    blurb: `Custom tactical match mode built on Scrim SDK v1.19.`,
    version: "1.0.0",
    author: ctx.author,
    teams: ["raiders", "taskforce"],
    relations: "versus",
    map,
    defaultHour: 15.5,
    defaultWeather: "clear",
    bots: [3, 3],
    maxPlayers: 12,
    rules: {
      infiniteAmmo: false,
      friendlyFire: false,
    },
    modeOptions: {
      scoreLimit: 25,
      timeLimit: 480,
      intermission: 8,
    },
    scripts: ["scripts/game.ts"],
    ui: {
      hud: "default",
    },
  };

  const gameTs = [
    `/**`,
    ` * ${ctx.title} — Minimal standalone Scrim custom game ("scrim" v1.19 + "scrim/std").`,
    ` * Server-only: strictly excluded from client .scrimpack bundles.`,
    ` */`,
    `import { announce, match, on, player, rules, store } from "scrim";`,
    `import { runScoreMatch, useSandboxLoadout } from "scrim/std";`,
    ``,
    `rules.set("infiniteAmmo", false);`,
    `match.setHud("default");`,
    `match.setDropOnDeath(true);`,
    `match.setHurry(true);`,
    ``,
    `useSandboxLoadout();`,
    ``,
    `runScoreMatch({`,
    `  title: ${JSON.stringify(ctx.title)},`,
    `  scoreLimit: 25,`,
    `  timeLimit: 480,`,
    `  intermission: 8,`,
    `  ffa: false,`,
    `  onStart: (num) => {`,
    `    store.set("matchNumber", num);`,
    `    announce(${JSON.stringify(`${ctx.title} — Match started!`)});`,
    `  },`,
    `});`,
    ``,
    `const streaks = new Map<number, number>();`,
    ``,
    `on("death", (e) => {`,
    `  streaks.set(e.victimId, 0);`,
    `  if (e.killerId < 0 || e.killerId === e.victimId || e.switched) return;`,
    `  const killer = player(e.killerId);`,
    `  if (!killer) return;`,
    `  const streak = (streaks.get(killer.id) ?? 0) + 1;`,
    `  streaks.set(killer.id, streak);`,
    `  if (streak === 3) {`,
    `    announce(\`\${killer.name} is on a 3-kill streak!\`);`,
    `  }`,
    `});`,
    ``,
  ].join("\n");

  return {
    template: "minimal",
    needsUiTypes: false,
    files: {
      "scrim.json": `${JSON.stringify(manifest, null, 2)}\n`,
      "scripts/game.ts": gameTs,
      "tsconfig.json": SCRIPT_TSCONFIG,
      "README.md": buildReadme(ctx, PACK_TEMPLATES[0]!),
    },
  };
}

function buildSurfaceHud(ctx: TemplateContext): GeneratedTemplate {
  const map = ctx.map || "dust-yard";
  const manifest = {
    id: ctx.id,
    title: ctx.title,
    blurb: `Custom game with a sandboxed Scrim Surface HTML/CSS/TS HUD overlay.`,
    version: "1.0.0",
    author: ctx.author,
    teams: ["raiders", "taskforce"],
    relations: "versus",
    map,
    defaultHour: 17.5,
    defaultWeather: "clear",
    bots: [3, 3],
    maxPlayers: 12,
    rules: {
      infiniteAmmo: false,
      friendlyFire: false,
    },
    modeOptions: {
      scoreLimit: 20,
      timeLimit: 420,
      intermission: 8,
    },
    scripts: ["scripts/game.ts"],
    ui: {
      entry: "ui/index.html",
      hud: "overlay",
    },
  };

  const gameTs = [
    `/**`,
    ` * ${ctx.title} — Custom game + sandboxed Scrim Surface HUD ("scrim" v1.19 + "scrim/std").`,
    ` */`,
    `import { audio, match, on, player, rules, tables, ui } from "scrim";`,
    `import { runScoreMatch, useSandboxLoadout } from "scrim/std";`,
    ``,
    `rules.set("infiniteAmmo", false);`,
    `match.setDropOnDeath(true);`,
    `useSandboxLoadout();`,
    ``,
    `let totalElims = 0;`,
    ``,
    `function syncHud(banner = ""): void {`,
    `  tables.set("hud", "banner", banner);`,
    `  tables.set("hud", "totalElims", totalElims);`,
    `}`,
    ``,
    `runScoreMatch({`,
    `  title: ${JSON.stringify(ctx.title)},`,
    `  scoreLimit: 20,`,
    `  timeLimit: 420,`,
    `  intermission: 8,`,
    `  onStart: () => {`,
    `    totalElims = 0;`,
    `    syncHud(${JSON.stringify(`${ctx.title} live!`)});`,
    `  },`,
    `});`,
    ``,
    `on("death", (e) => {`,
    `  if (e.killerId < 0 || e.killerId === e.victimId || e.switched) return;`,
    `  totalElims++;`,
    `  const killer = player(e.killerId);`,
    `  const victim = player(e.victimId);`,
    `  syncHud();`,
    `  if (killer && victim) {`,
    `    ui.broadcast("toast", { message: \`\${killer.name} eliminated \${victim.name}\` });`,
    `  }`,
    `});`,
    ``,
    `ui.on("ui:ping", (who) => {`,
    `  audio.play("pickup", { x: who.x, y: who.y, to: who.id });`,
    `  ui.send(who, "toast", { message: \`Server ack for \${who.name} · Elims: \${totalElims}\` });`,
    `});`,
    ``,
  ].join("\n");

  const uiFiles = buildStarterUiFiles(ctx.title);
  return {
    template: "surface-hud",
    needsUiTypes: true,
    files: {
      "scrim.json": `${JSON.stringify(manifest, null, 2)}\n`,
      "scripts/game.ts": gameTs,
      "tsconfig.json": SCRIPT_TSCONFIG,
      "ui/tsconfig.json": UI_TSCONFIG,
      ...uiFiles,
      "README.md": buildReadme(ctx, PACK_TEMPLATES[1]!),
    },
  };
}

function buildStealth(ctx: TemplateContext): GeneratedTemplate {
  const map = ctx.map || "depot";
  const manifest = {
    id: ctx.id,
    title: ctx.title,
    blurb: `Tactical stealth & melee backstab starter with crouch silence, noise awareness, and bot patrol.`,
    version: "1.0.0",
    author: ctx.author,
    teams: ["thieves", "guards"],
    relations: "versus",
    map,
    defaultHour: 23.0,
    defaultWeather: "mist",
    bots: [1, 4],
    maxPlayers: 8,
    rules: {
      infiniteAmmo: false,
      fogOfWar: true,
      spawnProtection: 0,
    },
    modeOptions: {
      scoreLimit: 10,
      timeLimit: 360,
      intermission: 8,
    },
    scripts: ["scripts/game.ts"],
    ui: {
      hud: "default",
    },
  };

  const gameTs = [
    `/**`,
    ` * ${ctx.title} — Tactical Stealth & Melee Backstab starter ("scrim" v1.19 + "scrim/std").`,
    ` *`,
    ` * Showcases:`,
    ` * - beforeDamage: lethal silent melee backstabs from behind the target's facing direction`,
    ` * - beforeFootstep / beforeNoise: crouched infiltrators move silently; loud shots alert guards`,
    ` * - bot.*: deterministic guard patrol waypoints & noise investigation`,
    ` */`,
    `import { announce, audio, bot, every, graphics, hook, match, math, on, player, players, rules, seconds, tables, world } from "scrim";`,
    `import { runScoreMatch } from "scrim/std";`,
    ``,
    `const INFILTRATORS = 0;`,
    `const GUARDS = 1;`,
    `const MELEE_SOURCES = new Set(["knife", "machete"]);`,
    ``,
    `rules.set("infiniteAmmo", false);`,
    `rules.set("fogOfWar", true);`,
    `rules.set("spawnProtection", 0);`,
    `match.setHud("default");`,
    `graphics.setAtmosphere({ fogColor: "#0a101d", fogDensity: 0.22, ambientTint: "#1b2844", sunTint: "#3c527a" });`,
    ``,
    `let alertState: "hidden" | "suspicious" | "compromised" = "hidden";`,
    `let alertUntil = 0;`,
    `let backstabs = 0;`,
    ``,
    `function syncStealth(): void {`,
    `  tables.set("stealth", "status", { alertState, backstabs });`,
    `}`,
    ``,
    `function raiseAlert(next: "suspicious" | "compromised", x: number, y: number, reason: string): void {`,
    `  const now = seconds();`,
    `  if (next === "compromised" || alertState === "hidden") {`,
    `    alertState = next;`,
    `    announce(next === "compromised" ? \`COMPROMISED: \${reason}\` : \`SUSPICIOUS: \${reason}\`);`,
    `  }`,
    `  alertUntil = now + (next === "compromised" ? 14 : 7);`,
    `  for (const g of players.alive(GUARDS)) {`,
    `    if (g.isBot) bot.moveTo(g.id, x, y, { sprint: next === "compromised" });`,
    `  }`,
    `  syncStealth();`,
    `}`,
    ``,
    `hook("beforeSpawnFinalize", (p) => {`,
    `  const kit = p.team === INFILTRATORS ? ["knife", "usp-s", "mp5sd", "duty-flashlight"] : ["usp-s", "knife", "duty-flashlight"];`,
    `  return { kit, protection: 0 };`,
    `});`,
    ``,
    `// Silent crouched footsteps for infiltrators`,
    `hook("beforeFootstep", (p) => {`,
    `  const who = player(p.soldierId);`,
    `  if (who && who.team === INFILTRATORS && who.crouch >= 0.5) return null;`,
    `});`,
    ``,
    `// Dampen suppressed fire; alert nearby guards on loud noises`,
    `hook("beforeNoise", (p) => {`,
    `  if (p.source === "usp-s" || p.source === "mp5sd") return { reach: p.reach * 0.45, loud: p.loud * 0.5 };`,
    `  const by = player(p.by);`,
    `  if (by && by.team === INFILTRATORS && p.loud >= 0.5) {`,
    `    raiseAlert("suspicious", p.x, p.y, "Noise heard in sector");`,
    `  }`,
    `});`,
    ``,
    `let pendingBackstab: { attackerId: number; targetId: number } | null = null;`,
    ``,
    `// Lethal melee backstab takedown when striking behind the target's facing vector`,
    `hook("beforeDamage", (p) => {`,
    `  if (!MELEE_SOURCES.has(p.source) && p.damageType !== "melee") return;`,
    `  const attacker = player(p.attackerId);`,
    `  const target = player(p.targetId);`,
    `  if (!attacker || !target || !match.enemies(attacker.team, target.team)) return;`,
    `  const dx = attacker.x - target.x;`,
    `  const dy = attacker.y - target.y;`,
    `  const dist = math.hypot(dx, dy);`,
    `  if (dist < 0.001) return;`,
    `  // Negative dot product means attacker is positioned behind target's aim direction`,
    `  const facingDot = (dx / dist) * math.cos(target.aim) + (dy / dist) * math.sin(target.aim);`,
    `  if (facingDot < -0.35) {`,
    `    pendingBackstab = { attackerId: attacker.id, targetId: target.id };`,
    `    return { damage: Math.max(p.damage * 4, 250) };`,
    `  }`,
    `});`,
    ``,
    `on("hit", (e) => {`,
    `  if (!pendingBackstab || pendingBackstab.attackerId !== e.attackerId || pendingBackstab.targetId !== e.targetId) return;`,
    `  pendingBackstab = null;`,
    `  backstabs++;`,
    `  const attacker = player(e.attackerId);`,
    `  attacker?.centerPrint("SILENT TAKEDOWN");`,
    `  if (attacker) audio.play("pickup", { x: e.x, y: e.y, to: attacker.id, volume: 0.7 });`,
    `  syncStealth();`,
    `});`,
    ``,
    `// Deterministic guard patrol loop & alert decay`,
    `const patrolIndex = new Map<number, number>();`,
    `every(2.5, () => {`,
    `  if (match.state().phase !== "play") return;`,
    `  if (alertState !== "hidden" && seconds() >= alertUntil) {`,
    `    alertState = alertState === "compromised" ? "suspicious" : "hidden";`,
    `    if (alertState === "suspicious") alertUntil = seconds() + 6;`,
    `    syncStealth();`,
    `  }`,
    `  if (alertState !== "hidden") return;`,
    `  const m = world.map();`,
    `  const posts = m.placements.filter((pt) => pt.kind === "guard-post");`,
    `  const waypoints = posts.length > 0 ? posts : [{ x: m.width * 0.35, y: m.height * 0.5 }, { x: m.width * 0.65, y: m.height * 0.5 }];`,
    `  for (const g of players.alive(GUARDS)) {`,
    `    if (!g.isBot) continue;`,
    `    const idx = ((patrolIndex.get(g.id) ?? g.id) + 1) % waypoints.length;`,
    `    patrolIndex.set(g.id, idx);`,
    `    const wp = waypoints[idx]!;`,
    `    bot.setRole(g.id, "defend");`,
    `    bot.moveTo(g.id, wp.x, wp.y, { sprint: false });`,
    `  }`,
    `});`,
    ``,
    `runScoreMatch({`,
    `  title: ${JSON.stringify(ctx.title)},`,
    `  scoreLimit: 10,`,
    `  timeLimit: 360,`,
    `  intermission: 8,`,
    `  onStart: () => {`,
    `    alertState = "hidden";`,
    `    backstabs = 0;`,
    `    syncStealth();`,
    `  },`,
    `});`,
    ``,
  ].join("\n");

  return {
    template: "stealth",
    needsUiTypes: false,
    files: {
      "scrim.json": `${JSON.stringify(manifest, null, 2)}\n`,
      "scripts/game.ts": gameTs,
      "tsconfig.json": SCRIPT_TSCONFIG,
      "README.md": buildReadme(ctx, PACK_TEMPLATES[2]!),
    },
  };
}

function buildContentPack(ctx: TemplateContext): GeneratedTemplate {
  const editor = new EditorState(32, 24, `${ctx.title} Arena`);
  const mapObj = { ...editor.toJsonMap(), id: `${ctx.id}-arena`, name: `${ctx.title} Arena` };
  const mapPath = "maps/arena.scrimmap.json";

  const manifest = {
    id: ctx.id,
    title: ctx.title,
    blurb: `Custom 3D SDF weapon, custom arena map, and tuned rules ready for .scrimpack.`,
    version: "1.0.0",
    author: ctx.author,
    teams: ["raiders", "taskforce"],
    relations: "versus",
    map: ctx.map || mapPath,
    defaultHour: 19.0,
    defaultWeather: "clear",
    bots: [3, 3],
    maxPlayers: 10,
    rules: {
      infiniteAmmo: false,
      friendlyFire: false,
      respawnDelay: 2.5,
    },
    modeOptions: {
      scoreLimit: 20,
      timeLimit: 420,
      intermission: 8,
    },
    scripts: ["scripts/game.ts"],
    data: {
      attributes: "data/attributes.json",
      teams: "data/teams.json",
      items: "data/items.json",
      models: "data/models.json",
    },
    ui: {
      hud: "default",
    },
  };

  const attributesJson = {
    rules: {
      damageScale: 1.05,
    },
    player: {
      maxHp: 110,
      armour: 25,
    },
    weapons: {},
  };

  const teamsJson = [
    { index: 0, name: "Amber Vanguard", shortName: "AMB", color: "#f0a93a" },
    { index: 1, name: "Cobalt Wardens", shortName: "CBL", color: "#4da3ff" },
  ];

  const itemsJson = {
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
  };

  const modelsJson = {
    materials: {
      "gunmetal-frame": {
        color: "#1e2430",
        roughness: 0.32,
        metallic: 0.85,
        pattern: "metal",
      },
      "pulse-cyan": {
        color: "#22e6ff",
        roughness: 0.16,
        emissive: "#22e6ff",
        emissiveStrength: 3.0,
        pattern: "emissive",
      },
    },
    models: {
      "pulse-carbine": {
        kind: "item",
        scale: 1.05,
        parts: [
          { shape: "box", pos: [-0.18, 0, 0.035], size: [0.16, 0.044, 0.07], round: 0.006, material: "gunmetal-frame" },
          { shape: "box", pos: [0.04, 0, 0.05], size: [0.28, 0.044, 0.062], round: 0.006, material: "gunmetal-frame" },
          { shape: "capsule", pos: [0.24, 0, 0.052], size: [0.24, 0.016, 0.016], material: "pulse-cyan", anim: "pulse" },
          { shape: "ring", pos: [0.18, 0, 0.052], size: [0.05, 0.008, 0.008], rot: [0, 90, 0], material: "pulse-cyan", anim: "spin" },
        ],
      },
    },
  };

  const gameTs = [
    `/**`,
    ` * ${ctx.title} — Custom 3D Content Pack ("scrim" v1.19 + "scrim/std").`,
    ` * Issues the custom 3D SDF "pulse-carbine" from data/items.json + data/models.json.`,
    ` */`,
    `import { after, hook, match, player, players, rules } from "scrim";`,
    `import { runScoreMatch } from "scrim/std";`,
    ``,
    `rules.set("infiniteAmmo", false);`,
    `match.setHud("default");`,
    ``,
    `hook("beforeSpawnFinalize", () => ({`,
    `  kit: ["pulse-carbine", "usp-s", "knife", "smoke"],`,
    `}));`,
    ``,
    `after(0.25, () => {`,
    `  for (const p of players.alive()) {`,
    `    if (!p.has("pulse-carbine")) p.give("pulse-carbine");`,
    `  }`,
    `});`,
    ``,
    `runScoreMatch({`,
    `  title: ${JSON.stringify(ctx.title)},`,
    `  scoreLimit: 20,`,
    `  timeLimit: 420,`,
    `  intermission: 8,`,
    `});`,
    ``,
  ].join("\n");

  const files: Record<string, string> = {
    "scrim.json": `${JSON.stringify(manifest, null, 2)}\n`,
    "scripts/game.ts": gameTs,
    "data/attributes.json": `${JSON.stringify(attributesJson, null, 2)}\n`,
    "data/teams.json": `${JSON.stringify(teamsJson, null, 2)}\n`,
    "data/items.json": `${JSON.stringify(itemsJson, null, 2)}\n`,
    "data/models.json": `${JSON.stringify(modelsJson, null, 2)}\n`,
    "tsconfig.json": SCRIPT_TSCONFIG,
    "README.md": buildReadme(ctx, PACK_TEMPLATES[3]!),
  };
  if (!ctx.map || ctx.map === mapPath) {
    files[mapPath] = `${JSON.stringify(mapObj, null, 2)}\n`;
  }

  return {
    template: "content-pack",
    needsUiTypes: false,
    files,
  };
}

/** Generate all starter files for a curated template. */
export function generateTemplateFiles(template: PackTemplateId, ctx: TemplateContext): GeneratedTemplate {
  switch (template) {
    case "minimal":
      return buildMinimal(ctx);
    case "surface-hud":
      return buildSurfaceHud(ctx);
    case "stealth":
      return buildStealth(ctx);
    case "content-pack":
      return buildContentPack(ctx);
  }
}
