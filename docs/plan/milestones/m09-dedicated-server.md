# M9 — Dedicated server and hosting *(size L; after M8)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01, after the network spike).** Size M–L: the spike's headless server is 400 lines and costs
1 % of a core at 5v5; what is left is operations (config, admin, chat, replay files, hardening). Decided by the
owner: servers are self-hosted only for now (D21), so M9.4 is "connect by address" (LAN discovery optional) with no
master list service; and the server records every match as a replay file that players can download and share (D23).

**Status (2026-10-02).** The headless server exists since M8a (`bun run server`: `server/main.ts`). Under way,
`track/net-host`, the part that lets two people play: the server compiled to a program of its own (Windows and Linux),
"Host a game" in the app (the app starts that program as a child, joins it as its operator and shows the addresses to
give), a team pick in the ready step, an empty server that pauses. **Decided by the lead:** one server program for
everything — the app does not serve from its page (a hidden window would stall everyone) nor from a second
implementation on Node; by address only (D21: no list, no relay); a mode says as data whether it can be played over a
link (Team Deathmatch, Deathmatch and the sandbox can; Heist not until its design for more than one human is made).

---

- [ ] **M9.1** `server/main.ts`: headless (no DOM or WebGL); loads packages; config file (name, port, password, max players, packages, map rotation, mode options, cvars).
- [ ] **M9.2** RCON and admin console: kick, ban, change map, cvars, pause; logs and metrics (tick time, players, bandwidth).
- [ ] **M9.3** Chat and team chat; vote kick and vote map; reserved slots (optional).
- [ ] **M9.4** Server browser: direct connect URL; LAN discovery (optional); a simple master list service (optional).
- [ ] **M9.5** A Docker image, `bunx`-able entry, and a "Host your own server" guide.
- [ ] **M9.6** Hardening (track S):
  - rate limits and message size limits
  - validation everywhere (`sanitizeCommand` exists; extend it to actions)
  - origin checks for browser clients
  - no debug API
  - protocol fuzz tests

**Acceptance:** an operator runs the server from the guide, and players connect from a browser by address, with password, rotation and admin commands working.
