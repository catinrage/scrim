import { describe, expect, test } from "bun:test";
import {
  bumpSemver,
  compareSemver,
  DEFAULT_REPO_URL,
  extractReleaseNotes,
  formatSemver,
  isPrerelease,
  parseSemver,
  promoteChangelog,
  validateVersionTransition,
} from "../tools/release";

const SAMPLE_CHANGELOG = `# Changelog

All notable changes to Scrim are documented in this file.

## [Unreleased]

### Security

- Hardened UDP handshake validation.

### Added

- Added release automation.

## [0.1.0] - 2026-10-02

### Added

- Initial Scrim foundation.
- Dedicated server and Electron desktop client.

[Unreleased]: ${DEFAULT_REPO_URL}/compare/v0.1.0...HEAD
[0.1.0]: ${DEFAULT_REPO_URL}/releases/tag/v0.1.0
`;

describe("release helper & 4-segment versioning rulebook (tools/release.ts)", () => {
  test("parses and formats 4-segment (and legacy 3-segment) versions and rejects malformed ones", () => {
    expect(parseSemver("0.4.1.1")).toEqual({ major: 0, minor: 4, patch: 1, hotfix: 1, parts: 4, prerelease: [] });
    expect(parseSemver("0.1.0")).toEqual({ major: 0, minor: 1, patch: 0, hotfix: 0, parts: 3, prerelease: [] });
    expect(parseSemver("1.2.3.4-rc.1")).toEqual({ major: 1, minor: 2, patch: 3, hotfix: 4, parts: 4, prerelease: ["rc", 1] });
    expect(parseSemver("2.0.0.0-alpha.0.beta-2")).toEqual({ major: 2, minor: 0, patch: 0, hotfix: 0, parts: 4, prerelease: ["alpha", 0, "beta-2"] });
    expect(formatSemver(parseSemver("0.2.0.0-rc.1"))).toBe("0.2.0.0-rc.1");
    expect(formatSemver(parseSemver("1.0.0"))).toBe("1.0.0.0");

    expect(compareSemver(parseSemver("0.4.1"), parseSemver("0.4.1.0"))).toBe(0);
    expect(compareSemver(parseSemver("0.4.1.1"), parseSemver("0.4.1"))).toBe(1);
    expect(compareSemver(parseSemver("0.4.1.1"), parseSemver("0.4.2.0"))).toBe(-1);

    for (const bad of ["", "v1.0.0.0", "1.2", "1.2.3.4.5", "01.0.0.0", "1.02.0.0", "1.2.03.0", "1.2.3.04", "1.2.3.4-", "1.2.3.4-rc.01", "1.2.3.4-rc..1", "1.2.3.4+meta"]) {
      expect(() => parseSemver(bad)).toThrow();
    }
  });

  test("detects pre-release versions accurately", () => {
    expect(isPrerelease("0.4.1.2-rc.1")).toBe(true);
    expect(isPrerelease("0.4.1.2-alpha")).toBe(true);
    expect(isPrerelease("0.4.1.2")).toBe(false);
    expect(isPrerelease("1.0.0.0")).toBe(false);
  });

  test("bumps hotfix, patch, minor, major, pre-release, and explicit 4-segment versions", () => {
    expect(bumpSemver("0.4.1", "hotfix")).toBe("0.4.1.1");
    expect(bumpSemver("0.4.1.1", "hotfix")).toBe("0.4.1.2");
    expect(bumpSemver("0.4.1.2", "patch")).toBe("0.4.2.0");
    expect(bumpSemver("0.4.2.0", "minor")).toBe("0.5.0.0");
    expect(bumpSemver("0.5.0.0", "major")).toBe("1.0.0.0");

    // Pre-release progression and graduation
    expect(bumpSemver("0.4.1.1", "pre")).toBe("0.4.1.2-rc.1");
    expect(bumpSemver("0.4.1.1", "pre", "beta")).toBe("0.4.1.2-beta.1");
    expect(bumpSemver("0.4.1.2-rc.1", "pre")).toBe("0.4.1.2-rc.2");
    expect(bumpSemver("0.4.1.2-rc", "pre")).toBe("0.4.1.2-rc.1");
    expect(bumpSemver("0.4.1.2-alpha.3", "pre", "rc")).toBe("0.4.1.2-rc.1");
    expect(bumpSemver("0.4.1.2-rc.1", "hotfix")).toBe("0.4.1.2");
    expect(bumpSemver("0.4.2.0-rc.1", "patch")).toBe("0.4.2.0");
    expect(bumpSemver("0.5.0.0-rc.1", "minor")).toBe("0.5.0.0");
    expect(bumpSemver("0.5.1.0-rc.1", "minor")).toBe("0.6.0.0");
    expect(bumpSemver("1.0.0.0-rc.1", "major")).toBe("1.0.0.0");
    expect(bumpSemver("1.1.0.0-rc.1", "major")).toBe("2.0.0.0");

    // Explicit 4-segment versions (3-segment explicit rejected)
    expect(bumpSemver("0.4.1.0", "0.4.1.1")).toBe("0.4.1.1");
    expect(bumpSemver("0.4.1.0", "0.5.0.0-rc.1")).toBe("0.5.0.0-rc.1");
    expect(() => bumpSemver("0.4.1.0", "0.4.2")).toThrow(/4 segments/);

    // Invalid bump targets or preId
    expect(() => bumpSemver("0.4.1.0", "not-a-version")).toThrow();
    expect(() => bumpSemver("0.4.1.0", "pre", "bad id")).toThrow();
    expect(() => bumpSemver("0.4.1.0", "pre", "01")).toThrow();
  });

  test("enforces monotonic +1 transitions and hotfix discipline per docs/VERSIONING.md", () => {
    expect(validateVersionTransition("0.4.1", "0.4.1.1", { changelogBody: "### Fixed\n- Bug." })).toBe("hotfix");
    expect(validateVersionTransition("0.4.1.1", "0.4.2.0", { changelogBody: "### Added\n- Feature." })).toBe("patch");
    expect(validateVersionTransition("0.4.2.0", "0.5.0.0", { changelogBody: "### Added\n- Pillar." })).toBe("minor");
    expect(validateVersionTransition("0.9.0.0", "1.0.0.0")).toBe("major");

    // Rejects downgrades, equal versions, and skipped numbers
    expect(() => validateVersionTransition("0.4.1", "0.4.1.0")).toThrow(/strictly newer/);
    expect(() => validateVersionTransition("0.4.1.1", "0.4.1.0")).toThrow(/strictly newer/);
    expect(() => validateVersionTransition("0.4.1.0", "0.4.1.3")).toThrow(/Invalid hotfix jump/);
    expect(() => validateVersionTransition("0.4.1.0", "0.4.3.0")).toThrow(/Invalid patch jump/);
    expect(() => validateVersionTransition("0.4.1.0", "0.6.0.0")).toThrow(/Invalid minor jump/);
    expect(() => validateVersionTransition("0.4.1.0", "0.5.1.0")).toThrow(/Invalid minor jump/);
    expect(validateVersionTransition("0.4.1.0", "0.6.0.0", { force: true })).toBe("minor");

    // Rejects hotfix bumps carrying ### Added unless explicitly overridden
    expect(() => validateVersionTransition("0.4.1.0", "0.4.1.1", { changelogBody: "### Added\n- New mode." })).toThrow(/### Added/);
    expect(validateVersionTransition("0.4.1.0", "0.4.1.1", { changelogBody: "### Added\n- Emergency.", allowAdded: true })).toBe("hotfix");
  });

  test("promotes [Unreleased] into a dated 4-segment release section and rewrites compare links", () => {
    const promoted = promoteChangelog(SAMPLE_CHANGELOG, "0.2.0.0-rc.1", "2026-12-05");

    expect(promoted).toContain("## [Unreleased]\n\n## [0.2.0.0-rc.1] - 2026-12-05\n\n### Security\n\n- Hardened UDP handshake validation.");
    expect(promoted).toContain(`[Unreleased]: ${DEFAULT_REPO_URL}/compare/v0.2.0.0-rc.1...HEAD`);
    expect(promoted).toContain(`[0.2.0.0-rc.1]: ${DEFAULT_REPO_URL}/compare/v0.1.0...v0.2.0.0-rc.1`);
    expect(promoted).toContain(`[0.1.0]: ${DEFAULT_REPO_URL}/releases/tag/v0.1.0`);

    // Promoting again on an empty [Unreleased] fails cleanly.
    expect(() => promoteChangelog(promoted, "0.2.0.0", "2026-12-06")).toThrow(/No entries under/);

    // Adding new unreleased notes and promoting a second time chains compare links cleanly.
    const withMore = promoted.replace("## [Unreleased]\n", "## [Unreleased]\n\n### Fixed\n\n- Polished RC feedback.\n");
    const second = promoteChangelog(withMore, "0.2.0.0", "2026-12-10");
    expect(second).toContain(`[Unreleased]: ${DEFAULT_REPO_URL}/compare/v0.2.0.0...HEAD`);
    expect(second).toContain(`[0.2.0.0]: ${DEFAULT_REPO_URL}/compare/v0.2.0.0-rc.1...v0.2.0.0`);
    expect(second).toContain(`[0.2.0.0-rc.1]: ${DEFAULT_REPO_URL}/compare/v0.1.0...v0.2.0.0-rc.1`);
  });

  test("promotes the very first release when no prior version or links exist", () => {
    const fresh = "# Changelog\n\n## [Unreleased]\n\n### Added\n\n- First release.\n";
    const promoted = promoteChangelog(fresh, "0.1.0.0", "2026-10-02", "https://github.com/example/scrim/");
    expect(promoted).toContain("## [0.1.0.0] - 2026-10-02\n\n### Added\n\n- First release.");
    expect(promoted).toContain("[Unreleased]: https://github.com/example/scrim/compare/v0.1.0.0...HEAD");
    expect(promoted).toContain("[0.1.0.0]: https://github.com/example/scrim/releases/tag/v0.1.0.0");
  });

  test("rejects 3-segment new promotions, duplicate versions, bad dates, and missing Unreleased heading", () => {
    expect(() => promoteChangelog(SAMPLE_CHANGELOG, "0.2.0", "2026-12-05")).toThrow(/4 segments/);
    const with0411 = promoteChangelog(SAMPLE_CHANGELOG, "0.4.1.1", "2026-12-08");
    expect(() => promoteChangelog(with0411, "0.4.1.1", "2026-12-08")).toThrow(/already contains/);
    expect(() => promoteChangelog(SAMPLE_CHANGELOG, "0.2.0.0", "2026-13-40")).toThrow(/Invalid release date/);
    expect(() => promoteChangelog("# Changelog\n\n## [0.1.0] - 2026-10-02\n", "0.2.0.0", "2026-12-05")).toThrow(/missing/);
  });

  test("extracts exact release notes for a version (with or without leading v) and returns empty when absent", () => {
    const notes010 = extractReleaseNotes(SAMPLE_CHANGELOG, "0.1.0");
    expect(notes010).toBe("### Added\n\n- Initial Scrim foundation.\n- Dedicated server and Electron desktop client.");
    expect(extractReleaseNotes(SAMPLE_CHANGELOG, "v0.1.0")).toBe(notes010);
    expect(extractReleaseNotes(SAMPLE_CHANGELOG, "9.9.9.9")).toBe("");
    expect(extractReleaseNotes(SAMPLE_CHANGELOG, "")).toBe("");
  });

  test("extracts release notes from the repository CHANGELOG.md", async () => {
    const changelog = await Bun.file(`${import.meta.dir}/../CHANGELOG.md`).text();
    const notes = extractReleaseNotes(changelog, "0.1.0");
    expect(notes).toContain("### Added");
  });
});
