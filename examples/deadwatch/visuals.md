# Deadwatch visual evidence

Deadwatch extends Scrim's existing interface and procedural game rendering. It does not establish a separate design system. The industrial quarantine setting belongs to this arena, not to every custom game.

## Incumbent system retained

- [UI kit tokens](../../src/ui/kit/tokens.css) supply ink, bone, gold, Tektur display text, Jost body text, responsive screen units and easing. The script screen inherits `.kit`; it does not redefine these tokens.
- The quartermaster extends the [Strike buy list](../../src/ui/buy-menu.ts) pattern: ink surfaces, category tabs, selectable name/price rows, refusal feedback and keyboard controls while the match continues. The expansion makes it a broad planning panel with a fixed header, inspector and footer.
- Equipment inspection uses the same `iconOf`/`glyphSvg` path as the [armour HUD](../../src/ui/armour-hud.ts), preserving authored item silhouettes.
- [Script screen styles](../../src/ui/css/script-screen.css) use square controls, hairline dividers, gold selection and focus, and alarm red for an active breach. Surface opacity and soft shadows keep the live arena visible behind the panel.
- Wave and panel titles use the display face; descriptions and controls use the text face. Tabular numerals stabilize the wallet, enemy count and countdown. Reduced motion keeps announcements visible for five seconds without the reveal animation.

## Current extension: Operatives

[The Operatives contract](../../.impeccable/briefs/deadwatch-operatives.md) adds paid, mortal squadmates through the same planner and live HUD. [ScriptScreen](../../src/ui/script-screen.ts) exposes an **Operatives · used/5** HUD button and planner tab; during an active wave **B · Operatives** opens squad command directly. The [client system](../../src/client/systems/script-screen.ts) keeps the match running while the panel owns input. Other planning pages are disabled during a wave, and the footer names the live roster, orders and close controls.

[ScriptSquad](../../src/ui/script-squad.ts) places a scrolling roster, public tactical map and scrolling equipment inspector side by side. Rows show health, order and commander; **All my Operatives** selects only the player's hires. Follow me, Call close, Hold position and Defend area remain visible at 800×450. Defence placement supports a map click or arrow keys and Enter, with an armed marker and visible area ring. The map draws public geometry, the human commander and friendly Operatives; it receives no hidden enemy positions.

[Squad styles](../../src/ui/css/script-squad.css) inherit the existing ink, bone, gold, Tektur/Jost, square controls and hairline rules. The hire button uses ink text on gold, selected rows and focus use the incumbent gold, and local teal marks allied units and defence areas. These map cues do not introduce global tokens. Header, page tabs, Close and planning actions stay outside the internal scrolling. No raster production assets were added.

[Operative rules](operatives.ts) make the visible ownership meaningful: hiring costs a fixed 10,000 salvage, with **five living units shared across the whole co-op squad**. Each commander pays for and commands their own real AI soldiers. Death permanently removes a hire and its equipment for that run; human survivors alone determine a wipe. Give/Take uses the actual item UID within 3 m and a clear line, preserving ammunition and batteries; occupied weapon/armour slots swap when the previous item fits, and consumables transfer one unit at a time. Failed requests leave both inventories unchanged. The panel shows distance and server-confirmed refusal feedback.

The dedicated **Command** branch adds 10 nodes to the shared talent graph, bringing the planner to **76 talents across seven branches**. Its health, damage, resistance, reload, accuracy, regeneration, armour, movement and supply effects apply to the commander's existing and future units. The 24-module graph, 103 armory offers and 19 infected entries remain. The Builder's kit is now explicitly gated by **Masterwork**, with its requirement link retained. The [game guide](README.md) records the mechanics; the captures below establish only their shown visual states.

## Current Operatives evidence

See the [quality and evidence record](../../.impeccable/briefs/deadwatch-operatives-quality.md). Six captures were used across two intended rounds, exhausting the owner's capture cap. An initial small capture opened Armory after fixture rate limiting, and the initial combat image showed survivors after wave clear; both are superseded. The hire button contrast was corrected in the single visual batch. Entrance motion was disabled for the final fixtures. The three required files below were validated and opened once by the build thread; this documentation checked source and supplied records without reopening them or taking captures. They precede the later disabled-control correction described below. The detector ran once and returned `[]`.

| Capture | Evidence |
| --- | --- |
| [squad-1280.png](../../.impeccable/review/deadwatch-operatives/squad-1280.png) | Final 1280×720 preparation view. Three real hires reduce a staged wallet from 100,000 to 70,000 salvage. An actual Give action transfers the starter Nova to selected Rook, retaining its 8 / 32 ammunition. Roster, tactical map, orders and equipment appear together; lower inventory content scrolls. |
| [live-800.png](../../.impeccable/review/deadwatch-operatives/live-800.png) | Final 800×450 active-wave squad panel with five hires. The body measures 776×221.36 with no document overflow. The four order controls, Close, accurate live footer and focused defence marker are visible. The armed marker establishes the placement affordance, not a completed network defence order. |
| [combat-1280.png](../../.impeccable/review/deadwatch-operatives/combat-1280.png) | Final 1280×720 combat scene using actual procedural Operative/infected bodies and soldier AI. A staged 10,000-HP brute and human god mode keep the inspection scene alive. This establishes the shown models and combat state, not natural wave balance. |

Browser runs reported no page or primary-renderer failures; failed fixture assertions are not counted as successful captures. Command branch navigation and both graphs' 100 combined nodes have DOM evidence, without a separate graph screenshot. Focused checks covered ownership, shared cap, price, mortality, human wipe/reset, live AI navigation/firing, exact inventory exchanges, talents and SDK boundaries. The Call close regression establishes a stop within 3 m after removing its lateral formation offset; the previous offset stopped at 3.0444 m. Integrated checks for that correction at `72d14c2f` passed type checking, 6,950 tests and production build.

The fresh full finish review accepted the three captures as valid and requested one material fix: disabled squad controls retained their enabled appearance. The correction at `3fc83311` gives disabled hire, order and inventory buttons a dark background, readable bone-soft text and a dashed border. With the six-image cap exhausted, the correction uses [computed-style, contrast and DOM evidence](../../.impeccable/review/deadwatch-operatives/disabled-controls.json) instead of another capture or detector. At 800×450, the enabled hire measures 12.16:1 contrast; actual mid-wave recruitment and 7.5 m handover refusals show disabled controls at 6.85:1 with no document overflow. A manually disabled order verifies that CSS treatment only; ownership authority remains covered by tests.

The subsequent **ship** verdict scores that sole disabled-control fix resolved, with enabled styles preserved. This is a verdict on the listed fix using source and runtime evidence under the capture cap; it is not post-fix visual inspection or a new whole-surface approval. The exact-code merged check at `6cac29a7` passed full type checking, 6,950 tests and the production build.

## Field-guide extension history: infected and defences

[The preceding field-guide contract](../../.impeccable/briefs/deadwatch-field-guide.md) extended the existing planner without changing its visual system. At its finish it had 103 armory offers, 66 talents, 24 upgrades and an **Infected · Field guide** tab with 19 entries. Operatives supersedes the talent count and adds squad command; the co-op crew of up to four and the run's 23:00 start with moonlight .30 remain.

[ScriptBestiary](../../src/ui/script-bestiary.ts) puts a scrollable roster beside a large model stage and independently scrollable notes. Known entries show their introduction wave, statistics, traits, weaknesses and counterplay before strengths. [ActorPreview](../../src/ui/actor-preview.ts) uses the shared soldier rig, actor palette, equipment models and WebGL renderer under studio light, viewed from the game's overhead perspective. The live result is copied into the visible canvas; it is not an authored raster. Dragging, the focused model's left/right keys and **Rotate model** turn the actor. A failed preview leaves an explanation and the tactical notes available.

[Field-guide data](field-guide.ts) reveals an entry only after its introduction wave has been cleared in the current run. Unknown entries send only an opaque id and locked status, show question marks, and expose no name, model or tactical notes. [Guide styles](../../src/ui/css/script-bestiary.css) reuse the incumbent ink, bone, gold, typography and focus treatment. The header, tabs, Close control and planning action remain outside internal scrolling. The guide's footer now names its actual controls: roster navigation, model dragging, note scrolling and B to close; the guide has no purchase action.

That extension established the fixed 45-second planning break, early start without extension, wave-clear healing, eight non-blocking light/support/sentry plans, infected attacks on installations, curated 5% loot drops and the Crimson mother's runner births within shared population limits. Its 20,000-salvage Builder's kit is now additionally gated by Masterwork, as described above. The captures below retain evidence for those earlier visual additions.

## Field-guide evidence history

See the [historical quality and evidence record](../../.impeccable/briefs/deadwatch-field-guide-quality.md). Six initial captures across two inspection rounds were followed by one reviewer-required replacement for entrance clipping and one three-capture round for the reviewer's sole material fix, incorrect footer instructions. The files below are that extension's final replacements, inspected once by its build agent. They were not reopened for Operatives. Its detector ran once and returned `[]`; no production raster assets were added.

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

The finish reviewers use supplied captures, code and runtime evidence, without a browser. Static captures establish the shown layout and appearance, not every animation, order, transfer type, graph node or countdown state. Operatives has no separate screenshot of the Command graph or a completed defence order. Full-map readability and wave balance were not independently observed. The historical planner desktop log reports one audio play and no decode failures; it does not establish the sound of every clip. Existing audio provenance remains unchanged.
