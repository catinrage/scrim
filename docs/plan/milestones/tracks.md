# Cross-cutting tracks: performance (P) and security (S)

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** P.2: the desktop app on ANGLE Vulkan is the primary client (D16) and is checked first
(`bun run desktop:check`); Chrome on Windows (FXC), Firefox and Safari are best effort. Items here are picked up when a
measurement says they matter.

**The shader diet (`track/shader-diet`, done 2026-10-02).** The scene and soldier programs had reached their Windows
(FXC) compile budgets; they have a quarter or more free again, and the picture is unchanged (12 stills: at most 16
pixels of 11 million differ, each by 1/255).
- **How:** 46 features wrapped in `#ifndef NO_<ID>` (each headgear, torso and pack, each floor and wall material, tile
  paint, low rubble, ground stamps); `src/client/shader-needs.ts` picks the set from what the match can produce. The
  weather surface and the smoke's light, repeated in all four scene parts, became a pass of their own (`scene-air`);
  the legacy looks (`soldier-custom`, `model-custom`) are passes with budgets of 10.5 s and 8.5 s (they were 52 and
  18). Variants apply only where FXC compiles, and to the page's first world; a later world that shows more switches
  to whole programs. How to add a feature: `docs/ARCHITECTURE.md`, "Shader features and the FXC budget"; the budget
  test's failure message says what to do instead of raising a limit.
- **Estimates against limits:** scene-ground 3.72 of 5 s (it was 6.52 of 7), scene-paved 4.77 of 6.5, scene-masonry
  3.93 of 5.5, scene-works 5.06 of 7 (8.63 of 9), the soldier passes 37–66 % free. All FXC programs together: about
  235 s → 110 s estimated; measured on real D3D11, every program in turn 517 s → 446 s.
- **Not gained:** the first frame on D3D11 (57–115 s before, 58–132 s after): it is bounded by the props' weather-free
  copies (`entity:prop:clear`, the palm, the streetlight), which FXC takes 15–19 times the estimate over.
- **The app (Vulkan) is untouched:** 62 of 62 programs built, none during play, 165 fps, GPU 2.4–3.0 ms.
- **Follow-ups, not scheduled** (the app does not compile with FXC; pick them up when the browser on Windows matters):
  prop kinds as variants chosen by the map's props, with a re-fit of the estimate (lamp, prop, dummy and streetlight
  have 18–21 % free); a played match carries the sandbox panel and so every definition, so variants narrow only by
  map and teams' looks until competitive modes drop the tools (D22); a page that goes through the menu builds whole
  programs, because the backdrop is built before the match is known.

---

## P — Performance and platform coverage *(ongoing, from M0)*

- [ ] **P.1** Budgets as tests:
  - sim ms per tick per scenario
  - allocations per frame (a test that counts allocations in the rig, the frame builder and systems; today's claims are only half-tested)
  - shader compile cost (exists)
  - frame time in the harness
- [ ] **P.2** Browser coverage:
  - Firefox (no `KHR_parallel_shader_compile`; see E3)
  - Safari/WebKit
  - Chrome on Windows (FXC)
  - integrated GPUs
- [ ] **P.3** Tile-based GPUs (E5): move the body pre-passes before `drawWorld` into one shelf-packed scratch atlas.
- [ ] **P.4** The known perf items:
  - F3 bounce-motion prop scans
  - F4 overlay canvases
  - F6 echo delay nodes
  - F7 particle list quotas
  - F9 audio params per frame
  - F10 weather and ambience beds
  - F11 radar redraw
  - F12 forced layout
  - F13 per-frame garbage
  - F14 time-budgeted catch-up
  - E7 synchronous framebuffer checks
  - E11 teardown and scratch growth
  - J5 a pass list with declared inputs and outputs in `src/render/renderer.ts`
- [ ] **P.5** *(Future / deferred — not in current plan)* **Sliding camera-local decal window (toroidal clipmap):** for big worlds (`768 × 768`+), replace or layer over the downscaled whole-map decal/melt canvas (`fitMapRes`) with a fixed-size high-res (`16 px/m`, e.g. `2048 × 2048` covering 128 × 128 m) camera-centered toroidal texture that scrolls in tile steps, clears newly entered strips, and keeps full Dust-Yard-grade crispness on massive maps at constant ~16 MiB VRAM (see [battle-royale.md](battle-royale.md) §4.1).

## S — Security *(ongoing)*

- [ ] **S.1** Debug API gating (M0.14); dev server hardening (M0.8).
- [ ] **S.2** Server-side validation of every input and action; rate limits; size limits; fuzzing the protocol and codecs.
- [ ] **S.3** No hidden information on clients (M7.7); fog and pings are rules, not preferences (M3.12).
- [ ] **S.4** Escape or validate everything put into HTML (G9). Prefer `textContent` and DOM builders over `innerHTML` strings for anything that may come from servers or players (names, team colours, chat).
- [ ] **S.5** Validation of data received by clients (M13.2).
