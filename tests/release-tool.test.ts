import { describe, expect, test } from "bun:test";
import {
  bumpSemver,
  DEFAULT_REPO_URL,
  extractReleaseNotes,
  formatSemver,
  isPrerelease,
  parseSemver,
  promoteChangelog,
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

describe("release helper (tools/release.ts)", () => {
  test("parses and formats strict SemVer strings and rejects malformed ones", () => {
    expect(parseSemver("0.1.0")).toEqual({ major: 0, minor: 1, patch: 0, prerelease: [] });
    expect(parseSemver("1.2.3-rc.1")).toEqual({ major: 1, minor: 2, patch: 3, prerelease: ["rc", 1] });
    expect(parseSemver("2.0.0-alpha.0.beta-2")).toEqual({ major: 2, minor: 0, patch: 0, prerelease: ["alpha", 0, "beta-2"] });
    expect(formatSemver(parseSemver("0.2.0-rc.1"))).toBe("0.2.0-rc.1");
    expect(formatSemver(parseSemver("1.0.0"))).toBe("1.0.0");

    for (const bad of ["", "v1.0.0", "1.2", "01.0.0", "1.02.0", "1.2.03", "1.2.3-", "1.2.3-rc.01", "1.2.3-rc..1", "1.2.3+meta"]) {
      expect(() => parseSemver(bad)).toThrow();
    }
  });

  test("detects pre-release versions accurately", () => {
    expect(isPrerelease("0.2.0-rc.1")).toBe(true);
    expect(isPrerelease("0.2.0-alpha")).toBe(true);
    expect(isPrerelease("0.2.0")).toBe(false);
    expect(isPrerelease("1.0.0")).toBe(false);
  });

  test("bumps patch, minor, major, pre-release, and explicit SemVer versions", () => {
    expect(bumpSemver("0.1.0", "patch")).toBe("0.1.1");
    expect(bumpSemver("0.1.0", "minor")).toBe("0.2.0");
    expect(bumpSemver("0.1.0", "major")).toBe("1.0.0");

    // Pre-release progression and graduation
    expect(bumpSemver("0.1.0", "pre")).toBe("0.1.1-rc.1");
    expect(bumpSemver("0.1.0", "pre", "beta")).toBe("0.1.1-beta.1");
    expect(bumpSemver("0.2.0-rc.1", "pre")).toBe("0.2.0-rc.2");
    expect(bumpSemver("0.2.0-rc", "pre")).toBe("0.2.0-rc.1");
    expect(bumpSemver("0.2.0-alpha.3", "pre", "rc")).toBe("0.2.0-rc.1");
    expect(bumpSemver("0.2.0-rc.1", "patch")).toBe("0.2.0");
    expect(bumpSemver("0.2.0-rc.1", "minor")).toBe("0.2.0");
    expect(bumpSemver("0.2.1-rc.1", "minor")).toBe("0.3.0");
    expect(bumpSemver("1.0.0-rc.1", "major")).toBe("1.0.0");
    expect(bumpSemver("1.1.0-rc.1", "major")).toBe("2.0.0");

    // Explicit versions
    expect(bumpSemver("0.1.0", "0.2.0-rc.1")).toBe("0.2.0-rc.1");
    expect(bumpSemver("0.2.0-rc.1", "0.2.0")).toBe("0.2.0");

    // Invalid bump targets or preId
    expect(() => bumpSemver("0.1.0", "not-a-version")).toThrow();
    expect(() => bumpSemver("0.1.0", "pre", "bad id")).toThrow();
    expect(() => bumpSemver("0.1.0", "pre", "01")).toThrow();
  });

  test("promotes [Unreleased] into a dated release section and rewrites compare links", () => {
    const promoted = promoteChangelog(SAMPLE_CHANGELOG, "0.2.0-rc.1", "2026-12-05");

    expect(promoted).toContain("## [Unreleased]\n\n## [0.2.0-rc.1] - 2026-12-05\n\n### Security\n\n- Hardened UDP handshake validation.");
    expect(promoted).toContain(`[Unreleased]: ${DEFAULT_REPO_URL}/compare/v0.2.0-rc.1...HEAD`);
    expect(promoted).toContain(`[0.2.0-rc.1]: ${DEFAULT_REPO_URL}/compare/v0.1.0...v0.2.0-rc.1`);
    expect(promoted).toContain(`[0.1.0]: ${DEFAULT_REPO_URL}/releases/tag/v0.1.0`);

    // Promoting again on an empty [Unreleased] fails cleanly.
    expect(() => promoteChangelog(promoted, "0.2.0", "2026-12-06")).toThrow(/No entries under/);

    // Adding new unreleased notes and promoting a second time chains compare links cleanly.
    const withMore = promoted.replace("## [Unreleased]\n", "## [Unreleased]\n\n### Fixed\n\n- Polished RC feedback.\n");
    const second = promoteChangelog(withMore, "0.2.0", "2026-12-10");
    expect(second).toContain(`[Unreleased]: ${DEFAULT_REPO_URL}/compare/v0.2.0...HEAD`);
    expect(second).toContain(`[0.2.0]: ${DEFAULT_REPO_URL}/compare/v0.2.0-rc.1...v0.2.0`);
    expect(second).toContain(`[0.2.0-rc.1]: ${DEFAULT_REPO_URL}/compare/v0.1.0...v0.2.0-rc.1`);
  });

  test("promotes the very first release when no prior version or links exist", () => {
    const fresh = "# Changelog\n\n## [Unreleased]\n\n### Added\n\n- First release.\n";
    const promoted = promoteChangelog(fresh, "0.1.0", "2026-10-02", "https://github.com/example/scrim/");
    expect(promoted).toContain("## [0.1.0] - 2026-10-02\n\n### Added\n\n- First release.");
    expect(promoted).toContain("[Unreleased]: https://github.com/example/scrim/compare/v0.1.0...HEAD");
    expect(promoted).toContain("[0.1.0]: https://github.com/example/scrim/releases/tag/v0.1.0");
  });

  test("rejects duplicate versions, bad dates, and missing Unreleased heading during promotion", () => {
    expect(() => promoteChangelog(SAMPLE_CHANGELOG, "0.1.0", "2026-12-05")).toThrow(/already contains/);
    expect(() => promoteChangelog(SAMPLE_CHANGELOG, "0.2.0", "2026-13-40")).toThrow(/Invalid release date/);
    expect(() => promoteChangelog("# Changelog\n\n## [0.1.0] - 2026-10-02\n", "0.2.0", "2026-12-05")).toThrow(/missing/);
  });

  test("extracts exact release notes for a version (with or without leading v) and returns empty when absent", () => {
    const notes010 = extractReleaseNotes(SAMPLE_CHANGELOG, "0.1.0");
    expect(notes010).toBe("### Added\n\n- Initial Scrim foundation.\n- Dedicated server and Electron desktop client.");
    expect(extractReleaseNotes(SAMPLE_CHANGELOG, "v0.1.0")).toBe(notes010);
    expect(extractReleaseNotes(SAMPLE_CHANGELOG, "9.9.9")).toBe("");
    expect(extractReleaseNotes(SAMPLE_CHANGELOG, "")).toBe("");

    const promoted = promoteChangelog(SAMPLE_CHANGELOG, "0.2.0-rc.1", "2026-12-05");
    expect(extractReleaseNotes(promoted, "0.2.0-rc.1")).toBe(
      "### Security\n\n- Hardened UDP handshake validation.\n\n### Added\n\n- Added release automation.",
    );
    expect(extractReleaseNotes(promoted, "0.1.0")).toBe(notes010);
  });

  test("extracts release notes from the repository CHANGELOG.md", async () => {
    const changelog = await Bun.file(`${import.meta.dir}/../CHANGELOG.md`).text();
    const notes = extractReleaseNotes(changelog, "0.1.0");
    expect(notes).toContain("WebGL2 2.5D");
    expect(notes).toContain("QuickJS-NG");
    expect(notes).not.toContain("[Unreleased]:");
  });
});
