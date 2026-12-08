/**
 * SemVer & Keep-a-Changelog release helper (`tools/release.ts`):
 *
 *  - `bun tools/release.ts notes <version>` — print the CHANGELOG.md section for <version> (empty exit 0 if absent;
 *    used by `.github/workflows/release.yml` when publishing a GitHub Release).
 *  - `bun tools/release.ts bump <patch|minor|major|pre|X.Y.Z[-pre]> [--pre-id=rc] [--dry-run]` — validate the next
 *    SemVer version, update `package.json`, promote `## [Unreleased]` in `CHANGELOG.md`, and print the git commands
 *    to commit, tag, and push (never runs git commands automatically).
 */
import { resolve } from "node:path";

export const DEFAULT_REPO_URL = "https://github.com/catinrage/scrim";

export interface Semver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: readonly (string | number)[];
}

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const PRE_ID_RE = /^[0-9A-Za-z-]+$/;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const REF_LINK_RE = /^\[[^\]]+\]:\s+https?:\/\//;

/** Parse a strict SemVer 2.0.0 version (without a leading `v`). */
export function parseSemver(v: string): Semver {
  const m = SEMVER_RE.exec(v.trim());
  if (!m) throw new Error(`Invalid SemVer version: "${v}"`);
  const prerelease: (string | number)[] = [];
  if (m[4] !== undefined) {
    for (const part of m[4].split(".")) {
      if (/^\d+$/.test(part)) {
        if (part.length > 1 && part.startsWith("0")) {
          throw new Error(`Invalid numeric prerelease identifier "${part}" in "${v}"`);
        }
        prerelease.push(Number(part));
      } else {
        prerelease.push(part);
      }
    }
  }
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), prerelease };
}

/** Format a parsed SemVer back to its canonical string. */
export function formatSemver(s: Semver): string {
  const core = `${s.major}.${s.minor}.${s.patch}`;
  return s.prerelease.length > 0 ? `${core}-${s.prerelease.join(".")}` : core;
}

/** Whether a valid SemVer string carries a pre-release suffix (e.g. `0.2.0-rc.1`). */
export function isPrerelease(v: string): boolean {
  return parseSemver(v).prerelease.length > 0;
}

/** Compute the next SemVer version from `current` given a bump kind or an explicit target version. */
export function bumpSemver(current: string, bump: "patch" | "minor" | "major" | "pre" | string, preId = "rc"): string {
  const cur = parseSemver(current);
  if (!PRE_ID_RE.test(preId) || /^0\d+$/.test(preId)) {
    throw new Error(`Invalid pre-release identifier: "${preId}"`);
  }
  if (bump === "major") {
    const major = cur.minor === 0 && cur.patch === 0 && cur.prerelease.length > 0 ? cur.major : cur.major + 1;
    return formatSemver({ major, minor: 0, patch: 0, prerelease: [] });
  }
  if (bump === "minor") {
    const minor = cur.patch === 0 && cur.prerelease.length > 0 ? cur.minor : cur.minor + 1;
    return formatSemver({ major: cur.major, minor, patch: 0, prerelease: [] });
  }
  if (bump === "patch") {
    const patch = cur.prerelease.length > 0 ? cur.patch : cur.patch + 1;
    return formatSemver({ major: cur.major, minor: cur.minor, patch, prerelease: [] });
  }
  if (bump === "pre") {
    if (cur.prerelease.length > 0) {
      if (cur.prerelease[0] === preId) {
        const nextPre = [...cur.prerelease];
        const last = nextPre[nextPre.length - 1];
        if (typeof last === "number") nextPre[nextPre.length - 1] = last + 1;
        else nextPre.push(1);
        return formatSemver({ major: cur.major, minor: cur.minor, patch: cur.patch, prerelease: nextPre });
      }
      return formatSemver({ major: cur.major, minor: cur.minor, patch: cur.patch, prerelease: [preId, 1] });
    }
    return formatSemver({ major: cur.major, minor: cur.minor, patch: cur.patch + 1, prerelease: [preId, 1] });
  }
  return formatSemver(parseSemver(bump));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Move `## [Unreleased]` entries into `## [<version>] - <date>`, reset `[Unreleased]`, and update compare links. */
export function promoteChangelog(markdown: string, version: string, date: string, repoUrl = DEFAULT_REPO_URL): string {
  const ver = formatSemver(parseSemver(version));
  if (!DATE_RE.test(date)) throw new Error(`Invalid release date "${date}" (expected YYYY-MM-DD)`);
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const unreleasedIdx = lines.findIndex((line) => /^## \[Unreleased\]\s*$/.test(line));
  if (unreleasedIdx < 0) throw new Error("CHANGELOG.md is missing an '## [Unreleased]' heading");

  const dupRe = new RegExp(`^## \\[${escapeRegExp(ver)}\\](?:\\s|$)`);
  if (lines.some((line) => dupRe.test(line))) {
    throw new Error(`CHANGELOG.md already contains a section for version ${ver}`);
  }

  let sectionEnd = lines.length;
  for (let i = unreleasedIdx + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith("## [") || REF_LINK_RE.test(line)) {
      sectionEnd = i;
      break;
    }
  }

  const body = lines.slice(unreleasedIdx + 1, sectionEnd).join("\n").trim();
  if (!body) throw new Error("No entries under '## [Unreleased]' to promote");

  const nextHeading = sectionEnd < lines.length ? lines[sectionEnd]! : "";
  const prevMatch = /^## \[([^\]]+)\]/.exec(nextHeading);
  const prevVersion = prevMatch ? prevMatch[1]! : null;

  const promoted = ["## [Unreleased]", "", `## [${ver}] - ${date}`, "", ...body.split("\n"), ""];
  const updated = [...lines.slice(0, unreleasedIdx), ...promoted, ...lines.slice(sectionEnd)];

  const repo = repoUrl.replace(/\/+$/, "");
  const unreleasedLink = `[Unreleased]: ${repo}/compare/v${ver}...HEAD`;
  const versionLink = prevVersion
    ? `[${ver}]: ${repo}/compare/v${prevVersion}...v${ver}`
    : `[${ver}]: ${repo}/releases/tag/v${ver}`;

  const linkIdx = updated.findIndex((line) => /^\[Unreleased\]:\s+/.test(line));
  if (linkIdx >= 0) {
    updated[linkIdx] = unreleasedLink;
    const versionLinkPrefix = `[${ver}]:`;
    const filtered = updated.filter((line, idx) => idx <= linkIdx || !line.startsWith(versionLinkPrefix));
    filtered.splice(linkIdx + 1, 0, versionLink);
    return `${filtered.join("\n").replace(/\n+$/, "")}\n`;
  }

  const firstRefIdx = updated.findIndex((line) => REF_LINK_RE.test(line));
  if (firstRefIdx >= 0) {
    updated.splice(firstRefIdx, 0, unreleasedLink, versionLink);
    return `${updated.join("\n").replace(/\n+$/, "")}\n`;
  }

  const trimmed = updated.join("\n").replace(/\n+$/, "");
  return `${trimmed}\n\n${unreleasedLink}\n${versionLink}\n`;
}

/** Extract the body of `## [<version>]` from a Keep-a-Changelog markdown document (empty string if absent). */
export function extractReleaseNotes(markdown: string, version: string): string {
  const clean = version.trim().replace(/^v/, "");
  if (!clean) return "";
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const headingRe = new RegExp(`^## \\[${escapeRegExp(clean)}\\](?:\\s|$)`);
  const start = lines.findIndex((line) => headingRe.test(line));
  if (start < 0) return "";

  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith("## [") || REF_LINK_RE.test(line)) {
      end = i;
      break;
    }
  }
  return lines.slice(start + 1, end).join("\n").trim();
}

function usage(): never {
  console.error(
    "Usage:\n" +
      "  bun tools/release.ts notes <version>\n" +
      "  bun tools/release.ts bump <patch|minor|major|pre|X.Y.Z[-pre]> [--pre-id=rc] [--dry-run]",
  );
  process.exit(1);
}

async function main(argv: readonly string[]): Promise<void> {
  const root = resolve(import.meta.dir, "..");
  const [cmd, arg, ...rest] = argv;
  if (cmd === "notes") {
    if (!arg) usage();
    const changelog = await Bun.file(`${root}/CHANGELOG.md`).text();
    const notes = extractReleaseNotes(changelog, arg);
    if (notes) process.stdout.write(`${notes}\n`);
    return;
  }
  if (cmd === "bump") {
    if (!arg) usage();
    let preId = "rc";
    let dryRun = false;
    for (const flag of rest) {
      if (flag === "--dry-run") dryRun = true;
      else if (flag.startsWith("--pre-id=")) preId = flag.slice("--pre-id=".length);
      else throw new Error(`Unknown option: ${flag}`);
    }
    const pkgPath = `${root}/package.json`;
    const changelogPath = `${root}/CHANGELOG.md`;
    const pkg = (await Bun.file(pkgPath).json()) as Record<string, unknown>;
    const current = typeof pkg.version === "string" ? pkg.version : "";
    if (!current) throw new Error("package.json has no version string");

    const next = bumpSemver(current, arg, preId);
    if (next === current) throw new Error(`Target version ${next} matches current package.json version`);

    const date = new Date().toISOString().slice(0, 10);
    const nextChangelog = promoteChangelog(await Bun.file(changelogPath).text(), next, date);
    const nextPkg = `${JSON.stringify({ ...pkg, version: next }, null, 2)}\n`;

    if (!dryRun) {
      await Bun.write(pkgPath, nextPkg);
      await Bun.write(changelogPath, nextChangelog);
    }

    const tag = `v${next}`;
    console.log(`${dryRun ? "[dry-run] " : ""}Release ${current} -> ${next} (${isPrerelease(next) ? "pre-release" : "stable"}, ${date})`);
    console.log("\nNext steps:");
    console.log("  bun run media:menu   # refresh docs/media/main-menu.png for the new version");
    console.log("  git add package.json CHANGELOG.md docs/media/main-menu.png");
    console.log(`  git commit -m "chore(release): ${tag}"`);
    console.log(`  git tag -a ${tag} -m "Scrim ${tag}"`);
    console.log("  git push origin main --follow-tags");
    return;
  }
  usage();
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
