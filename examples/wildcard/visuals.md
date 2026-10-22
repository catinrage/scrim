# Wildcard visual extension

Experience mode inside Scrim's existing procedural world. The player needs to recognize the current game and
its loadout within the four-second countdown, then keep attention on the fight. The main-menu kit, renderer,
soldiers, weapons, fonts and announcer remain the visual authority.

## Direction contract

THESIS: a combat circuit where every round changes both the weapon and the place. Twenty-two physical arenas have
different routes and material silhouettes; the player never enters an empty square with a renamed weapon.

OWN-WORLD: preserve Scrim's ink, bone, gold, Tektur/Jost typography and procedural materials. Courts use grass,
brick and limestone; industry uses grates, containers and pipe islands; the night stages use real practical lights.

STORY: read the new game and kit, wait for the countdown, fight alongside seven teammates, spectate after death,
then receive the next card. Result announcements leave the arena visible.

FIRST VIEWPORT: a card table at top center. The team tiles carry the series score and a diamond pip for each
player standing; the clock is a small card on its end between them; under them lies the round's game as a bone
playing card (corner index, name, arena), with the status and, before the fight, the rule on a pool of shade —
no panel. Radar and weapon UI retain their normal corners.

FORM: the mode bar's `wildcard` dress (`src/ui/css/mode-wildcard.css`), fed by the script's public `deal`. (It
replaced, on 2026-10-22, a top-anchored script panel the owner found too big.) No new visual world or
concept roll applies to this extension. The Circuit is code-authored geometry, with no raster assets or comps.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md,
and every shipping raster carrying its provenance. Existing global design files stay untouched for this extension.

## Extension handoff

Final finish-review disposition: **ship**. The three required fixes were resolved: team counters remain above the
rules panel, the duplicate round ribbon no longer clips, and the night crossing has practical illumination.
The review detector returned no findings (`/tmp/scrim-wildcard-design-findings.json`).

Documentation comparison checked `src/ui/kit/tokens.css`, `src/ui/css/script-widgets.css`,
`src/client/looks/mode-hud-wildcard.ts`, `src/maps/wildcard.ts` and `src/maps/wildcard-stages.ts` against these captures:

- `/tmp/scrim-wildcard-settled-shots/wildcard-compact-00-compact-rules.png` — 800×450. Both 8-player counters are
  unobscured, the full HE rule wraps inside the panel, and the normal radar, vitals and weapon UI retain their corners.
- `/tmp/scrim-wildcard-final-shots/wildcard-compact-01-compact-night.png` — 1280×720. Photon Array's opposed
  floodlights expose the crossing and cover edges while the central shadows preserve the night setting.

The extension uses the incumbent ink (`--k-ink`), bone (`--k-bone`) and gold (`--k-gold`) tokens, Tektur display
and Jost text stacks, hairline rules and the existing height-scaled UI unit. Arena geometry uses established
procedural stone, paving, grass, brick, metal, concrete and timber materials, with existing props and lighting.
No new brand, global design-system change, comps or shipping raster assets were introduced; raster provenance is
therefore not applicable. This comparison completes the extension documentation handoff; root `DESIGN.md`,
`PRODUCT.md` and `.impeccable` state remain untouched. `PRODUCT.md` still contains pre-existing Deadwatch-specific
operating context, which is outside this extension's scope. Play, server, operator and deck documentation is in
[README.md](README.md).
