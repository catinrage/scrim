# Deadwatch visual evidence

Deadwatch extends Scrim's existing interface and procedural game rendering. It does not establish a separate design system. The industrial quarantine setting belongs to this arena, not to every custom game.

## Incumbent system retained

- [UI kit tokens](../../src/ui/kit/tokens.css) supply ink, bone, gold, Tektur display text, Jost body text, responsive screen units and easing. The script screen inherits `.kit`; it does not redefine these tokens.
- The quartermaster extends the [Strike buy list](../../src/ui/buy-menu.ts) pattern: ink surfaces, category tabs, selectable name/price rows, refusal feedback and keyboard controls while the match continues. The expansion makes it a broad planning panel with a fixed header, inspector and footer.
- Equipment inspection uses the same `iconOf`/`glyphSvg` path as the [armour HUD](../../src/ui/armour-hud.ts), preserving authored item silhouettes.
- [Script screen styles](../../src/ui/css/script-screen.css) use square controls, hairline dividers, gold selection and focus, and alarm red for an active breach. Surface opacity and soft shadows keep the live arena visible behind the panel.
- Wave and panel titles use the display face; descriptions and controls use the text face. Tabular numerals stabilize the wallet, enemy count and countdown. Reduced motion keeps announcements visible for five seconds without the reveal animation.

## Current extension: field guide and defences

[The field-guide contract](../../.impeccable/briefs/deadwatch-field-guide.md) extends the existing planner without changing its visual system. [ScriptScreen](../../src/ui/script-screen.ts) now has 103 armory offers, 66 talents, 24 upgrades and an **Infected · Field guide** tab with 19 entries. The co-op crew of up to four and the run's 23:00 start with moonlight .30 remain in place.

[ScriptBestiary](../../src/ui/script-bestiary.ts) puts a scrollable roster beside a large model stage and independently scrollable notes. Known entries show their introduction wave, statistics, traits, weaknesses and counterplay before strengths. [ActorPreview](../../src/ui/actor-preview.ts) uses the shared soldier rig, actor palette, equipment models and WebGL renderer under studio light, viewed from the game's overhead perspective. The live result is copied into the visible canvas; it is not an authored raster. Dragging, the focused model's left/right keys and **Rotate model** turn the actor. A failed preview leaves an explanation and the tactical notes available.

[Field-guide data](field-guide.ts) reveals an entry only after its introduction wave has been cleared in the current run. Unknown entries send only an opaque id and locked status, show question marks, and expose no name, model or tactical notes. [Guide styles](../../src/ui/css/script-bestiary.css) reuse the incumbent ink, bone, gold, typography and focus treatment. The header, tabs, Close control and planning action remain outside internal scrolling. The guide's footer now names its actual controls: roster navigation, model dragging, note scrolling and B to close; the guide has no purchase action.

The fixed planning break is 45 seconds, with early start and no extension. Wave clear restores full health. The 20,000-salvage builder's kit exposes eight functional light, support and sentry plans, excluding walls and other blocking plans. Infected attack threatening or obstructing installations. Each infected death has a 5% chance to drop an item from the curated non-elite loot pool. The wave-22 Crimson mother periodically births fast red runners within the shared population limits. These mechanics are documented in the [game guide](README.md); the captures below establish only their shown visual states.

## Current field-guide evidence

See the [quality and evidence record](../../.impeccable/briefs/deadwatch-field-guide-quality.md). Six initial captures across two inspection rounds were followed by one reviewer-required replacement for entrance clipping and one three-capture round for the reviewer's sole material fix, incorrect footer instructions. The files below are the final replacements, inspected once by the build agent. This documentation checked the implementation and supplied evidence without taking or reopening captures. The detector ran once and returned `[]`; no production raster assets were added.

| Capture | Evidence |
| --- | --- |
| [mother-1280.png](../../.impeccable/review/deadwatch-field-guide/mother-1280.png) | 1280×720 guide staged after cleared wave 22 with 25,000 salvage. The selected Crimson mother uses the real actor renderer; model readiness was reported true. Roster, model, counterplay notes, corrected footer and planning controls are visible together. Notes intentionally scroll. |
| [defences-1280.png](../../.impeccable/review/deadwatch-field-guide/defences-1280.png) | 1280×720 combat scene with a staged mother and real friendly installations near the player, under god mode for inspection. Physical structures, live firing/destruction effects and the radar are visible. This does not establish natural balance or every plan's appearance. |
| [unknown-800.png](../../.impeccable/review/deadwatch-field-guide/unknown-800.png) | 800×450 guide with all 19 entries unknown. The 776×220.42 panel has no document overflow; question marks, the complete explanation, Close, corrected footer and Start next wave are visible. Entrance motion is disabled in the fixture; the hidden model reveals no actor. |

Browser evidence reported no page errors or primary-renderer failures. Focused checks passed 89 tests covering game/co-op, new mechanics, radar, frame construction, building combat, content lint and shader budgets. The integrated `bun run check` at `53acc16a` passed type checking, 6,936 tests and the production build. Mechanics tests separately establish claw damage against a blocking depot, ranged attacks against a sentry, repeated runner births and population limits. No small-window capture of a revealed model was taken; its responsive stage uses the same canvas and measures its bounds at draw time.

The full finish review accepted the field guide and named one material fix: the footer still described shop controls. The subsequent **ship** verdict scored that fix resolved in both guide captures. That verdict pass covers the listed fix; it is not a second whole-surface review.

## Planner expansion history: district and build planning

[The earlier expansion contract](../../.impeccable/briefs/deadwatch-evolution.md) kept the incumbent world. That expansion presented 101 searchable, categorized offers, a 66-node insight graph across six paths with six hybrid nodes, and a separate 24-module salvage graph across Arms, Control, Vitals and Systems. Equipment and module requirements link directly to the named talent. Both graphs reuse [ScriptTalents](../../src/ui/script-talents.ts); branch navigation, dependency links, rank marks and earned/available/locked states communicate build choices. The six branch colors are local strategy cues, not new global accent tokens.

[Planner styles](../../src/ui/css/script-talents.css) keep the page navigation, funds and planning actions outside the scrolling content. The selected-node inspector stays beside the graph. At 800×450 the equipment glyph is hidden to preserve room for requirements and purchase controls; authored equipment glyphs remain in use at larger sizes. Search, branch jumps, background dragging, arrow selection and Enter use the shared controls.

[Quarantine](../../src/maps/quarantine.ts) is now 82×70 m, with connected interiors, freight sidings, triage, gardens and utility works. [District details](../../src/maps/quarantine-details.ts) use existing materials, props and sparse lanterns. The run starts at 23:00 with moonlight .30, raised slightly for clearer unlit paths. [Infected looks](../../src/client/looks/deadwatch-actors.ts) vary body shape, clothing, headgear and equipment through the existing procedural actor system. No new raster production assets were introduced; existing audio provenance remains in the [Deadwatch manifest](../../assets/sounds/deadwatch/manifest.json).

## Planner expansion evidence

Six screenshots were used across two rounds for that expansion. Its final three below were inspected once during that documentation pass; they were not reopened for the field-guide extension. The first round exposed streetlight glare, small-window text and inspector icon overlap; the final round followed their correction. See the [historical quality and evidence record](../../.impeccable/briefs/deadwatch-evolution-quality.md).

| Capture | Evidence |
| --- | --- |
| [district-1280.png](../../.impeccable/review/deadwatch-evolution/district-1280.png) | Final 1280×720 local combat view: real wave-14 infected were staged near the camera, with god mode for inspection. Pools of warm light, dark surroundings, material surfaces and weapon effects remain visible. It is not a survey of the entire district. |
| [talents-1280.png](../../.impeccable/review/deadwatch-evolution/talents-1280.png) | Final 1280×720 planner after actual purchases: Steady hand 2/3 and Killer instinct 1/3, 11 insight and 5% critical chance. Connected forks, branch navigation, selected-node inspector, purchase feedback and both planning actions are visible. The viewport intentionally shows part of the scrollable graph. |
| [armory-800.png](../../.impeccable/review/deadwatch-evolution/armory-800.png) | Final 800×450 planner: search narrows the armory to Stormcaller staff, its row and inspector name Storm rite, and the disabled purchase explains the requirement. Funds, category navigation, feedback and planning actions fit within the panel. |

That expansion's final runtime logs (`/tmp/scrim-deadwatch-evolution-final-desktop.log` and `/tmp/scrim-deadwatch-evolution-final-small.log`) record hour 23/moon .08, the talent purchase sequence (insight 14→11, critical chance 5%), and the requirement link opening `storm-rite`. The .08 moon value is historical; current main and this extension use .30. At 800×450 both graph viewports measured 512×220 with a 264×220 inspector and no document overflow. A real Vitality module purchase changed salvage 6000→5550, rank to 1 and health capacity to 125 while insight stayed 14; its action remained above the footer. The module graph has DOM and purchase evidence, not a screenshot. These logs are local session evidence, not packaged assets. That expansion's finish review returned **SHIP** with no material fixes.

## Original-release review history

These earlier captures in `.impeccable/review/` describe the original Deadwatch release, before the larger district and planner. Its six-capture review budget was separate from this expansion. They remain history, not current visual references.

| Capture | Historical evidence |
| --- | --- |
| `deadwatch-arena-1280.png` | Original 1280×720 active wave: centered wave/enemy status and upper-right salvage left the combat area visible; local lighting revealed the earlier industrial arena and infected. |
| `deadwatch-shop-800.png` | Original release's final 800×450 shop: wallet and countdown sat above the panel. The medkit purchase changed salvage 300→190, and Start next wave fit in its footer. The expansion supersedes this layout. |
| `deadwatch-shop-first.png` | Superseded early original-release 1280×720 capture: excessive depot light and proximity to the wave header prompted that release's lighting and placement corrections. |

## Scope and limits

The incumbent kit deliberately coexists with the older in-game HUD tokens; that split is documented in `tokens.css` and visible in the radar, vitals and weapon display. This extension preserves it. Local success/danger notice colors, branch colors and arena markers are feedback for this surface. `PRODUCT.md` is preserved; root `DESIGN.md` and `.impeccable/design.json` were already absent and remain so. The existing product Platform field says `web`, while its prose and AGENTS.md identify Windows desktop as primary; this documentation does not resolve that metadata discrepancy.

The finish reviewers used supplied captures, code and runtime evidence, without a browser. Static captures establish the shown layout and appearance, not every animation, category, graph node or countdown state. Full-map readability and wave balance were not independently observed. The historical planner desktop log reports one audio play and no decode failures; it does not establish the sound of every clip. Existing audio provenance remains unchanged.
