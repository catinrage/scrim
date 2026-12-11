#!/usr/bin/env bun
/**
 * Scrim Custom Game Package Scaffolding CLI (`bun run pack:new`).
 *
 * Zero-dependency Bun CLI that scaffolds a ready-to-run Scrim custom game package from
 * curated templates (`minimal`, `surface-hud`, `stealth`, `content-pack`), with optional
 * `--validate <dir>` delegation to `tools/check-pack.ts`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { defaultPackageId } from "../src/packages/manifest";
import { checkPackageDir, formatCheckReport } from "./check-pack";
import {
  generateTemplateFiles,
  isPackTemplateId,
  PACK_TEMPLATES,
  TEMPLATE_NAMES,
  type PackTemplateId,
} from "./pack-templates";

export { TEMPLATE_NAMES, type PackTemplateId };

const REPO_ROOT = resolve(import.meta.dir, "..");
const SCRIM_DTS_PATH = join(REPO_ROOT, "types", "scrim.d.ts");
const SCRIM_UI_DTS_PATH = join(REPO_ROOT, "types", "scrim-ui.d.ts");

export interface ScaffoldOptions {
  /** Package name or folder id (slugified automatically into `scrim.json` `id`). */
  readonly name: string;
  /** Starter template id (default `"minimal"`). */
  readonly template?: PackTemplateId;
  /** Parent directory where `<id>/` is created (default `addons/`). */
  readonly parentDir?: string;
  /** Explicit target directory override (if provided, writes directly into `outDir`). */
  readonly outDir?: string;
  /** Human-readable display title (default derived from `name`). */
  readonly title?: string;
  /** Package author (default `"Creator"`). */
  readonly author?: string;
  /** Optional map override (built-in map id or `maps/*.scrimmap.json`). */
  readonly map?: string;
  /** Overwrite an existing directory when true (default false). */
  readonly force?: boolean;
  /** Copy `types/scrim.d.ts` (and `scrim-ui.d.ts` for UI packs) for standalone IntelliSense (default true). */
  readonly includeTypes?: boolean;
}

export interface ScaffoldResult {
  readonly id: string;
  readonly title: string;
  readonly template: PackTemplateId;
  readonly dir: string;
  readonly files: readonly string[];
}

export type ParsedCreateCli =
  | { readonly action: "help" }
  | { readonly action: "list" }
  | { readonly action: "validate"; readonly target: string; readonly json: boolean }
  | { readonly action: "create"; readonly options: ScaffoldOptions }
  | { readonly action: "error"; readonly message: string };

function titleFromSlug(raw: string): string {
  const words = raw
    .trim()
    .replace(/[_-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "My Custom Game";
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/** Scaffold a complete Scrim custom game package on disk. */
export function scaffoldPackage(options: ScaffoldOptions): ScaffoldResult {
  const template: PackTemplateId = options.template ?? "minimal";
  if (!isPackTemplateId(template)) {
    throw new Error(`Unknown template "${String(template)}". Available: ${TEMPLATE_NAMES.join(", ")}`);
  }
  const id = defaultPackageId(options.name);
  const title = (options.title?.trim() || titleFromSlug(options.name)).slice(0, 48);
  const author = (options.author?.trim() || "Creator").slice(0, 48);
  const targetDir = options.outDir
    ? resolve(options.outDir)
    : resolve(options.parentDir ?? join(REPO_ROOT, "addons"), id);

  if (existsSync(targetDir) && !options.force) {
    throw new Error(`Target directory already exists: "${targetDir}". Pass --force to overwrite.`);
  }

  const generated = generateTemplateFiles(template, {
    id,
    title,
    author,
    ...(options.map ? { map: options.map } : {}),
  });

  const written: string[] = [];
  mkdirSync(targetDir, { recursive: true });
  for (const [relPath, content] of Object.entries(generated.files)) {
    const abs = join(targetDir, relPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
    written.push(relPath);
  }

  if (options.includeTypes !== false) {
    if (existsSync(SCRIM_DTS_PATH)) {
      writeFileSync(join(targetDir, "scrim.d.ts"), readFileSync(SCRIM_DTS_PATH, "utf8"), "utf8");
      written.push("scrim.d.ts");
    }
    if (generated.needsUiTypes && existsSync(SCRIM_UI_DTS_PATH)) {
      writeFileSync(join(targetDir, "scrim-ui.d.ts"), readFileSync(SCRIM_UI_DTS_PATH, "utf8"), "utf8");
      written.push("scrim-ui.d.ts");
    }
  }

  written.sort();
  return { id, title, template, dir: targetDir, files: written };
}

/** Parse CLI arguments for `tools/create-pack.ts`. */
export function parseCreateArgs(argv: readonly string[]): ParsedCreateCli {
  if (argv.length === 0 || argv.includes("-h") || argv.includes("--help")) {
    return { action: "help" };
  }
  if (argv.includes("--list") || argv.includes("-l")) {
    return { action: "list" };
  }

  let validateTarget: string | null = null;
  let json = false;
  let name: string | undefined;
  let template: PackTemplateId = "minimal";
  let parentDir: string | undefined;
  let outDir: string | undefined;
  let title: string | undefined;
  let author: string | undefined;
  let map: string | undefined;
  let force = false;
  let includeTypes = true;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const takeVal = (flag: string): string | null => {
      if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
      if (arg === flag && i + 1 < argv.length) return argv[++i]!;
      return null;
    };

    if (arg === "--validate") {
      validateTarget = argv[++i] ?? "";
      continue;
    }
    if (arg.startsWith("--validate=")) {
      validateTarget = arg.slice("--validate=".length);
      continue;
    }
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--force" || arg === "-f") {
      force = true;
      continue;
    }
    if (arg === "--no-types") {
      includeTypes = false;
      continue;
    }

    const tVal = takeVal("--template") ?? takeVal("-t");
    if (tVal !== null) {
      if (!isPackTemplateId(tVal)) {
        return { action: "error", message: `Unknown template "${tVal}". Choose one of: ${TEMPLATE_NAMES.join(", ")}` };
      }
      template = tVal;
      continue;
    }
    const dirVal = takeVal("--dir") ?? takeVal("-d");
    if (dirVal !== null) {
      parentDir = dirVal;
      continue;
    }
    const outVal = takeVal("--out") ?? takeVal("-o");
    if (outVal !== null) {
      outDir = outVal;
      continue;
    }
    const titleVal = takeVal("--title");
    if (titleVal !== null) {
      title = titleVal;
      continue;
    }
    const authorVal = takeVal("--author");
    if (authorVal !== null) {
      author = authorVal;
      continue;
    }
    const mapVal = takeVal("--map");
    if (mapVal !== null) {
      map = mapVal;
      continue;
    }
    if (arg.startsWith("-")) {
      return { action: "error", message: `Unknown option "${arg}". Run with --help to see options.` };
    }
    if (!name) {
      name = arg;
    } else {
      return { action: "error", message: `Unexpected extra argument "${arg}".` };
    }
  }

  if (validateTarget !== null) {
    if (!validateTarget) return { action: "error", message: "Missing package directory after --validate." };
    return { action: "validate", target: validateTarget, json };
  }
  if (!name) {
    return { action: "error", message: "Missing package name. Example: bun run pack:new neon-arena --template=surface-hud" };
  }
  return {
    action: "create",
    options: {
      name,
      template,
      ...(parentDir ? { parentDir } : {}),
      ...(outDir ? { outDir } : {}),
      ...(title ? { title } : {}),
      ...(author ? { author } : {}),
      ...(map ? { map } : {}),
      force,
      includeTypes,
    },
  };
}

function formatHelp(): string {
  return [
    "Scrim Creator Pack CLI — scaffold and validate custom game packages",
    "",
    "Usage:",
    "  bun run pack:new <name> [options]",
    "  bun run pack:new --list",
    "  bun run pack:new --validate <dir> [--json]",
    "",
    "Options:",
    "  -t, --template <id>   minimal (default) | surface-hud | stealth | content-pack",
    "  -d, --dir <path>      Parent folder for <id>/ (default: addons/)",
    "  -o, --out <path>      Write directly into this exact folder",
    "      --title <text>    Display title in scrim.json",
    "      --author <text>   Author name in scrim.json",
    "      --map <id>        Built-in map id (e.g. dust-yard, depot, harbor)",
    "  -f, --force           Overwrite an existing target directory",
    "      --no-types        Skip copying scrim.d.ts / scrim-ui.d.ts into the package",
    "",
    "Examples:",
    "  bun run pack:new shadow-hunt --template=stealth --author=\"Ada\"",
    "  bun run pack:new cyber-hud --template=surface-hud",
    "  bun run pack:check addons/shadow-hunt",
  ].join("\n");
}

function formatTemplateList(): string {
  const lines = ["Available Scrim starter templates:", ""];
  for (const t of PACK_TEMPLATES) {
    lines.push(`  ${t.id.padEnd(14)} ${t.name}`);
    lines.push(`  ${" ".repeat(14)} ${t.summary}`);
    lines.push(`  ${" ".repeat(14)} default map: ${t.defaultMap}${t.hasUi ? " · includes Scrim Surface UI" : ""}`);
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

async function main(): Promise<void> {
  const parsed = parseCreateArgs(process.argv.slice(2));
  if (parsed.action === "help") {
    process.stdout.write(`${formatHelp()}\n`);
    process.exit(0);
  }
  if (parsed.action === "list") {
    process.stdout.write(`${formatTemplateList()}\n`);
    process.exit(0);
  }
  if (parsed.action === "error") {
    process.stderr.write(`Error: ${parsed.message}\n\n${formatHelp()}\n`);
    process.exit(1);
  }
  if (parsed.action === "validate") {
    const report = await checkPackageDir(parsed.target);
    process.stdout.write(parsed.json ? `${JSON.stringify(report, null, 2)}\n` : `${formatCheckReport(report)}\n`);
    process.exit(report.ok ? 0 : 1);
  }

  try {
    const res = scaffoldPackage(parsed.options);
    process.stdout.write(
      [
        `Created Scrim custom game "${res.title}" (${res.id}) using template "${res.template}"`,
        `  folder: ${res.dir}`,
        `  files:  ${res.files.join(", ")}`,
        "",
        "Next steps:",
        `  bun run pack:check ${res.dir}`,
        `  bun run server --port=4477 --addon=${res.dir}`,
      ].join("\n") + "\n",
    );
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}

if (import.meta.main) {
  void main();
}
