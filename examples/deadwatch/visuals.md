# Deadwatch visual evidence

Deadwatch extends Scrim's existing interface and procedural game rendering. It does not establish a separate design system. The industrial quarantine setting belongs to this arena, not to every custom game.

## Incumbent system retained

- [UI kit tokens](../../src/ui/kit/tokens.css) supply ink, bone, gold, Tektur display text, Jost body text, responsive screen units and easing. The script screen inherits `.kit`; it does not redefine these tokens.
- The quartermaster follows the [Strike buy list](../../src/ui/buy-menu.ts): a left-side ink surface, category tabs, selectable name/price rows, refusal feedback and keyboard controls while the match continues.
- Equipment inspection uses the same `iconOf`/`glyphSvg` path as the [armour HUD](../../src/ui/armour-hud.ts), preserving authored item silhouettes.
- [Script screen styles](../../src/ui/css/script-screen.css) use square controls, hairline dividers, gold selection and focus, and alarm red for an active breach. Surface opacity and soft shadows keep the live arena visible behind the panel.
- Wave and panel titles use the display face; descriptions and controls use the text face. Tabular numerals stabilize the wallet, enemy count and countdown. Reduced motion keeps announcements visible for five seconds without the reveal animation.

## Captured review

The local review captures are in `.impeccable/review/` at the repository root. Six captures were used for this change; no further captures were made for this note.

| Capture | Evidence |
| --- | --- |
| `deadwatch-arena-1280.png` | 1280×720 active wave: centered wave/enemy status and upper-right salvage leave the combat area visible; local lighting reveals the industrial surfaces and infected. |
| `deadwatch-shop-800.png` | Final 800×450 shop: wallet and countdown remain above the panel; selected medkit, price, carrying restriction and purchase receipt are visible. The completed purchase changes 300 salvage to 190. Start next wave sits within the footer without covering feedback or key help. |
| `deadwatch-shop-first.png` | Superseded early 1280×720 capture: excessive depot light and the panel's proximity to the wave header prompted the lighting and placement corrections. It is review history, not the final visual reference. |

The screen component moves the run action into the shop footer while shopping, and into the run summary after death; it remains outside those surfaces during normal preparation. This placement is implemented in [ScriptScreen](../../src/ui/script-screen.ts).

## Scope and limits

The incumbent kit deliberately coexists with the older in-game HUD tokens; that split is documented in `tokens.css` and visible in the unchanged radar, vitals and weapon display. This extension preserves it. Local success/danger notice colors and arena marker styling are feedback for this surface, not new global palette rules. No replacement `DESIGN.md`, design sidecar or project-wide token change is needed.

Static captures establish layout and appearance at the reviewed desktop sizes. They do not establish every animation frame, every equipment category, audio playback, or live countdown behavior; those require the separate runtime checks.
