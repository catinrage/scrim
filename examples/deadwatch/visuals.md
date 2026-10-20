# Deadwatch visual evidence

Deadwatch extends Scrim's existing interface and procedural game rendering. It does not establish a separate design system. The industrial quarantine setting belongs to this arena, not to every custom game.

## Incumbent system retained

- [UI kit tokens](../../src/ui/kit/tokens.css) supply ink, bone, gold, Tektur display text, Jost body text, responsive screen units and easing. The script screen inherits `.kit`; it does not redefine these tokens.
- The quartermaster extends the [Strike buy list](../../src/ui/buy-menu.ts) pattern: ink surfaces, category tabs, selectable name/price rows, refusal feedback and keyboard controls while the match continues. The expansion makes it a broad planning panel with a fixed header, inspector and footer.
- Equipment inspection uses the same `iconOf`/`glyphSvg` path as the [armour HUD](../../src/ui/armour-hud.ts), preserving authored item silhouettes.
- [Script screen styles](../../src/ui/css/script-screen.css) use square controls, hairline dividers, gold selection and focus, and alarm red for an active breach. Surface opacity and soft shadows keep the live arena visible behind the panel.
- Wave and panel titles use the display face; descriptions and controls use the text face. Tabular numerals stabilize the wallet, enemy count and countdown. Reduced motion keeps announcements visible for five seconds without the reveal animation.

## Expansion: district and build planning

[The expansion contract](../../.impeccable/briefs/deadwatch-evolution.md) keeps the incumbent world. [ScriptScreen](../../src/ui/script-screen.ts) now presents 101 searchable, categorized offers, a 66-node insight graph across six paths with six hybrid nodes, and a separate 24-module salvage graph across Arms, Control, Vitals and Systems. Equipment and module requirements link directly to the named talent. Both graphs reuse [ScriptTalents](../../src/ui/script-talents.ts); branch navigation, dependency links, rank marks and earned/available/locked states communicate build choices. The six branch colors are local strategy cues, not new global accent tokens.

[Planner styles](../../src/ui/css/script-talents.css) keep the page navigation, funds and planning actions outside the scrolling content. The selected-node inspector stays beside the graph. At 800×450 the equipment glyph is hidden to preserve room for requirements and purchase controls; authored equipment glyphs remain in use at larger sizes. Search, branch jumps, background dragging, arrow selection and Enter use the shared controls.

[Quarantine](../../src/maps/quarantine.ts) is now 82×70 m, with connected interiors, freight sidings, triage, gardens and utility works. [District details](../../src/maps/quarantine-details.ts) use existing materials, props and sparse lanterns. The run starts at 23:00 with moonlight .30, raised slightly for clearer unlit paths. [Infected looks](../../src/client/looks/deadwatch-actors.ts) vary body shape, clothing, headgear and equipment through the existing procedural actor system. No new raster production assets were introduced; existing audio provenance remains in the [Deadwatch manifest](../../assets/sounds/deadwatch/manifest.json).

## Expansion evidence

Six screenshots were used across two rounds for this expansion. The final three below were inspected once for this documentation; no new captures or detector run were made. The first round exposed streetlight glare, small-window text and inspector icon overlap; the final round follows their correction. See the [quality and evidence record](../../.impeccable/briefs/deadwatch-evolution-quality.md).

| Capture | Evidence |
| --- | --- |
| [district-1280.png](../../.impeccable/review/deadwatch-evolution/district-1280.png) | Final 1280×720 local combat view: real wave-14 infected were staged near the camera, with god mode for inspection. Pools of warm light, dark surroundings, material surfaces and weapon effects remain visible. It is not a survey of the entire district. |
| [talents-1280.png](../../.impeccable/review/deadwatch-evolution/talents-1280.png) | Final 1280×720 planner after actual purchases: Steady hand 2/3 and Killer instinct 1/3, 11 insight and 5% critical chance. Connected forks, branch navigation, selected-node inspector, purchase feedback and both planning actions are visible. The viewport intentionally shows part of the scrollable graph. |
| [armory-800.png](../../.impeccable/review/deadwatch-evolution/armory-800.png) | Final 800×450 planner: search narrows the armory to Stormcaller staff, its row and inspector name Storm rite, and the disabled purchase explains the requirement. Funds, category navigation, feedback and planning actions fit within the panel. |

The final runtime logs (`/tmp/scrim-deadwatch-evolution-final-desktop.log` and `/tmp/scrim-deadwatch-evolution-final-small.log`) confirm hour 23/moon .08, the talent purchase sequence (insight 14→11, critical chance 5%), and the requirement link opening `storm-rite`. At 800×450 both graph viewports measure 512×220 with a 264×220 inspector and no document overflow. A real Vitality module purchase changes salvage 6000→5550, rank to 1 and health capacity to 125 while insight stays 14; its action remains above the footer. The module graph has DOM and purchase evidence, not a screenshot. These logs are local session evidence, not packaged assets.

## Original-release review history

These earlier captures in `.impeccable/review/` describe the original Deadwatch release, before the larger district and planner. Its six-capture review budget was separate from this expansion. They remain history, not current visual references.

| Capture | Historical evidence |
| --- | --- |
| `deadwatch-arena-1280.png` | Original 1280×720 active wave: centered wave/enemy status and upper-right salvage left the combat area visible; local lighting revealed the earlier industrial arena and infected. |
| `deadwatch-shop-800.png` | Original release's final 800×450 shop: wallet and countdown sat above the panel. The medkit purchase changed salvage 300→190, and Start next wave fit in its footer. The expansion supersedes this layout. |
| `deadwatch-shop-first.png` | Superseded early original-release 1280×720 capture: excessive depot light and proximity to the wave header prompted that release's lighting and placement corrections. |

## Scope and limits

The incumbent kit deliberately coexists with the older in-game HUD tokens; that split is documented in `tokens.css` and visible in the radar, vitals and weapon display. This extension preserves it. Local success/danger notice colors, branch colors and arena markers are feedback for this surface. `PRODUCT.md` is preserved; root `DESIGN.md` and `.impeccable/design.json` were already absent and remain so. The existing product Platform field says `web`, while its prose and AGENTS.md identify Windows desktop as primary; this documentation does not resolve that metadata discrepancy.

The finish review returned **SHIP** with no material fixes, based on supplied captures, code and runtime evidence; the reviewer had no browser. Static captures establish the shown layout and appearance, not every animation, category, graph node or countdown state. Full-map readability and wave balance were not independently observed. The final desktop log reports one audio play and no decode failures; it does not establish the sound of every clip.
