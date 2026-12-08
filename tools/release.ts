/**
 * 4-segment Version Rulebook & Keep-a-Changelog release helper (`tools/release.ts`; docs/VERSIONING.md):
 *
 * Canonical format: `MAJOR.MINOR.PATCH.HOTFIX[-prerelease]` (git tag `vA.B.C.D[-prerelease]`).
 * Legacy 3-segment versions (`A.B.C`) are accepted on input as `A.B.C.0` for comparison and history,
 * while every new release bump emits a canonical 4-segment version and enforces monotonic +1 transitions.
 *
 *  - `bun tools/release.ts notes <version>` — print the CHANGELOG.md section for <version> (empty exit 0 if absent;
 *    used by `.github/workflows/release.yml` when publishing a GitHub Release).
 *  - `bun tools/release.ts bump <hotfix|patch|minor|major|pre|A.B.C.D[-pre]> [--pre-id=rc] [--dry-run] [--force] [--allow-added]`
 *    — validate the next version against docs/VERSIONING.md, update `package.json`, promote `## [Unreleased]` in
 *    `CHANGELOG.md`, and print the git commands to refresh media, commit, tag, and push.
 */
import { resolve } from "node:path";

export const DEFAULT_REPO_URL = "https://github.com/catinrage/scrim";

export interface Semver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly hotfix: number;
  readonly parts: 3 | 4;
  readonly prerelease: readonly (string | number)[];
}

export type BumpKind = "hotfix" | "patch" | "minor" | "major" | "pre";

const VERSION_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const PRE_ID_RE = /^[0-9A-Za-z-]+$/;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const REF_LINK_RE = /^\[[^\]]+\]:\s+https?:\/\//;

/** Parse a 4-segment `A.B.C.D[-pre]` version (or legacy 3-segment `A.B.C[-pre]` as `hotfix = 0`). */
export function parseSemver(v: string): Semver {
  const m = VERSION_RE.exec(v.trim());
  if (!m) throw new Error(`Invalid version: "${v}" (expected MAJOR.MINOR.PATCH.HOTFIX[-prerelease])`);
  const prerelease: (string | number)[] = [];
  if (m[5] !== undefined) {
    for (const part of m[5].split(".")) {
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
  const hasHotfix = m[4] !== undefined;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    hotfix: hasHotfix ? Number(m[4]) : 0,
    parts: hasHotfix ? 4 : 3,
    prerelease,
  };
}

/** Format a parsed version as canonical 4-segment `MAJOR.MINOR.PATCH.HOTFIX[-prerelease]`. */
export function formatSemver(s: Semver): string {
  const core = `${s.major}.${s.minor}.${s.patch}.${s.hotfix}`;
  return s.prerelease.length > 0 ? `${core}-${s.prerelease.join(".")}` : core;
}

/** Compare two parsed versions (`-1`: a < b, `0`: equal, `1`: a > b). Legacy `A.B.C` equals `A.B.C.0`. */
export function compareSemver(a: Semver, b: Semver): -1 | 0 | 1 {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  if (a.hotfix !== b.hotfix) return a.hotfix < b.hotfix ? -1 : 1;
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i++) {
    const ai = a.prerelease[i];
    const bi = b.prerelease[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    if (typeof ai === "number" && typeof bi === "number") {
      if (ai !== bi) return ai < bi ? -1 : 1;
    } else if (typeof ai === "number") {
      return -1;
    } else if (typeof bi === "number") {
      return 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }
  return 0;
}

/** Whether a valid version carries a pre-release suffix (e.g. `0.4.1.2-rc.1`). */
export function isPrerelease(v: string): boolean {
  return parseSemver(v).prerelease.length > 0;
}

/** Compute the next 4-segment version from `current` given a bump kind or an explicit 4-segment target version. */
export function bumpSemver(current: string, bump: BumpKind | string, preId = "rc"): string {
  const cur = parseSemver(current);
  if (!PRE_ID_RE.test(preId) || /^0\d+$/.test(preId)) {
    throw new Error(`Invalid pre-release identifier: "${preId}"`);
  }
  if (bump === "major") {
    const major = cur.minor === 0 && cur.patch === 0 && cur.hotfix === 0 && cur.prerelease.length > 0 ? cur.major : cur.major + 1;
    return formatSemver({ major, minor: 0, patch: 0, hotfix: 0, parts: 4, prerelease: [] });
  }
  if (bump === "minor") {
    const minor = cur.patch === 0 && cur.hotfix === 0 && cur.prerelease.length > 0 ? cur.minor : cur.minor + 1;
    return formatSemver({ major: cur.major, minor, patch: 0, hotfix: 0, parts: 4, prerelease: [] });
  }
  if (bump === "patch") {
    const patch = cur.hotfix === 0 && cur.prerelease.length > 0 ? cur.patch : cur.patch + 1;
    return formatSemver({ major: cur.major, minor: cur.minor, patch, hotfix: 0, parts: 4, prerelease: [] });
  }
  if (bump === "hotfix") {
    const hotfix = cur.prerelease.length > 0 ? cur.hotfix : cur.hotfix + 1;
    return formatSemver({ major: cur.major, minor: cur.minor, patch: cur.patch, hotfix, parts: 4, prerelease: [] });
  }
  if (bump === "pre") {
    if (cur.prerelease.length > 0) {
      if (cur.prerelease[0] === preId) {
        const nextPre = [...cur.prerelease];
        const last = nextPre[nextPre.length - 1];
        if (typeof last === "number") nextPre[nextPre.length - 1] = last + 1;
        else nextPre.push(1);
        return formatSemver({ ...cur, parts: 4, prerelease: nextPre });
      }
      return formatSemver({ ...cur, parts: 4, prerelease: [preId, 1] });
    }
    return formatSemver({ major: cur.major, minor: cur.minor, patch: cur.patch, hotfix: cur.hotfix + 1, parts: 4, prerelease: [preId, 1] });
  }
  const explicit = parseSemver(bump);
  if (explicit.parts !== 4) {
    throw new Error(`Explicit target version "${bump}" must use 4 segments (MAJOR.MINOR.PATCH.HOTFIX[-prerelease]) per docs/VERSIONING.md`);
  }
  return formatSemver(explicit);
}

/** Classify which segment changed between `current` and `next`, validating monotonic +1 transitions and hotfix rules (docs/VERSIONING.md). */
export function validateVersionTransition(
  current: string,
  next: string,
  opts: { readonly changelogBody?: string; readonly force?: boolean; readonly allowAdded?: boolean } = {},
): BumpKind {
  const cur = parseSemver(current);
  const nxt = parseSemver(next);
  if (nxt.parts !== 4) {
    throw new Error(`Target version "${next}" must use 4 segments (MAJOR.MINOR.PATCH.HOTFIX[-prerelease]) per docs/VERSIONING.md`);
  }
  if (compareSemver(nxt, cur) <= 0) {
    throw new Error(`Target version ${next} must be strictly newer than current version ${current}`);
  }

  let kind: BumpKind;
  if (nxt.major !== cur.major) {
    kind = "major";
    if (!opts.force && (nxt.major !== cur.major + 1 || nxt.minor !== 0 || nxt.patch !== 0 || nxt.hotfix !== 0)) {
      throw new Error(`Invalid major jump ${current} -> ${next}: expected ${cur.major + 1}.0.0.0 (pass --force to override)`);
    }
  } else if (nxt.minor !== cur.minor) {
    kind = "minor";
    if (!opts.force && (nxt.minor !== cur.minor + 1 || nxt.patch !== 0 || nxt.hotfix !== 0)) {
      throw new Error(`Invalid minor jump ${current} -> ${next}: expected ${cur.major}.${cur.minor + 1}.0.0 (pass --force to override)`);
    }
  } else if (nxt.patch !== cur.patch) {
    kind = "patch";
    if (!opts.force && (nxt.patch !== cur.patch + 1 || nxt.hotfix !== 0)) {
      throw new Error(`Invalid patch jump ${current} -> ${next}: expected ${cur.major}.${cur.minor}.${cur.patch + 1}.0 (pass --force to override)`);
    }
  } else if (nxt.hotfix !== cur.hotfix) {
    kind = nxt.prerelease.length > 0 ? "pre" : "hotfix";
    if (!opts.force && nxt.hotfix !== cur.hotfix + 1) {
      throw new Error(`Invalid hotfix jump ${current} -> ${next}: expected ${cur.major}.${cur.minor}.${cur.patch}.${cur.hotfix + 1} (pass --force to override)`);
    }
  } else {
    kind = nxt.prerelease.length > 0 ? "pre" : "hotfix";
  }

  if (kind === "hotfix" && !opts.allowAdded && opts.changelogBody && /^###\s+Added\b/m.test(opts.changelogBody)) {
    throw new Error(
      `Hotfix bump (${current} -> ${next}) contains a '### Added' section in CHANGELOG.md. Per docs/VERSIONING.md, use 'patch' for new features (or pass --allow-added).`,
    );
  }
  return kind;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Extract the body under `## [Unreleased]` in a Keep-a-Changelog document. */
export function extractUnreleasedBody(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const unreleasedIdx = lines.findIndex((line) => /^## \[Unreleased\]\s*$/.test(line));
  if (unreleasedIdx < 0) throw new Error("CHANGELOG.md is missing an '## [Unreleased]' heading");
  let sectionEnd = lines.length;
  for (let i = unreleasedIdx + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith("## [") || REF_LINK_RE.test(line)) {
      sectionEnd = i;
      break;
    }
  }
  return lines.slice(unreleasedIdx + 1, sectionEnd).join("\n").trim();
}

/** Move `## [Unreleased]` entries into `## [<version>] - <date>`, reset `[Unreleased]`, and update compare links. */
export function promoteChangelog(markdown: string, version: string, date: string, repoUrl = DEFAULT_REPO_URL): string {
  const parsed = parseSemver(version);
  if (parsed.parts !== 4) {
    throw new Error(`Version "${version}" must use 4 segments (MAJOR.MINOR.PATCH.HOTFIX[-prerelease]) per docs/VERSIONING.md`);
  }
  const ver = formatSemver(parsed);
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
    "Usage (see docs/VERSIONING.md):\n" +
      "  bun tools/release.ts notes <version>\n" +
      "  bun tools/release.ts bump <hotfix|patch|minor|major|pre|A.B.C.D[-pre]> [--pre-id=rc] [--dry-run] [--force] [--allow-added]",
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
    let force = false;
    let allowAdded = false;
    for (const flag of rest) {
      if (flag === "--dry-run") dryRun = true;
      else if (flag === "--force") force = true;
      else if (flag === "--allow-added") allowAdded = true;
      else if (flag.startsWith("--pre-id=")) preId = flag.slice("--pre-id=".length);
      else throw new Error(`Unknown option: ${flag}`);
    }
    const pkgPath = `${root}/package.json`;
    const changelogPath = `${root}/CHANGELOG.md`;
    const pkg = (await Bun.file(pkgPath).json()) as Record<string, unknown>;
    const current = typeof pkg.version === "string" ? pkg.version : "";
    if (!current) throw new Error("package.json has no version string");

    const next = bumpSemver(current, arg, preId);
    const changelogRaw = await Bun.file(changelogPath).text();
    const unreleasedBody = extractUnreleasedBody(changelogRaw);
    const kind = validateVersionTransition(current, next, { changelogBody: unreleasedBody, force, allowAdded });

    const date = new Date().toISOString().slice(0, 10);
    const nextChangelog = promoteChangelog(changelogRaw, next, date);
    const nextPkg = `${JSON.stringify({ ...pkg, version: next }, null, 2)}\n`;

    if (!dryRun) {
      await Bun.write(pkgPath, nextPkg);
      await Bun.write(changelogPath, nextChangelog);
    }

    const tag = `v${next}`;
    console.log(`${dryRun ? "[dry-run] " : ""}Release ${current} -> ${next} (${kind}, ${isPrerelease(next) ? "pre-release" : "stable"}, ${date})`);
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
