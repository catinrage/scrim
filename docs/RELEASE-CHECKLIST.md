# Scrim Release Checklist & Smoke Protocol

Actionable checklist for cutting, verifying, and shipping a Scrim release (`vA.B.C.D` or pre-release `vA.B.C.D-rc.N`, per [`docs/VERSIONING.md`](VERSIONING.md)). Every release is built from a clean tagged commit via [`.github/workflows/release.yml`](../.github/workflows/release.yml).

---

## 1. Pre-Release Prep & Changelog

- [ ] Confirm `main` is clean, up to date, and **CI** (`.github/workflows/ci.yml`) is green on both **Linux** and **Windows** for the target commit.
- [ ] Review `CHANGELOG.md` under `## [Unreleased]`: ensure all user-facing additions, changes, fixes, protocol bumps, and breaking changes are documented accurately.
- [ ] Sync user-facing docs (`README.md`, `docs/plan/README.md`, `server/README.md`) if modes, maps, flags, or SDK versions changed.
- [ ] Choose the bump level strictly following [`docs/VERSIONING.md`](VERSIONING.md) (`hotfix`, `patch`, `minor`, `major`, or `pre`) and dry-run it:
  ```bash
  bun tools/release.ts bump <hotfix|patch|minor|major|pre|A.B.C.D> --dry-run
  ```
- [ ] Run the real bump, which enforces monotonic +1 rules, updates `package.json`, and promotes `## [Unreleased]` in `CHANGELOG.md`:
  ```bash
  bun tools/release.ts bump <hotfix|patch|minor|major|pre|A.B.C.D>
  bun tools/release.ts notes <A.B.C.D>    # Verify extracted release notes are non-empty and clean
  ```
- [ ] Refresh the README Main Menu hero screenshot for the new version and visually inspect it:
  ```bash
  bun run media:menu
  ```
- [ ] Confirm `package.json` `"version"` matches the intended tag (`v<version>`) and `git diff` touches only `package.json`, `CHANGELOG.md`, and `docs/media/main-menu.png`.

---

## 2. Automated Verification Gates

Run these locally before tagging (on the exact release commit):

- [ ] **Full green check** (TypeScript 7 across game + `desktop/` + examples, full parallel test suite, production bundle + `tools/shipped.ts` allowlist check):
  ```bash
  bun run check
  ```
- [ ] **Wire-protocol & networking integration suite**:
  ```bash
  bun run test:wire
  ```
- [ ] **Single-process test isolation check** (recommended before minor/major releases):
  ```bash
  bun test --timeout 20000
  ```

---

## 3. Desktop App Verification Harness

Build the check app (`release/check/`) and run every automated desktop harness:

- [ ] **Boot, GPU compositing, shaders & FPS check**:
  ```bash
  bun run desktop:build:check && bun run desktop:check
  ```
  Verify hardware GPU compositing (no silent software fallback), shader compile time, and frame rate tracking display refresh.
- [ ] **Audio metering & audio guard check** (muted scripted minute):
  ```bash
  bun run desktop:sound
  ```
  Verify all audio buses remain finite, within bounds, and weather/rain beds are heard without runaway filters.
- [ ] **Multi-client dedicated server check** (two desktop apps join one server):
  ```bash
  bun run desktop:net
  ```
- [ ] **In-app Host & Join check** (one desktop app hosts via menu, second joins):
  ```bash
  bun run desktop:host
  ```

---

## 4. Clean Install & Integrity Verification (Windows & Linux)

Test freshly packaged release builds (`bun run desktop:build` on Windows, `bun run desktop:build:linux` on Linux):

- [ ] Extract `Scrim-<version>-win32-x64.zip` (Windows) and `Scrim-<version>-linux-x64.tar.gz` (Linux) into a **clean directory** and boot against a clean profile (`--profile=<temp-dir>`).
- [ ] Open `main.log` inside the profile directory and confirm startup logged:
  ```text
  integrity verified (<version> (...), bundle <12-char-hash>)
  ```
- [ ] Confirm the Main Menu footer shows the exact version (`Scrim <version> (<commit>, <date>) · Desktop`) with **no** `Integrity warning` badge.
- [ ] Confirm **Settings › Game › Export bug report** produces a valid `.zip` in `<userData>/bug-reports/` and reveals it in the OS file manager.
- [ ] Launch **Scrim Tools** (`Scrim-Tools.cmd` on Windows, `./Scrim-Tools` on Linux): verify Scrim Hammer opens a map, edits render live, and **Test Play** boots a local server + client window without colliding on the main profile lock.
- [ ] Confirm FuseV1 hardening holds on packaged binaries (e.g. `ELECTRON_RUN_AS_NODE=1 ./Scrim` does not spawn a Node REPL).

---

## 5. Two-Machine Online Smoke Test

Run at least one live two-machine session (LAN + internet/UPnP when available):

- [ ] **Host & Discovery**: Host a match from the desktop app (**Host a game**). Confirm UPnP port-forwarding status in the pause menu (`Esc`) and confirm the second machine sees the server under **Join a server › Local network** and can also join by direct `host:port`.
- [ ] **Core Gameplay & Netcode**: Play at least one full round (e.g., Strike on `harbor-strike` or TDM on `harbor`). Check smooth prediction/reconciliation, hit registration, footsteps/SFX, and UDP datagram lane (or clean WebSocket fallback).
- [ ] **Reconnect & Seat Hold**: Drop and rejoin the second client within `mp.seat_hold_s`; verify the seat is reclaimed cleanly.
- [ ] **Map Vote**: Finish a match on a server with `sv.map_vote 1`; verify both clients see the vote UI and transition to the winning map/mode.
- [ ] **Custom Package Auto-Download (`.scrimpack`)**: Host `examples/packages/prism-showcase` (or another folder package with Surface UI + custom shaders/models); verify the joining client downloads the `.scrimpack`, renders the Scrim Surface HUD, and clears cleanly on leave.
- [ ] **Pure Server Check (`sv.pure`)**: Boot a server with `--pure` and verify an unmodified packaged client joins cleanly while a tampered build is rejected.

---

## 6. Tagging, GitHub Release & itch.io Publishing

- [ ] Commit the version bump and refreshed Main Menu screenshot, create an annotated tag on the verified commit, and push:
  ```bash
  git add package.json CHANGELOG.md docs/media/main-menu.png
  git commit -m "chore(release): v<A.B.C.D>"
  git tag -a v<A.B.C.D> -m "Scrim v<A.B.C.D>"
  git push origin main --follow-tags
  ```
- [ ] Watch `.github/workflows/release.yml` until all jobs pass: `verify`, `build-linux`, `build-windows`, and `publish`.
- [ ] Verify the **GitHub Release** (`https://github.com/catinrage/scrim/releases/tag/v<A.B.C.D>`) contains:
  - `Scrim-<A.B.C.D>-win32-x64.zip`
  - `Scrim-<A.B.C.D>-linux-x64.tar.gz`
  - `scrim-server-<A.B.C.D>-win32-x64.zip`
  - `scrim-server-<A.B.C.D>-linux-x64.tar.gz`
  - `SHA256SUMS.txt`
  - Complete release notes (and `Pre-release` badge set automatically if `-rc` / `-beta` / `-alpha`).
- [ ] For stable releases (non-prerelease), verify **itch.io** (`https://catinrage.itch.io/scrim`) butler push updated all four channels: `windows`, `linux`, `server-windows`, and `server-linux`.
- [ ] Copy the formatted release notes from the GitHub Actions job summary to publish the **itch.io Devlog** post.

---

## 7. Post-Release Smoke

- [ ] Download at least one published archive directly from GitHub Releases (or via the itch.io app) and verify its checksum:
  ```bash
  sha256sum -c SHA256SUMS.txt --ignore-missing
  ```
- [ ] Boot the downloaded build, verify `integrity verified` in `main.log`, and launch a quick solo match + Tutorial.
- [ ] Launch the previous release build (if available), confirm the Main Menu footer shows `UPDATE TO v<A.B.C.D>` (or trigger **Settings › Game › Diagnostics › Check for updates**), and verify click-to-update downloads, verifies SHA-256/integrity, swaps cleanly, and relaunches onto `v<A.B.C.D>` (and confirm `scrim-server --check-update` / `--update` on standalone servers).
