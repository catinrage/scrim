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

- [x] **SH.1 UI kit** (the parts the menu needs) (`src/ui/kit/`): tokens; button, list, card, tabs, slider, toggle, select, key cap, modal, toast,
  tooltip; focus and navigation for keyboard and gamepad; UI sounds; transitions. The existing form controls move
  onto it.
- [x] **SH.2 Main menu with a live backdrop.** Play → the games (from the mode registry: each mode declares its menu
  title, blurb and backdrop) → setup (map, bots, difficulty, time of day, weather) → start. Settings. Quit (desktop
  app). Later entries appear when they exist: Join a server, Replays. The backdrop is a match with no local player.
  Until the owner approves the look it shows only with `?menu=1`; then it becomes the front door for a URL without
  game options. URLs with options (and the screenshot harness) keep opening the match directly.
- [x] **SH.3 Session lifecycle:** start, leave and change a match inside the page, with the renderer and its programs
  kept (`Game.dispose()`, a small shell state machine: boot → menu → loading → playing ⇄ paused → results → menu).
  Done with M4.9 (decomposing `Game`) and after the network spike, which shapes the local/remote driver split.
- [x] **SH.4 Settings:** one registry of settings (each a definition: id, type, range, default, label, tab, apply),
  read by the settings page and by the console as cvars. Tabs: Video, Audio, Controls (rebinding from the input map),
  Game, Accessibility. Changes apply live to the scene behind. While paused the world's sound is held but a UI bus
  stays live, and moving a volume slider plays a short preview on that channel.
- [x] **SH.5 Console** (the backquote key; `track/shell-console`): commands and cvars as definitions, autocomplete, history, scrollback, the
  game log. Sandbox actions are commands (give, bots, time, weather, map, mode, restart…) that go through the same
  path as the sandbox panel, and through `SimAction`s once M3.1 lands; later `connect` and `rcon`. No sandbox commands
  in competitive modes (D22).
- [x] **SH.6 Pause, results and loading** restyled on the kit: resume, settings, restart, back to the main menu, quit.
  The loading screen says when it is preparing shaders for the first time (about 50 s once on a cold driver cache,
  since the renderer guard builds and probes every program before play). Once the main menu is the front door, only
  the required programs are built before it; the optional ones build while the menu is up, and Start waits for the
  rest.
- [x] **SH.7 Desktop bridge:** quit, window mode (windowed, borderless, fullscreen), through a minimal preload API.

## Status (2026-10-02)

- **SH.1 (as far as the menu needs) and SH.2 are on `main`** (first behind `?menu=1`; the first screen since D25). The
  owner saw the stills and called the work promising; the look still needs an explicit yes before it becomes the front
  door and goes on to the other screens.
- The face is **Tektur** (SIL OFL, one variable woff2, about 26 KB): straight strokes with 45° cut corners, like the S
  logo. The gold is `--k-gold: #fcc137`. The kit is `src/ui/kit/` (tokens, button, list, option, nav, sounds,
  transitions; README beside it); the menu is `src/ui/shell/`.
- The backdrop is a match with no local player (`GameOptions.backdrop`): a director moves the camera on a looped path,
  eases the hour and cuts between cameras; each mode names its camera in `ModeHud.menu`; the scene is data
  (`MENU_STAGE` in `src/client/looks/backdrops.ts`: night, thin mist). The setup's time and weather rows preview live.
- **SH.3 is on `main`** (`track/shell-session`, 2026-10-02): with `?menu=1` the whole loop works inside the page —
  menu → match → pause or results → menu — on a pure state machine (`src/client/session/machine.ts`: boot → menu →
  loading → playing ⇄ paused → results → menu) carried out by `Session`. `Game.dispose()` releases the loop, controls,
  every system, the sim's listeners, the UI and the match's audio; the renderer, programs, input and audio engine
  survive. A new client system joins by returning its release from `attach` or by using `ctx.scope`. A leak test of
  20 matches holds every count constant from the second cycle. On the app's Vulkan backend the menu shows at 3.85 s
  on 46 programs and the other 10 build behind it. Menu → match takes 1.6 s, match → menu 2.2 s. Without `?menu=1`
  the page still boots straight into the URL's match, and "Main menu" and the results actions do not show.
- **Left for the next pieces:** the kit parts the menu did not need (card, tabs, slider, toggle, modal, toast,
  tooltip) and moving the old form controls onto it; Start still reloads the page (SH.3) and Settings is the old page
  (SH.4); the hour easing dispatches an action per frame (one eased action is better); the version line needs a
  build-time number; a gamepad was never tried on hardware; the games level, two of the four cameras and the motion
  were never looked at by eye.

- **The menu is the first screen (D25), and SH.4, SH.6 and SH.7 are on `main`** (`track/shell-settings`, 2026-10-02).
  A page without game options opens on the menu; a URL that names a mode, a map or bots opens that match; `menu=0`
  and `menu=1` force either (`src/ui/shell/gate.ts`).
  - **Settings:** one registry (`SETTINGS` in `src/client/config/registry.ts`; definitions in `defs-page.ts`,
    `defs-controls.ts`, `defs-sandbox.ts`) read and written through a `SettingsHost` (`list`, `get`, `set`, `reset`,
    `resetAll`, `isDefault`, `on`, `fields`, `bindings`). A setting is a definition: id, type, range, default, label,
    tab, scope (the player's or the match's) and what applies it. The page (Video, Audio, Controls with rebinding,
    Game, Accessibility) and the sandbox panel's rows are drawn from it; the console reads the same list as its
    variables. Changes apply live to the frame behind.
  - **Sound while paused:** the world's sound is held, the interface's bus stays live, and moving a level plays a
    short preview on that level's bus.
  - **Pause and results** in the look, over the held frame, blurred: Resume, Settings, Restart, Main menu, Quit. The
    loading state says so when shaders are prepared for the first time. The old form controls sit on the kit; the
    notice of effects that are off is the kit's toast.
  - **Desktop bridge** (`window.scrimDesktop`, the game's page alone): `quit`, `windowMode`, `setWindowMode`,
    `onWindowMode`; what a page can make the app do is bounded on the app's side.
  - **Keys:** a screen claims its keys before the game sees them (`Input.claimKeys`): a menu's key is never also the
    game's.
  - **Decided by the lead:** the three window modes stay (windowed, borderless, and fullscreen as a borderless window
    that minimises when it loses focus: what a player expects of the word); a content security policy for
    `app://scrim` goes with the build clean-up; the `ui-panel` and `ui-hud` scenarios' old failures go to the same
    small task.
  - **Left:** the results' score bar keeps the old HUD face (with the console's branch); the build number in the
    version line; a gamepad was never tried on hardware.
- **The console is on `main`** (`track/shell-console`, 2026-10-02): the backquote key drops it from the top over
  anything, in the look (the face for its lines is Martian Mono, SIL OFL, one 10.5 KB woff2; gold for what was typed;
  an answer, a warning and an error are three prints; the list of completions is part of the same sheet).
  - **Every setting is a variable** by its id, read and set through the settings host; a match's setting travels as
    an action and is refused to whoever is not the match's operator.
  - **A command is a definition** (`src/client/console/commands/`, one `define({ id, group, may, args, help }, run)`
    in its group's file): arguments are read by their kinds (`args.ts`), which also give the completions; a command
    changes the game only by an action (`c.ask`), the settings or the session. The groups `sandbox` and `debug` are
    the operator's alone and absent where the mode has `tools: false`.
  - **Commands:** help, find, clear · bind, unbind · map, mode, restart, menu, quit, record, replay · give, refill,
    spawn, despawn, bots, control, reset, time, moonlight, slowmo, weather · hitboxes, rays, occlusion, stats ·
    connect, disconnect.
  - **Heist's own scene** stands behind its menu entry: the director changes the backdrop's match when the
    highlighted mode's camera is on another map (the Depot at night, a guard in a lamp's pool).
  - **The final score** over the results wears the look (names in team colours, Tektur figures, the winner in gold).
  - **Decided by the lead:** every match is recorded from its first tick, and `record` keeps the tape (today it
    restarts the match, because a replay begins at tick 0) — with the replay screen. The server itself must refuse a
    sandbox action where the mode has `tools: false`, whoever asks: today only the console and the panel honour it —
    before Strike's competitive mode, with M8b's hardening. `src/client/session/session.ts` (666 lines since joining
    landed) is split with the replay screen.
- **Next:** a replay screen (the tapes kept as files, a list, play, scrub, share), with spectating (D23).

## Order

1. SH.1 and SH.2 first (`track/shell-menu`): they set the look. The owner reacts to it before the style goes further;
   the in-game HUD keeps its present faces until then.
2. SH.3 after the network spike reports.
3. SH.4–SH.7 in parallel once 1 is approved and 2 has landed. (SH.4, SH.6 and SH.7 landed together; SH.5 follows
   on the registry they brought.)

## Acceptance

- From the desktop app's first screen a player picks a game and a map, plays, pauses, changes a setting and a key,
  returns to the menu and starts another match, without a reload and without touching the URL.
- Every screen is usable with a keyboard alone and with a gamepad alone.
- The console can do everything the sandbox panel can.
- Screenshots of each screen at 1280 × 720 and at 4K show no overflow.
