# Scrim

![Scrim's main menu](docs/media/main-menu.png)

*Formerly Echo Strike.* A top-down tactical shooter in the spirit of CS2D, drawn the way Sonic Sense is drawn: the same
overhead perspective camera, walls rising in 3D, procedural materials and characters, real-time light and shadow, and
cinematic post-processing.

This is the **sandbox prototype** described in [PLAN.md](PLAN.md), growing into a combined-arms sandbox
([docs/ROADMAP.md](docs/ROADMAP.md)): guns, grenades, bots, and the effects that make it feel good, on **Dust Valley**
— a 192 × 128 m desert valley built for the vehicles to come — or the original **Dust Yard** (`?map=dust-yard`). Code
layout and contracts are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); what is built, bullet by bullet, is in
[docs/plan-status.md](docs/plan-status.md).

## Run

```bash
bun install
bun run dev        # http://localhost:3000 (desktop browser with WebGL2)
```

The page opens on the **main menu**: pick a game, set its ground and start; Settings, and in the desktop app Quit.
A URL that names a match — a mode, a map, bots, any of the options below — opens that match directly, as before, and
"Main menu" in its pause menu leads to the menu from there. `?menu=0` opens the default match with no other option;
`?menu=1` opens the menu whatever else the URL names.

URL options: `?bots=3v3` (bot teammates v enemies, default `0v1`), `?ai=0` (bots stand still), `?map=dust-yard` (the
first map, 64 × 48 m), `?map=test-yard`, `?difficulty=easy|normal|hard|expert` (the bots' skill, default Normal),
`?solid=0` (soldiers pass through each other), `?noreload=1` (magazines never run dry); game modes: `?mode=tdm` (Team Deathmatch) or `?mode=dm` (Deathmatch),
with `?limit=N` (the kills that win) and `?minutes=M` (the time limit) — e.g. `?mode=dm&limit=10`. Both open on the
Dust Yard arena (`&map=dust-valley` for the big valley).

## Host and join

A match can run in a server process of its own, and players join it by its address — no account, no list of servers.

**With a friend, from the desktop app:** Main menu › **Host a game** — pick the game, set the seats a side, the most
players and the port (4477), press Host; Windows asks once whether the server may be reached through its firewall:
allow it. The pause menu (Esc) then shows the address to give — the PC's own on its network, with a Copy (several,
when it is on several networks). The friend opens Main menu › **Join
a server**, types that address, and picks the same side. Leaving the match, or closing the app, ends the game for
everyone in it. Over the internet the friend needs the host's public address, and the port forwarded to the
host's PC on its router, TCP and UDP (with TCP alone the game still plays: without its datagram lane, less smoothly
when the connection loses).

```bash
bun run server                                   # Team Deathmatch on Dust Yard, five seats a side, port 4477
bun run server --port=4500 --mode=tdm --map=dust-yard --bots=3v3 --max-players=6 --name="Friday night"
bun run server:build                             # the server as a program: release/server/scrim-server.exe (Windows), scrim-server (Linux)
```

- **Host.** The server steps the match at 64 Hz, starts the next when one ends, and logs who comes and goes and what
  its ticks take. Every seat is a bot until a player takes one: a player who joins takes a bot's place — on the side
  it picks, or on the smaller one — and gives it back on leaving. With nobody playing the match waits (`--idle=run`: it
  plays on). A player who has joined and not come in after five minutes — still loading, or never picking a side — is
  put out, and may join again; the server's admin is let in even when it is full. The program needs nothing beside it (`scrim-server --help`); the desktop app carries the Windows one and
  starts it for Host a game. Its options are the command line's (`bun run server --help`) over a `server.json`
  in the folder it is started from (`--config=FILE` names another): the rules, the score and time limits, an
  `adminToken`, `origins`, `compress` — `server/config.ts` lists them. `http://host:port/status` answers what it runs,
  as JSON. Another machine reaches it once the port is open to it: TCP for its WebSocket, and UDP of the same number
  for the datagrams of each desktop client's unreliable lane (`--udp=PORT` names another, `--udp=off` none: a client
  whose datagrams do not get through plays on the WebSocket alone). A server started in WSL is behind Windows:
  Windows itself reaches it at `localhost` (TCP alone) and at WSL's own address (`hostname -I`); another machine needs the port
  forwarded from Windows (`netsh interface portproxy add v4tov4 listenport=4477 connectaddress=<WSL's address>
  connectport=4477`) and let through its firewall.
- **Join.** Main menu › **Join a server**: the address (`192.168.1.20`, `my-host:4500`; port 4477 unless it names one)
  and the name to play under; the last few addresses are remembered. Where the match has sides the player is asked
  which to play for — "auto" is the side with fewer players; friends who pick the same side play together; a side
  that is full says so. Or straight into it: the page at
  `http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada` (`&side=auto` or `&side=0` skips the question), the
  desktop app as `Scrim.exe --query=join=ws://192.168.1.20:4477`. The pause menu's Main menu leaves. A server that is not there,
  is full, or is another build of the game says so on the join screen (client and server must be the same build: the
  protocol and the content are checked as the client comes in).
- **Who may do what.** On a server nobody has the sandbox panel, the debug tools or slow motion — unless the
  server names an `adminToken` (in its file, by `--admin-token`, or as `SCRIM_ADMIN_TOKEN` in its environment) and a
  player joins with it (`&admin=WORD`): that one runs the match. A game hosted from the app is run by its host: the
  app makes the token for that run and shows it nowhere. Nobody's own menu pauses a server's match. A server takes
  connections from the desktop app and from a page served on its own machine; a page served elsewhere is named to it
  (`--origin=https://play.example.com`; a page served over https needs a `wss://` address, so TLS in front of the
  server).
- **Spectate.** The pick offers Spectate beside the sides, and in play the team menu (M, or the pause menu's Team;
  the console's `spectate` and `jointeam <side|auto>`, as CS has them) moves the player to watch the whole match, or
  to another side — on a server and in a match against bots alike. A server takes spectators unless its
  `mp.allow_spectators` is off (`--allow-spectators=0`).
- Not there yet: a server browser; Heist with more than one player.
- `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64 bun run desktop:net` (after `bun run desktop:build`) starts a server,
  two desktop apps that join it and a headless third player, and fails unless both apps play the same match and each
  one's walk shows in the other's picture. `… bun run desktop:host` has one app host a game through its menu and a
  second join the address it shows: both must land on the same side, each one's walk show in the other's picture, and
  the guest be told when the host leaves.
  `bun tools/server-check.ts` runs the server program with nothing beside it and two clients on one side;
  `bun tools/shot.ts host` walks the host's and the guest's screens in a page. `bun tools/net-soak.ts --minutes=10 --clients=10` runs a server under ten
  headless clients and judges its tick time and its memory.

## Desktop app (Windows)

In Chrome on Windows, WebGL runs on ANGLE's D3D11 backend, which compiles every shader through FXC: a load takes a
minute or two to the first frame. The desktop app (Electron, `desktop/`) runs the same game on ANGLE's Vulkan
backend, on the discrete GPU: every shader built and the first frame drawn 4–7 s after the app starts (only the
app's very first launch took 18 s, while Windows and the driver met a new exe; reinstalling did not bring that
back), presented at the display's refresh rate (165 fps on the owner's 165 Hz laptop, the menus over the game too).
Build and install it from WSL:

```bash
bun run desktop:build     # bundles the game and packages release/Scrim-win32-x64/ (Electron for Windows x64)
bun run desktop:install   # copies it to %USERPROFILE%\Scrim\ and puts two shortcuts on the Windows desktop
```

- **Scrim** plays the build packaged in the app: the stable one, which changes only when you build and install
  again.
- **Scrim (dev)** (`--dev`) plays what `PORT=4433 bun run dev` serves in WSL (`--dev=URL` or `--dev=PORT` for
  another server), so the latest code runs on Vulkan too; until the server answers, the window waits for it.
- Keys: F11 fills the screen and leaves it, F5 reload (in the dev build: the latest code), F12 DevTools. The window's
  mode is also a setting (Settings › Video › Window): windowed, borderless (the whole screen without a frame; it stays
  up when another window takes the focus) or fullscreen (the same, as the screen's own: it steps aside when it loses
  the focus — Chromium has no exclusive mode). The page reaches the app only through a small bridge
  (`desktop/preload.ts`, `desktop/bridge.ts`: quit, and the window's mode); it stays sandboxed, with no Node.
  `--query=map=dust-yard&bots=2v3`
  adds URL options (the app by itself opens on the main menu; with game options, or `--query=menu=0`, straight into a
  match); `--use-angle=d3d11` compares with Chrome's backend.
- The GPU backend (`desktop/gpu-config.ts`, with the measurements): Vulkan, with its GPU process outside Chromium's
  sandbox (`disable-gpu-sandbox`). Inside the sandbox the Vulkan driver cannot attach a swapchain to the app's window,
  and Chromium then composites the page in software without saying so: every WebGL frame is read back from the GPU,
  the game shows 24–37 fps with the GPU idle and the menus a handful. The app loads only its own bundle (or the dev
  server), so the sandbox it gives up guards code that is ours. Where Vulkan still does not composite on the GPU, the
  app sees it as it starts (`desktop/gpu-watch.ts`), writes `gpu-fallback.json` in its profile and starts again on
  Chromium's own backend (D3D11: composited on the GPU, with FXC's slow load at every start); the next build of the
  app tries Vulkan again. `--gpu=vulkan` or `--gpu=default` insists on one.
- What is in it: Electron, and in `resources\app.asar` the game's production build — minified, the shaders'
  comments taken out — with the app's own code, minified too: no source, no source map (`tools/shipped.ts` lists
  what may ship; a build fails on anything else). The page is held to a content security policy
  (`src/client/page-policy.ts`): its own script and files, nothing inline but a style attribute, a socket to the
  server a player names. `resources\THIRD-PARTY-NOTICES.md` lists what the game is built with, and Electron's and
  Chromium's licences are beside the exe. Which build it is — `0.1.0 (commit, day)` — is in the menu's version line,
  in `main.log` and in what `desktop:check` prints.
- Files: the app lives in `%USERPROFILE%\Scrim\`; its data in `%APPDATA%\Scrim\` (the dev build's in
  `%APPDATA%\Scrim (dev)\`): the game's settings, the window's size, place and mode
  (`window-state.json`), the main process's log (`main.log`) and Chromium's caches.
- `bun run desktop:check [--cold] [--dev] [--window=maximized|fullscreen|WxH]` runs the installed app in a throwaway
  profile (`--cold` empties it first), straight into a match (it adds `menu=0` to the app's `--query`), and prints the renderer string, the time to the first frame, every program
  built, the frame rate in the match, with the sandbox panel open and under the pause menu beside the display's
  refresh rate, the GPU's time per frame, how Chromium composites the window, and the app's log; its screenshot and
  the whole report (chrome://gpu's text in it) go to `out/desktop/`. It fails unless there was a first frame, every
  program was built, the window is composited on the GPU, and it is presented at 60 % of the display's refresh rate
  or more whenever the GPU is idle for most of each frame. The run takes about 15 s; its window stays above the
  others and never takes the keyboard. Any other option goes to the app (`--use-angle=d3d11`, `--gpu=default`,
  `--boot-trace` for a Chromium trace of the frames counted).
  `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64 bun run desktop:check` checks the packaged app without installing it
  (any folder, as Windows or WSL names it); `SCRIM_BOOT_PORT`, `SCRIM_BOOT_TIMEOUT` and `SCRIM_BOOT_SCRATCH` change
  the report's port (4466), how long it waits (360 s) and the folder under `C:\Temp` it works in.
- `bun run desktop:sound [--old-rain] [--dev]` checks the app's sound: it runs the app — the installed one, or
  `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64` — muted and off the screen through a scripted minute (every weather
  over a Team Deathmatch with the player firing, a roof, a pause, a second match) while the page's own meter listens
  to the buses and the master chain, and prints it phase by phase. It fails unless the sound was finite throughout,
  nothing went over full scale, the rain was heard on the ambience bus, the pause held the sound, and the engine's
  guard (`src/audio/guard.ts`) never fired. The shot harness's browser is not the app's: the fault that once
  silenced the app does not happen there. `--old-rain` plays that fault on purpose (the rain's texture at its first
  length) and passes when the check hears it and the guard heals it. About two minutes; the whole report goes to
  `out/desktop/sound-report.json` (the report's port is `SCRIM_BOOT_PORT`, default 4469; the scratch folder
  `scrim-sound-check`).
- `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64 bun desktop/gpu-matrix.ts [--only=NAME,…]` runs the app under each
  GPU configuration (`--list` names them: Vulkan in and out of the sandbox, OpenGL, D3D11, …), cold in a window off
  the screen and warm in one shown for the seconds its frames are counted, and writes the table to
  `out/desktop/gpu-matrix.md`: what to run first on a machine where the app is slow.
- The app was called Echo Strike until the project was renamed, and what was kept under that name comes along.
  `desktop:install` removes `%USERPROFILE%\EchoStrike\` (only if `EchoStrike.exe` is in it) and the shortcuts
  "Echo Strike" and "Echo Strike (dev)", refuses to install while the app runs under either name, and prints what
  it removed and installed. On its first start, Scrim moves its profile folder from `%APPDATA%\Echo Strike\`
  (`…\Echo Strike (dev)\`) to the new name, so the settings and the shader caches are kept; the bundled build's
  settings are also carried from its old origin (`app://echo-strike`) to `app://scrim`.

The web version still works as before (`bun run dev`, any browser), with Chrome's slow first load on Windows.

## Controls

| Input | Action |
| --- | --- |
| `W A S D` | Move (world-aligned) |
| Mouse | Aim; the camera leans toward the cursor |
| Left click | Fire, or hold to aim a grenade and release to throw it where the cursor is |
| Right click | A gun's second function: a scope (snipers, the SG 553, the AUG), a fire selector (the FAMAS's and the Glock-18's bursts), a suppressor screwed off or on (the M4A1-S, the USP-S); the knife's stab, the machete's overhead chop; with the riot shield in hand, swing it between in front (covered, the pistol silent) and aside (the pistol free); the laser rifle's beam colour (emerald, crimson, cobalt, violet, amber, white-cyan: a look only) |
| `V` | Set off every satchel charge of yours out there, whatever is in hand; with the riot shield in hand (key 1, the sidearm in the other hand), bash, in front or aside (a shove that dazes) |
| `R` | Reload (the laser rifle: swap its energy cell) |
| `1` `2` `3` `4` | Primary (or the riot shield, with the sidearm in the other hand), sidearm (alone: the shield rides on the back), melee (the knife, a machete, a chainsaw — hold left click to rev and cut; R refuels it), grenades (`4` again cycles HE, flash, smoke, flare) |
| Wheel / `Q` | Next weapon / last weapon |
| `Shift` | Walk: slower, silent, more accurate |
| `C` (hold; or toggle: Settings › Controls › Crouch) | Crouch: low behind cover, slow, silent, steadier; stand up to shoot over a low wall |
| Walking over a weapon / `E` / `G` | A weapon on the floor whose slot you have empty is picked up as you walk over it (as in CS; into its slot, raised only if you hold nothing or a blade) / `E` picks up the weapon by you or on a rack — with its slot full the hint says "Replace … with …", and the old one is left where the new one lay / drop the one in hand |
| `E` at an MG nest or a mortar pit | Man it; `E` again leaves. At an MG, `C` ducks behind the bags (nothing fires ducked); at a mortar, `1` / `2` pick HE or smoke, the mouse picks the point in its targeting view |
| `E` at a drone station, or `6` → the drone kit + hold left click | Fly a quadcopter (your soldier kneels over the controller where it is, exposed): the screen is its camera's feed. `W A S D` fly it, the mouse turns it and looks ahead, the wheel changes its height, left click drops a grenade where the reticle shows; `N` cycles the feed's camera — off, night vision (green phosphor, the dark lifted, lights blooming), thermal (heat in white and yellow on a cold blue world, smoke all but gone) — its chip (CAM, NV, THERM) on the feed; off again when you go back to your soldier; `E` (or `6`) hands control back and it flies home to land. `E` by a drone that landed picks it up |
| Left click on a drone overhead | With the pointer on an enemy drone (a red ring), rounds go up to it |
| `E` by a vehicle | Get in (the wheel first, else the free seat nearest you); `E` again gets out by your seat's door; `1`–`5` switch to a free seat |
| Driving: `W` / `S` / `A` `D` / `Space` / `H` | Throttle / brake, then reverse / steer / handbrake (a slide) / horn |
| The Humvee's gunner (seat `2`) | The mouse turns the M2 all round, left click fires, `R` changes the belt, `C` drops you into the hull |
| `F` | Flashlight |
| `6` / `7` | Deployables (AP mine, AT mine, tripwire, satchel charge, the ammo box; `6` again cycles them) / consumables (the bandage, the medkit; `7` again cycles them) — then hold left click: plant a mine at your feet, half a metre ahead (1.5 s kneeling; not within 2 m of another mine — the marker turns red), stick a tripwire on the wall in front, throw a satchel (right click or `V` sets them all off), bandage (2 s), medkit (4 s), put the ammo box down at your feet (1.2 s). A run or a hit breaks a bandage or a medkit (walking is fine); the dial under you shows what is going on |
| Left click on a mine | With a gun in hand and the cursor on a mine you can see (a tripwire's box, a mine your team has found), the shot goes down onto it: it blows where it lies |
| `X` / `N` | Gas mask on or off (the face) / the goggles down or up (the eyes: night vision or thermal goggles — one pair at a time, taking one swaps the other): worn, never in hand; a short channel, your gun stays up |
| `Space` | Respawn now (after death) |
| `Tab` | Scoreboard (kills · assists · deaths) |
| `M` | Team menu (CS's): pick a side, or spectate |
| `P` | Radar zoom: near, far, the whole map |
| Middle click or `Alt` + left click; held, or `Z` held | **Ping** for your team (Dota 2's): a click pings where the pointer is — on an enemy you can see it is "Enemy spotted" and follows them (then holds 2 s where they were last seen), on a weapon or a vehicle "Item here" with its icon. Held (or `Z` held) the **ping wheel** opens: let go over Enemy here (red), Go here (blue), Defend here (green), Need help (yellow) or Danger (orange), in the middle for the plain ping. You and your allies see it ~5 s in the world (over the fog of war; off the screen, at its edge with an arrow) and on the radar, and hear it at its spot. Bot teammates answer: they go there, check it, hold it, come to help — and ping enemies they spot for you. At most 3 pings in 4 s ("too many pings") |
| `F1` or `` ` `` | Sandbox panel: time of day and **moonlight** (0 %: a truly dark night — only lamps, lights, fires and flashes show the world, and past a few metres only a lit soldier is seen, by bots too), weather (clear, windy, mist, rain, storm, snow, blizzard; its intensity, the wind's strength and direction), fog of war, sound pings, god mode, infinite ammo, **no reloads**, armour, the game mode (Sandbox, Team Deathmatch, Deathmatch: another reopens the yard in it), bots (add/remove, AI, hold fire, **take control**: click any soldier, enemy or ally, or pick one from the list — the body you leave is a bot until "Back to Player"), slow motion, **Give** (every gun and item by family — pistols, SMGs, rifles, shotguns, snipers, grenades … — with its icon: a click puts it in your hands; refill ammo), debug views |
| `Esc` | Pause: Resume, Settings, Restart, Main menu and — in the desktop app — Quit, over the frame the match paused on |

**Settings** (from the main menu and from the pause menu, over the live scene): **Video** — a quality preset and its
parts (resolution and adaptive resolution, lights and shadows, particles, weather, bloom, film grain), a frame-rate cap,
the window's mode in the desktop app; **Audio** — master, effects, ambience, interface, each heard as it is moved;
**Controls** — every action's keys, rebound by pressing the new key, mouse button, wheel notch or gamepad button (a key
in use is asked about), hold or toggle for crouch and walk; **Game** — the camera, the crosshair's shape, colour and
size, the HUD's scale, your kit on each team; **Accessibility** — interface scale, reduced motion, weaker flashes,
colour-blind-safe team colours, hold to fire. Every tab has its reset; `R` puts one row back. The keys in the table
above are the keys at first: the hints and key caps the game prints follow your bindings. Settings are kept in the
browser's storage (`scrim:settings:v2`; what an older page kept is moved over once).

A gamepad works too: left stick moves, right stick aims, triggers fire and throw, R3 crouches, the d-pad's left pings where you aim.

## How it plays

- **Game modes**: the sandbox by default — no score to reach, no clock — or `?mode=tdm`, **Team Deathmatch**: the
  raiders against the task force (you and two bots against three), every kill of an enemy a point for the team,
  first to 25 or ahead after 10 minutes; or `?mode=dm`, **Deathmatch**: everyone for themselves (five bots), each kill
  yours, quick respawns away from the others, first to 15. The match bar at the top shows the score and the clock
  (and in a deathmatch your place and the leaders); when a match is won a banner names the winner and the podium,
  play freezes, and ten seconds later the next match begins. The sandbox panel (F1 › Mode) switches between them.
- **Equipment** (F1 › Give › Consumables, Deployables, Equipment): the **bandage** stops bleeding and gives a little
  health back; the **medkit** heals 50 over six seconds and ends bleeding and burning; the **ammo box** puts a crate
  down that tops up every friend who walks up to it — magazines and spare rounds — six times, then lies empty; the
  **gas mask** keeps gas out (you breathe through its filter and see through its two eyes); **night vision** turns the
  night green and bright — the dark lifted, lights blooming hard — on a battery that recharges while it is off, but
  a flashbang through it whites you out deeper and longer; **thermal goggles** (the same `N`; the eyes wear one pair,
  so taking one swaps the other) see heat, not light — a cold blue-grey world, bodies white-hot, barrels hot after a
  burst, fires, flares and blasts glaring, footprints fading, corpses cooling — and see through smoke (you, and your
  team's radar, spot enemies in it; walls still hide them), and a flashbang barely blinds them. Bots bandage, heal,
  drop their ammo box for a friend short of rounds, pull their mask on in gas, wear their goggles at night and bring
  thermal goggles down when smoke is about. The HUD shows your statuses over your health
  (burning, bleeding, gassed, healing, dazed, blinded, deafened — each with its time left) and what you wear over the
  key strip.
- **Mines and charges** (F1 › Give › Deployables; the flare with the grenades): the **AP mine** is planted at your
  feet and arms after 2.5 s with a click and a blink; an enemy who comes within a metre pops it out of the ground —
  it leaps to waist height and bursts, deadly within a few metres. It is hard to see: a faint shape in the dirt that
  an enemy makes out only within 2.5 m (then his whole team knows it, and sees it with a warning ring); your own team
  sees yours ringed. The **AT mine** waits for a vehicle's weight (soldiers never set it off) and hits like a truck
  bomb. The **tripwire** sticks low on the wall in front and throws a thin red laser across to the far wall — faint by
  day, bright at night, glowing in smoke, dust and mist; an enemy crossing it gets a claymore's fan of steel along the
  beam. The **satchel charge** is thrown (aim close to drop it at your feet) and sticks where it lands; right click or
  `V` sets off every one of yours — a big blast that hits walls hard. Mines keep 2 m apart. Shoot any of them to
  blow it where it lies (a blast sets them off too, one after another). The **flare** is struck and thrown like a
  grenade: it burns red for 40 s where it lands, lighting the place, and by night shows your team the enemies in its
  light. Bots lay mines in the narrow passages they patrol, shoot the enemy mines they know of that lie in their way,
  and throw flares at night where they lost an enemy.
- **Assists**, as in CS2: dealing 41 or more damage to an enemy a teammate then kills, or blinding him with your
  flashbang so a teammate kills him while he is still white, is an assist; the scoreboard shows kills, assists and
  deaths, and the kill feed names the assister ("Killer + Assister", a small flashbang for a flash assist).

- **Dust Valley** (the default map): the task force's base in the west (motor pool, helipad, MG bastions, mortar
  pits) and the raiders' walled town in the east (bazaar, plaza, alleys and courtyards, a tunnel to the spawn), 150 m
  apart; between them the highway through a checkpoint and a crossroads, the north road through a village, a track
  past a walled villa, old ruins, an oasis, rock outcrops and a wadi. Street lamps light the roads at night. It is
  built as data with a map builder, and places what comes next — vehicle spawns, MG nests, mortar pits, drone
  stations, item spawns — and a road graph for vehicle bots ([docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) › Maps).
- **Emplacements**: Dust Valley's MG nests and mortar pits can be manned (E). An M2 .50 behind the bags covers ±60°
  — heavy, a long belt, a barrel that glows and locks if you hold the trigger; duck (C) to let it cool. A mortar's
  targeting view pulls the camera up: pick a point, watch the rings, the circle the shell lands in and the flight
  time, and what your team has spotted; seconds later the shell whistles down. Bots man them too
  ([docs/tracks/emplacements.md](docs/tracks/emplacements.md)).
- **The drone**: fly a quadcopter from the kit or a station's table. Its camera spots enemies for your team (the
  radar), it drops grenades, and it can be shot down — while your soldier kneels over the controller, a target
  ([docs/tracks/drone.md](docs/tracks/drone.md)).
- **Vehicles**: a pickup and a Humvee with an M2 in its roof ring (Dust Valley's motor pool, checkpoint and town, or
  F1 › Vehicles). Drive them (dust, tyre marks, headlamps at night), crash them, run over enemies; small arms chip them,
  RPGs and AT mines wreck them, a burning hull blows up and leaves a burning wreck. Bots gun and drive them too
  ([docs/tracks/vehicles.md](docs/tracks/vehicles.md)).
- **The arsenal** is CS2's, family by family, each gun with CS2's numbers (damage, rate, magazine, reload, speed,
  armour penetration, falloff) and its own model, flash, sound and icon: try any of them from the sandbox panel's Give
  group (F1), or find them on Dust Valley's racks and item spawns (the task force's M4A4, the raiders' AK-47, a FAMAS
  at the checkpoint, an F2000 in the oasis's hut …).
- **The portal gun** (Give → Portal gun): Fire opens a blue portal on a wall face, Alt an orange one; walk, throw,
  fire a rocket or shoot through the pair — you come out of the other end turned, and so does what you sent — and see
  and hear through it: each end shows a live window on the floor of the view round the other ([docs/tracks/portal.md](docs/tracks/portal.md)).
- **The laser rifle** (heavy, key 5; Give › Heavy): hold Fire for a continuous emerald beam that lights the ground
  and walls along it, glows in smoke and mist, burns what it is held on (a quarter of a second to kill; held on, it sets
  them alight) and leaves molten spots cooling to scorch on the walls. It heats as it fires — let go before it
  overheats, or it locks with a blast of steam from its vent —; R swaps its energy cell. Walk or stand to hold it on
  a target: it wanders at a run.
- **The taser** (sidearm, key 2; F1 › Give › Pistols): an X26-style taser in yellow and black. Fire shoots two probes on
  thin wires out to about 6 m: a hit drops the target to its knees, convulsing, for 3 s — it can't move, aim, fire or
  throw — while the current crackles blue-white at the probes; it is numb for 2.5 s after, so it can't be stunned
  again at once. A miss drops the probes short, their wires lying on the floor. Right click is a drive stun at arm's
  reach (1.5 s); R swaps the cartridge (one loaded, three spare). Bots open with it close in, then finish with a gun.
- Standing still or walking is accurate; running is not. Each gun has a learnable recoil pattern.
- Bullets are hitscan, chest to chest: they fly over crates, sandbags and low walls (0.95 m) and stop at walls. You see
  exactly what you can shoot, and bots only see what a player standing where they stand would have on screen.
- Crouch (C) behind a low wall and you are covered — rounds come down into it — while you still peek over it (and are
  seen); stand up to shoot over it. Crouched you move at a third of your speed, silently, and shoot steadier; you see
  less floor behind low walls. Bots crouch behind low cover to reload and between bursts, and to shoot far
  ([docs/tracks/crouch.md](docs/tracks/crouch.md)).
- Grenades bounce off walls and floors and come to rest at the cursor. HE shoves loose guns, bodies and smoke;
  flashbangs blind bots too; smoke blocks sight, and bullets carve short-lived tunnels through it.
- **Fire and gas** (F1 › Give): the **Molotov** breaks where it lands and spills a burning pool (60 damage a second to whoever stands in it; a smoke grenade puts it
  out); the **gas grenade** vents a toxic cloud that drifts on the wind (a gas mask keeps it off); the **flamethrower**
  (key 5) pours a short stream of burning fuel that sets whoever it reaches on fire and leaves burning patches — slow to
  carry, deadly in corridors. Bots walk round fire and gas, and use the flamethrower close in.
- **The freeze grenade** (F1 › Give): a cryo canister thrown like the HE that bursts 1.5 s later — whoever stands
  within 2 m of it, in its line, is frozen solid in a shell of ice for 2 s (no moving, turning, firing or throwing; 5
  damage), then can't be frozen again for 3 s. Its freezing vapour rolls out to 4.5 m for 6 s over spreading frost and
  chills whoever it reaches (40 % speed, half the turn rate, 30 % slower fire, until 3 s after leaving it); it puts out
  fires and burning soldiers, and heat melts it faster. Bots walk round frost and throw it at groups and campers.
- Fog of war hides what you can't see; sounds you can't see show as faint rings.
- Each team has four faction skins, as in Counter-Strike: the raiders are Desert Raiders, Street Crew, Guerrilla and
  Mercenary; the task force is Task Force, Urban SWAT, Arctic and Recon — each its own uniform, headgear, vest or rig
  and pack, different in shape from above. Bots are dealt one; you pick yours for each team in Settings › Game › Kit
  (remembered). Every skin keeps its team's crimson or cobalt on the head and shoulders, the team ring and the dark
  edge, so the sides read at a glance ([docs/tracks/soldier.md](docs/tracks/soldier.md)).
- The fallen go down on their own floor: turned along a wall, or slumped against it, never into it.
- Weather changes the fight: mist, rain, snow and a blizzard shorten how far everyone sees (bots and your fog of war
  alike), rain and wind drown running footsteps for the bots, and the wind carries smoke. Rain wets the ground and
  floods its low spots, snow settles and drifts, storms flash and thunder
  ([docs/tracks/weather.md](docs/tracks/weather.md)).

## Develop

```bash
bun run test             # the whole suite (sim determinism, physics, sight, render contracts, UI logic, …): 8 workers
bun test <file>          # one test file
bun run typecheck        # tsc --noEmit, for the game and for the desktop app
bun run build            # type check, then the production bundle in dist/
bun run start            # serves dist/ as it was built
bun run check            # typecheck + test + build: what "green" means (the nightly check on GitHub runs it)
bun tools/shot.ts <scenario> <outDir>   # headless screenshots of a scenario
```

The toolchain is pinned: Bun 1.4.2 (`.bun-version`; another version fails `tests/toolchain.test.ts` with the reason),
TypeScript 7.0.2 and `@types/bun` 1.4.2 (`package.json`, `bun.lock`).

The shot harness renders on the real GPU under WSL (Mesa d3d12); `SHOT_GPU=0` forces SwiftShader. Scenarios live in
`tools/scenarios/` (signature moments are `sig-burst`, `sig-bank`, `sig-shade`, `sig-night`, `sig-body`). Useful
environment variables: `SHOT_W` / `SHOT_H` (viewport), `SHOT_QUERY` (extra URL query, e.g. `ai=1&bots=3v3`),
`SHOT_LIVE=1` (real-time loop), `SHOT_VIDEO=1` (record a clip), and `SHOT_SCRIPT` for the `custom` scenario, which
drives `window.__scrim` (`debugStep`, `teleport`, `setAim`, `camera`, `restart`, `timeOfDay`, `dump`, `ext.<track>`…).
A scenario starts once the shaders are built and a first frame is drawn (about half a minute on d3d12); a run fails
(exit 1) on a browser error, a fatal page error, a failed check, or a shader build that does not finish in 3 minutes.
Run one browser at a time.
