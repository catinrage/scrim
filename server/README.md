# The Scrim server

`bun run server` (or `scrim-server`, built by `bun run server:build`) hosts one match and lets players in by address.
`--help` lists its options; `server.json` beside it (or `--config=FILE`) holds the same as a file.

## Updating a standalone server

Compiled `scrim-server` / `scrim-server.exe` binaries (Linux x64 and Windows x64) can check for and install GitHub Releases directly:

```bash
./scrim-server --version        # print the installed version and build commit
./scrim-server --check-update   # query GitHub Releases without modifying files
./scrim-server --update         # download, verify SHA-256 against SHA256SUMS.txt, and swap the binary
```

Downloads enforce a strict GitHub HTTPS allowlist and fail closed on checksum mismatch or symlink escapes. On Linux the binary is replaced atomically with a `.old` rollback backup (restart your `systemd` service afterward); on Windows a detached PowerShell helper swaps `scrim-server.exe` once the process exits. When running from a source checkout (`bun run server`), update with `git pull && bun install && bun run server:build`.

## Its console (CS2 is the yardstick)

One registry of commands and variables (`src/server/admin/defs.ts`), run by the server itself (`server/admin/`) from
three places:

- **Its terminal:** a line typed where it runs. It reads its input when that is a terminal of its own; `--console`
  reads a pipe too, `--console=off` never. A game hosted from the app reads none: its input is its parent's link.
- **Its operator in the game:** the host of a game from the app, or whoever joined with the admin token
  (`--admin-token`, or `SCRIM_ADMIN_TOKEN`). Their console (`` ` ``) runs the server's commands directly.
- **rcon:** anyone else who knows the token: `rcon_password <token>`, then `rcon <command>`. Three wrong passwords a
  minute from one address and it is refused for five minutes. The token is never logged nor printed.

Bans and rcon's lock-out go by the client's address. Behind a reverse proxy (a TLS front, a tunnel) every client
comes from the proxy's: give its address as `--trusted-proxy=ADDRESS` (`"trustedProxy"` in `server.json`) and the
address its `X-Forwarded-For` says is taken instead — from that proxy alone (anyone else's header is ignored).

A guest may run `status`, `help`, `replays` and `replay.get`; anything else is refused ("only the server's operator may do that"). Names are
the app's, with dots; CS2's spellings work too, and so does any name with its first `_` for a dot (`mp_round_time`).

### Commands

| Command | What it does |
| --- | --- |
| `help [name]`, `find <word>`, `cvarlist [start]` | What there is, what mentions a word, every variable with its value |
| `status` | The server, the match (map, mode, score, time) and its players: #, name, side, ping, loss (addresses: operator only) |
| `say <text>` | The server speaks to everyone: a line of their HUD's feed |
| `changelevel <map> [mode]` (`map`) | A new match there; everyone joins again, on the side they had. Refused where the mode is not played on the map |
| `mp.restartgame [seconds]` (`mp_restartgame`) | The match again with every rule as it stands, after the seconds (1), told to all |
| `mp.pause_match`, `mp.unpause_match` | Pause and unpause; in Strike from the next freeze |
| `kick <player> [reason]` | By name or `#n` (status's number) |
| `ban <player\|address> [reason]`, `unban <address\|#n>`, `banlist` | By address, persisted to `bans.json` (`--bans=FILE\|off`; aliases `banip`, `removeip`, `listip`) |
| `bot.add [side]`, `bot.kick [name\|all]` (`bot_add`, `bot_kick`) | A seat more or fewer on a side |
| `exec <file>` | A file of commands beside the server, a line each (`//` and `#` start a comment) |
| `echo <text>`, `quit` (`exit`) | Print a line; stop the server cleanly (everyone told) |
| `replays` | The replays it keeps, newest first (a guest sees those it played in, unless `sv.replays_public`) |
| `replay.get [n\|name]` (`replay_get`) | Fetch a replay into your game's Replays: the match being played, or one of `replays`' list |

### Variables

Alone a variable is printed; with a value it is set. Each set says when it takes effect, and goes in the log. The
flags and `server.json` set the same as the server starts (`--name`, `--password`, `--max-players`, `--cheats`,
`--idle`, `--restart-after`, `--bots`, `--difficulty`, a rule's own flag: `--friendly-fire=1`).

| Variable | CS2 | |
| --- | --- | --- |
| `sv.name` | `hostname` | live |
| `sv.password` | `sv_password` | live: new joins need it (the Join screen has a line for it); `""` clears it |
| `sv.max_players` | `maxplayers` | live: those in stay |
| `sv.cheats` | `sv_cheats` | live: the sandbox's tools for everyone where the mode has them; competitive Strike refuses (D22) |
| `sv.pause_empty` | `sv_hibernate_when_empty` | live: with nobody playing the match waits |
| `sv.restart_after` | | live: seconds a match that ends and stands (a heist) waits to start over |
| `sv.replays_keep` | | live: how many replays its folder keeps, the newest (0: none written) |
| `sv.replays_public` | | live: anyone may fetch any of them (off: a player, those it played in) |
| `sv.map_vote` | `sv_map_vote` | live: open a 15-second end-of-match map & mode vote when a match ends |
| `sv.pure` | `sv_pure` | live: require joining clients to run a verified Scrim desktop install (`--pure`) |
| `sv.pure_hash` | `sv_pure_hash` | live: optional 64-hex SHA-256 bundle hash required when `sv.pure` is on (`--pure-hash`) |
| `sv.shared_vision` | `sv_shared_vision` | live: teammates share live line-of-sight vision (`rules.shared_vision`) |
| `sv.admin_token`, `sv.port`, `sv.udp`, `sv.host`, `sv.origins`, `sv.compress`, `sv.exact`, `sv.log_every` | | set only at the start (refused while running, with the flag that sets it) |
| `bot.quota` | `bot_quota` | soldiers kept, shared among the sides: bots come and go |
| `bot.difficulty` | `bot_difficulty` | easy, normal, hard, expert (0–3) |
| `mp.<rule>` (every match rule: `mp.friendly_fire`, `mp.round_time`, `mp.seat_hold_s` …) | `mp_friendlyfire`, `mp_roundtime` (minutes), `mp_freezetime`, `mp_buytime`, `mp_startmoney`, `mp_maxmoney`, `mp_winlimit`, `mp_timelimit`, `mp_fraglimit`, `mp_respawn_immunitytime`, `mp_free_armor`, `sv_infinite_ammo`, `ff_damage_reduction_bullets` … | a rule of the sim's: at once; a match's limits: at once; Strike's round knobs: from the next round; the rest: from the next match |

Everything that changes the match goes to the sim as a tick-stamped, logged action (a replay plays it again).

### Replays

Every match is recorded from its first tick (its inputs, its seed and the content's hash — a match that begins in
the middle of a run, the state it began at) and written to `replays/` beside the server as it ends (`--replays=DIR`,
or `off` for none), as `<date>-<time>-<mode>-<map>.scrim-replay`. Each match is a file of its own: the next match, a
restart (`mp.restartgame`, or the server's own after a match that stood over) and an hour of a match that never ends
each begin another, so a server that never changes map records every match for as long as it runs. The newest
`sv.replays_keep` (20) stay. A file is small: gzipped, the commands packed against their guess — ten players at the
controls for ten minutes are about 1.2 MB, bots nearly nothing. A player fetches the one it played from its results
screen ("Download the replay") or its console (`replay_get`): it comes over the game's own link, a piece at a time,
at no more than 64 KB/s a player and 256 KB/s in all, and never holds a tick up. A game hosted from the app writes
them to the profile's `server-replays\`.

### server.cfg

Beside the server, run as it starts (as CS's is; a game hosted from the app runs none):

```
// server.cfg
hostname "Friday night"
sv_password ""
mp_friendlyfire 1
mp_roundtime 1.92
bot_quota 10
bot_difficulty hard
```

## Games & Scripts (SDK `v1.19` + `scrim/std`)

Scrim runs all **11 first-party games** ([`games/`](../games/README.md)) and community addons on the exact same server-side TypeScript runtime (`import { on, hook, players, world } from "scrim"` and `import { runScoreMatch, runEconomy } from "scrim/std"`), executing inside an isolated QuickJS-NG WebAssembly sandbox per script on the 64 Hz tick — deterministic and embedded verbatim into `.scrim-replay` files.

> **Full SDK Documentation:** See **[https://catinrage.github.io/scrim/](https://catinrage.github.io/scrim/)** for complete guides, worked examples, and API references covering every `scrim` v1.19 function, 64 hooks, `scrim/std`, SyncTables, and `window.ScrimUI`.

- **Which**: `--game=<id>` (launch any of the 11 built-in scripted games under `games/`: `tdm`, `dm`, `elimination`, `sandbox`, `ctf`, `beacon`, `nightfall`, `strike`, `battle-royale`, `heist`, `basewar`), `--addon=DIR` (folder package with `scrim.json`, bundled as a SHA-256-verified `.scrimpack` for joining clients), `--script=FILE` (repeatable), `"scripts": ["gun-game.ts"]` in `server.json`, and `script.load FILE`
  at its console while it runs (a line of `server.cfg` too). A bare name is looked for in `addons/` beside the server
  first. `games/`, `examples/scripts/`, and `examples/packages/` have full reference packages to build from.
- **Its console**: `scripts` lists them (running, or why stopped; their failures, commands and rules),
  `script.reload <name>` reloads a script or package live from disk, and `script.unload <id>` takes one off. A script's own commands (`command("gg.reset", …)`) and rules
  (`defineRule("gg.levels", …)`) are the console's too: `gg.levels 5`, in `server.cfg` as well — set for the match
  that runs and kept for the next. Chat commands (`command("!level", …)`) are a player's: `!level` in chat.
- **Its log**: what a script says (`log`, `console.log`), and every failure with its file and line.
- **A bad script** — one that throws, or runs past its budget (counted in the engine's interrupts: the same in a
  replay) — changes nothing that time; after five it is stopped and the match goes on without it. One that runs out of
  its memory (32 MB) is stopped at once.
- **Saved stores** (a script's `saved`, kept across matches) are files in `script-data/` beside the server.

Custom scripts can import `database` from `"scrim"` for built-in, per-script persistent SQLite on dedicated and
desktop-hosted servers. See [SQLite API, limits and replay semantics](../docs/scripting-sqlite.md) and
[the persistent player example](../examples/scripts/sqlite-player-data.ts).

Custom games can also send asynchronous HTTP requests to backends with `fetch` / `onFetch` from `"scrim"`.
The operator grants origins per script in `script-http.json`. See [server HTTP, replay and limits](../docs/scripting-http.md)
and [the GET/POST example](../examples/scripts/fetch-profile.ts).

SDK 1.10 names all [64 hooks with explicit before/after timing and cancellation rules](../docs/scripting-hooks.md), with a
[working hooks example](../examples/scripts/control-hooks.ts). Existing named timers cover periodic second/minute work.

SDK 1.11 adds [custom actions, widgets, world/player tools, media and content variants](../docs/scripting-power-api.md),
demonstrated by [power-api.ts](../examples/scripts/power-api.ts). These work through the same authoritative server path in browser single-player too.
