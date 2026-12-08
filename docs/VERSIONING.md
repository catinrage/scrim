# Scrim Versioning Rulebook

Scrim uses a strict, **machine-enforced 4-segment version format** (`MAJOR.MINOR.PATCH.HOTFIX[-prerelease]`, git tag `vA.B.C.D[-prerelease]`).

Why 4 segments instead of 3? During active pre-1.0 development (`0.x.y.z`), 3-segment SemVer causes rapid minor-version inflation (`0.2.0` → `0.3.0` → `0.4.0`) whenever small polish batches or fixes land alongside features. The 4th segment gives small fixes a dedicated lane and reserves `MINOR` strictly for true platform milestones.

---

## 1. Format & Segments

```text
MAJOR . MINOR . PATCH . HOTFIX [-prerelease]
  0   .   4   .   1   .   1
```

| Segment | CLI bump (`bun tools/release.ts bump ...`) | Meaning & Strict Criteria | Examples | Resets |
| --- | --- | --- | --- | --- |
| **`MAJOR`** (`A`) | `major` | **Generation / Public 1.0 launch** (`0.x.x.x` = pre-1.0 active development; `1.0.0.0` = public 1.0 launch; `2.0.0.0+` = breaking generation shift). | `0.9.x.x` → `1.0.0.0` | `MINOR`, `PATCH`, `HOTFIX` → `0` |
| **`MINOR`** (`B`) | `minor` | **Major platform pillar or flagship milestone ONLY.** Must deliver a headline architectural or gameplay pillar (e.g., Scrim Surface + 4-tier 3D modding, Battle Royale, Server Browser, Steam Networking/Workshop, breaking SDK/wire generation). **Never** bump `MINOR` for a single small feature, UI polish, or fix batch. | `0.4.x.x` → `0.5.0.0` | `PATCH`, `HOTFIX` → `0` |
| **`PATCH`** (`C`) | `patch` | **Regular feature, content, or QoL update.** New maps, weapons/items, desktop QoL features (e.g. auto-updater, bug-report export), balance passes, non-breaking SDK additions, or multi-fix stabilization releases. | `0.4.1.x` → `0.4.2.0` | `HOTFIX` → `0` |
| **`HOTFIX`** (`D`) | `hotfix` | **Surgical bugfix, packaging, CI, docs, or regression fix.** No new gameplay features or new platform capabilities. Safe to ship quickly without waiting for a full feature update. | `0.4.1.0` → `0.4.1.1` | none |
| **`-prerelease`** | `pre [--pre-id=rc]` | **Release candidate / preview tag** (`-rc.1`, `-beta.1`, `-alpha.1`). Never published to stable itch.io channels or auto-updater stable track. | `0.4.1.1` → `0.4.1.2-rc.1` | increments prerelease counter |

---

## 2. Hard Rules (Machine-Enforced)

These rules are enforced automatically by [`tools/release.ts`](../tools/release.ts), [`tests/build-info.test.ts`](../tests/build-info.test.ts), [`tests/release-tool.test.ts`](../tests/release-tool.test.ts), and [`.github/workflows/release.yml`](../.github/workflows/release.yml):

1. **Always 4 segments for new releases:** `package.json` `"version"`, `CHANGELOG.md` headings, and git tags (`vA.B.C.D[-pre]`) MUST carry all 4 numeric segments with no leading zeros (e.g., `0.4.1.1`, never `0.4.1` or `0.04.1.0`).
2. **Strictly monotonic +1 step:** Every release must be strictly newer than the previous version and may advance the chosen segment by **at most +1**, resetting lower segments to `0`. Skipping versions (e.g., `0.4.1.0` → `0.4.3.0` or `0.4.1.0` → `0.6.0.0`) is rejected unless explicitly overridden with `--force`.
3. **Hotfix discipline (no feature smuggling):** A `hotfix` bump (`+0.0.0.1`) is rejected if `## [Unreleased]` in `CHANGELOG.md` contains a `### Added` section — use `patch` (`+0.0.1.0`) for new features (override only via `--allow-added` for rare emergency tooling/ops additions).
4. **Minor discipline (no minor inflation):** Do not bump `MINOR` (`0.x.0.0` → `0.(x+1).0.0`) unless the release ships a genuine major pillar. When in doubt between `minor` and `patch`, choose **`patch`**. When in doubt between `patch` and `hotfix`, choose **`hotfix`**.
5. **Non-empty changelog required:** `tools/release.ts bump` refuses to bump if `## [Unreleased]` in `CHANGELOG.md` is empty.
6. **Every release refreshes the Main Menu hero screenshot:** After bumping `package.json`, run `bun run media:menu` so `docs/media/main-menu.png` matches the shipped version and UI.

---

## 3. Legacy 3-Segment Compatibility

Historical tags `v0.1.0` through `v0.4.1` used 3 segments (`A.B.C`). All version parsers (`tools/release.ts`, `src/client/update-check.ts`, `desktop/updater-core.ts`) treat a legacy 3-segment version `A.B.C` as equivalent to `A.B.C.0` when comparing versions:

```text
0.4.0 == 0.4.0.0  <  0.4.1 == 0.4.1.0  <  0.4.1.1  <  0.4.2.0  <  0.5.0.0  <  1.0.0.0
```

All new tags from `v0.4.1.1` onward are strictly 4-segment (`vA.B.C.D[-pre]`).

---

## 4. Quick Decision Flow

```text
Is this a public 1.0 launch or breaking generation shift?
  └─ YES ──► bun tools/release.ts bump major    (1.0.0.0)
Is this a flagship platform pillar / major milestone?
  └─ YES ──► bun tools/release.ts bump minor    (0.5.0.0)
Does it add user-facing features, maps, tools, or balance updates?
  └─ YES ──► bun tools/release.ts bump patch    (0.4.2.0)
Is it a bugfix, crash/CI/packaging fix, UI tweak, or docs/policy fix?
  └─ YES ──► bun tools/release.ts bump hotfix   (0.4.1.1)
```
