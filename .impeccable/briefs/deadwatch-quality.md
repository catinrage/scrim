# Deadwatch quality bar

Code-led operating UI extending Scrim. No visual comp was requested or approved; fidelity means preserving the shipped game system.

Required evidence: 1280×720 arena/HUD and 800×450 quartermaster captures. Readable wave, enemy count, salvage and timer; no clipped or overlapping controls. Shop compares names and prices, preserves selected equipment detail, explains locks and reports actual purchases. HUD leaves combat visible. Countdown continues while shopping. Run-over summary offers a working retry without hiding its facts. Keyboard focus is visible, B/Escape closes the shop, reduced motion preserves readable announcements. Ambient lights reveal surfaces and enemies without washing out the scene.

Technical evidence: real medkit button purchase gives a server balance of 190 from 300; all nine local audio assets decode with no failures and two cues have actually played; minimal desktop window has no document overflow. In the run-over DOM check at 800×450, all five facts and retry remain within the summary's bounds.

Incumbent visual evidence: src/ui/kit/tokens.css, src/ui/buy-menu.ts, src/ui/armour-hud.ts; existing authored item glyphs and procedural game rendering. Six screenshots total were captured within the repository's cap. Latest final capture is the authoritative 800px shop evidence.
