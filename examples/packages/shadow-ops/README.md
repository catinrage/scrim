# Shadow Ops — Stealth Infiltration Showcase

A complete, standalone Scrim custom game built on the blank `"scripted"` runtime using **`"scrim"` v1.19 + `"scrim/std"` + Scrim Surface UI (`window.ScrimUI`)**.

## What It Showcases

1. **Silent Melee Backstab Takedown (`hook("beforeDamage")`)**
   - Detects `knife` / `machete` blows struck from behind a guard's facing direction (`math.cos(target.aim)`, `math.sin(target.aim)`).
   - Amplifies damage to a lethal takedown, records the takedown in SyncTables + Surface feed, plays quiet localized feedback, and keeps the alert level **Hidden**.
2. **Stealth, Noise & Alert Loop (`beforeFootstep`, `beforeNoise`, `bot.*`)**
   - Crouched Shadow Cell agents produce zero footsteps (`beforeFootstep` returning `null`).
   - Suppressed `usp-s` / `mp5sd` fire has reduced acoustic reach; loud noises escalate Iron Watch from `HIDDEN` → `SUSPICIOUS` → `COMPROMISED`.
   - Guard bots calmly patrol waypoints when Hidden, investigate noises when Suspicious, and sprint to engage when Compromised.
3. **Interactive 3D Objectives (`world.spawnEntity`, `attachTo`, `entityInteract`)**
   - Crack glowing Intel Cores (`E`), carry them on your back, and extract at the Exfil Pad.
4. **Sandboxed Scrim Surface Stealth HUD (`ui/`)**
   - Compact stealth alert badge, acoustic noise bar, objective tracker, and live silent takedown feed running 100% inside the sandboxed Surface iframe.

## Validate & Run

```bash
# Validate manifest, scripts, Surface UI, and .scrimpack bundle
bun run pack:check examples/packages/shadow-ops

# Host locally on a dedicated server
bun run server --port=4477 --addon=examples/packages/shadow-ops
```
