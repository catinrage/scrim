---
layout: home

hero:
  name: "Scrim SDK"
  text: "Build 2.5D Multiplayer Games on Scrim"
  tagline: "Zero privileged built-in modes. Write deterministic server-side TypeScript in QuickJS-NG, spawn 3D entities and shaders, and ship 100% custom sandboxed HTML/CSS/JS HUDs."
  image:
    src: /scrim-logo.png
    alt: Scrim Platform
  actions:
    - theme: brand
      text: Get Started
      link: /guide/getting-started
    - theme: alt
      text: API Reference (v1.17)
      link: /reference/scrim-sdk
    - theme: alt
      text: Annotated Examples
      link: /examples/capture-the-flag

features:
  - icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f4b247" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>'
    title: "Blank Scripted Engine"
    details: "Shipped games like Team Deathmatch, Deathmatch, Elimination, Sandbox, and Capture the Flag run on the exact same public SDK and scrim/std library as community games."
    link: /guide/architecture
  - icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f4b247" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>'
    title: "Generic 3D Entities"
    details: "Spawn interactive world objects (billowing cloth flags, beacons, orbs, crates, or custom 3D SDF models) with E-interactions, carrier attachment, and dynamic point lights."
    link: /guide/entities
  - icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f4b247" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>'
    title: "100% Scrim Surface UI"
    details: "Build completely custom HUDs in strict-CSP sandboxed HTML/CSS/JS using window.ScrimUI, SyncTables, and bidirectional events — or customize and fork Scrim's standard HUD."
    link: /guide/surface-ui
  - icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f4b247" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="22" y1="12" x2="18" y2="12"/><line x1="6" y1="12" x2="2" y2="12"/><line x1="12" y1="6" x2="12" y2="2"/><line x1="12" y1="22" x2="12" y2="18"/></svg>'
    title: "Genre-Bending Controls & Camera"
    details: "Switch players between tactical shooter, free-cursor RTS/point-and-click, or raw input modes, and lock or follow entities with smooth 2D/2.5D camera overrides."
    link: /guide/controls-and-camera
  - icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f4b247" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>'
    title: "3D Models, VFX & GLSL Shaders"
    details: "Define custom SDF weapons and props in JSON, author multi-layer particle/beam/decal VFX recipes, and run validated WebGL2 fragment post-processing shaders."
    link: /guide/graphics-and-shaders
  - icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f4b247" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>'
    title: "Deterministic & Zero-Trust"
    details: "Gameplay scripts run exclusively on the authoritative 64 Hz server inside QuickJS-NG WASM with bit-exact replay support. Clients never execute untrusted native code."
    link: /guide/hooks-and-determinism
---

<div class="scrim-hero-shot">
  <img src="/scripted-ctf-showcase.png" alt="Pure scripted Capture the Flag running on Scrim's blank scripted engine with 100% Surface Standard HUD" />
  <div class="scrim-hero-caption">
    <span><strong>100% Public SDK</strong> — Capture the Flag built entirely in <code>games/ctf/scripts/game.ts</code> using <code>world.spawnEntity({ shape: "flag" })</code></span>
    <span>Rendered live on WebGL2 + 100% Scrim Surface Standard HUD</span>
  </div>
</div>

## Build a Complete Multiplayer Game in 20 Lines

Every first-party game in Scrim is an ordinary package built with `"scrim"` and `"scrim/std"`:

```ts
// games/tdm/scripts/game.ts
import { match, rules } from "scrim";
import { runScoreMatch, useSandboxLoadout } from "scrim/std";

rules.set("infiniteAmmo", false);
match.setHud("default");
match.setDropOnDeath(true);
match.setHurry(true);

useSandboxLoadout();

runScoreMatch({
  title: "Team Deathmatch",
  scoreLimit: 25,
  timeLimit: 600,
  intermission: 10,
  ffa: false,
});
```

```json
// games/tdm/scrim.json
{
  "id": "scrim-tdm",
  "title": "Team Deathmatch",
  "version": "0.5.0",
  "teams": ["raiders", "taskforce"],
  "relations": "versus",
  "map": "dust-yard",
  "bots": [5, 5],
  "scripts": ["scripts/game.ts"],
  "ui": { "hud": "default" }
}
```

Ready to build your own? Head to [Getting Started](/guide/getting-started) or explore the [Capture the Flag walkthrough](/examples/capture-the-flag).
