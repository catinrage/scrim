# Cross-cutting tracks: performance (P) and security (S)

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** P.2: the desktop app on ANGLE Vulkan is the primary client (D16) and is checked first
(`bun run desktop:check`); Chrome on Windows (FXC), Firefox and Safari are best effort. Items here are picked up when a
measurement says they matter.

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

## S — Security *(ongoing)*

- [ ] **S.1** Debug API gating (M0.14); dev server hardening (M0.8).
- [ ] **S.2** Server-side validation of every input and action; rate limits; size limits; fuzzing the protocol and codecs.
- [ ] **S.3** No hidden information on clients (M7.7); fog and pings are rules, not preferences (M3.12).
- [ ] **S.4** Escape or validate everything put into HTML (G9). Prefer `textContent` and DOM builders over `innerHTML` strings for anything that may come from servers or players (names, team colours, chat).
- [ ] **S.5** Validation of data received by clients (M13.2).
