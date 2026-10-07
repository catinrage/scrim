# The Scrim server

`bun run server` (or `scrim-server`, built by `bun run server:build`) hosts one match and lets players in by address.
`--help` lists its options; `server.json` beside it (or `--config=FILE`) holds the same as a file.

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

A guest may run `status` and `help`; anything else is refused ("only the server's operator may do that"). Names are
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
| `ban <player\|address> [reason]`, `unban <address\|#n>`, `banlist` | By address, for the server's life (`banip`, `removeip`, `listip`) |
| `bot.add [side]`, `bot.kick [name\|all]` (`bot_add`, `bot_kick`) | A seat more or fewer on a side |
| `exec <file>` | A file of commands beside the server, a line each (`//` and `#` start a comment) |
| `echo <text>`, `quit` (`exit`) | Print a line; stop the server cleanly (everyone told) |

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
| `sv.admin_token`, `sv.port`, `sv.udp`, `sv.host`, `sv.origins`, `sv.compress`, `sv.exact`, `sv.log_every` | | set only at the start (refused while running, with the flag that sets it) |
| `bot.quota` | `bot_quota` | soldiers kept, shared among the sides: bots come and go |
| `bot.difficulty` | `bot_difficulty` | easy, normal, hard, expert (0–3) |
| `mp.<rule>` (every match rule: `mp.friendly_fire`, `mp.round_time` …) | `mp_friendlyfire`, `mp_roundtime` (minutes), `mp_freezetime`, `mp_buytime`, `mp_startmoney`, `mp_maxmoney`, `mp_winlimit`, `mp_timelimit`, `mp_fraglimit`, `mp_respawn_immunitytime`, `mp_free_armor`, `sv_infinite_ammo`, `ff_damage_reduction_bullets` … | a rule of the sim's: at once; a match's limits: at once; Strike's round knobs: from the next round; the rest: from the next match |

Everything that changes the match goes to the sim as a tick-stamped, logged action (a replay plays it again).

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
