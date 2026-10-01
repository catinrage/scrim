# Shell — the front end: main menu, pause, settings, console

> Part of the [Scrim plan](../README.md). Written by the lead on 2026-10-01, at the owner's request: "we are gonna need
> a solid and stunning (visually) main menu, pause menu, settings page, console, …". The earlier plan had the pieces
> scattered (a UI kit, key rebinding in M5.2, an admin console in M9.2, cvars in M10) and no owner for the whole.

## What exists today

- The page opens straight into a match chosen by URL options; changing the mode or the map reloads the page
  (`src/ui/mode-picker.ts`).
- A pause and settings menu (`src/ui/menus.ts`, `css/menus.css`, `form.ts`), the sandbox panel (F1), a loading screen
  (`loading-screen.ts`, `boot-overlay.ts`); settings saved by `src/ui/prefs.ts`.
- Design tokens in `src/styles.css`: ink and amber; the faces Cinzel (display) and Jost (text), bundled in `src/ui/fonts`.
- Missing: a main menu, a console, key rebinding, changing match without a reload, UI sounds.

## Direction: the game is the backdrop

- **The engine's look is the brand.** Behind every shell screen runs the game's own renderer: a quiet scene, a slow
  camera, lamps and weather alive. The main menu sits over it on a dark gradient; the pause menu dims and blurs the
  frame it paused.
- **Style: a night-ops field manual.** Near-black ink, the sand gold of the S logo as the one accent, bone text; a
  condensed, angular display face that echoes the logo, Jost for text; thin rules, small coordinates and labels like
  print on kit; a little grain. Strong hierarchy by scale, not by boxes. No generic card grids.
- **Designed states and motion:** every control has hover, focus, active and disabled states; short transitions that
  show where you came from and where you went; reduced motion respected; quiet synthesized UI sounds.
- **Solid:** keyboard, mouse and gamepad everywhere; 1280 × 720 up to 4K with no overflow or layout shift; nothing
  blocks the frame loop.

## Pieces

- [ ] **SH.1 UI kit** (`src/ui/kit/`): tokens; button, list, card, tabs, slider, toggle, select, key cap, modal, toast,
  tooltip; focus and navigation for keyboard and gamepad; UI sounds; transitions. The existing form controls move
  onto it.
- [ ] **SH.2 Main menu with a live backdrop.** Play → the games (from the mode registry: each mode declares its menu
  title, blurb and backdrop) → setup (map, bots, difficulty, time of day, weather) → start. Settings. Quit (desktop
  app). Later entries appear when they exist: Join a server, Replays. The backdrop is a match with no local player.
  Until the owner approves the look it shows only with `?menu=1`; then it becomes the front door for a URL without
  game options. URLs with options (and the screenshot harness) keep opening the match directly.
- [ ] **SH.3 Session lifecycle:** start, leave and change a match inside the page, with the renderer and its programs
  kept (`Game.dispose()`, a small shell state machine: boot → menu → loading → playing ⇄ paused → results → menu).
  Done with M4.9 (decomposing `Game`) and after the network spike, which shapes the local/remote driver split.
- [ ] **SH.4 Settings:** one registry of settings (each a definition: id, type, range, default, label, tab, apply),
  read by the settings page and by the console as cvars. Tabs: Video, Audio, Controls (rebinding from the input map),
  Game, Accessibility. Changes apply live to the scene behind. While paused the world's sound is held but a UI bus
  stays live, and moving a volume slider plays a short preview on that channel.
- [ ] **SH.5 Console** (the backquote key): commands and cvars as definitions, autocomplete, history, scrollback, the
  game log. Sandbox actions are commands (give, bots, time, weather, map, mode, restart…) that go through the same
  path as the sandbox panel, and through `SimAction`s once M3.1 lands; later `connect` and `rcon`. No sandbox commands
  in competitive modes (D22).
- [ ] **SH.6 Pause, results and loading** restyled on the kit: resume, settings, restart, back to the main menu, quit.
  The loading screen says when it is preparing shaders for the first time (about 50 s once on a cold driver cache,
  since the renderer guard builds and probes every program before play). Once the main menu is the front door, only
  the required programs are built before it; the optional ones build while the menu is up, and Start waits for the
  rest.
- [ ] **SH.7 Desktop bridge:** quit, window mode (windowed, borderless, fullscreen), through a minimal preload API.

## Order

1. SH.1 and SH.2 first (`track/shell-menu`): they set the look. The owner reacts to it before the style goes further;
   the in-game HUD keeps its present faces until then.
2. SH.3 after the network spike reports.
3. SH.4–SH.7 in parallel once 1 is approved and 2 has landed.

## Acceptance

- From the desktop app's first screen a player picks a game and a map, plays, pauses, changes a setting and a key,
  returns to the menu and starts another match, without a reload and without touching the URL.
- Every screen is usable with a keyboard alone and with a gamepad alone.
- The console can do everything the sandbox panel can.
- Screenshots of each screen at 1280 × 720 and at 4K show no overflow.
