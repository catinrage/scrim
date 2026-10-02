# M9 — Dedicated server and hosting *(size L; after M8)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01, after the network spike).** Size M–L: the spike's headless server is 400 lines and costs
1 % of a core at 5v5; what is left is operations (config, admin, chat, replay files, hardening). Decided by the
owner: servers are self-hosted only for now (D21), so M9.4 is "connect by address" (LAN discovery optional) with no
master list service; and the server records every match as a replay file that players can download and share (D23).

**Status (2026-10-02).** The headless server exists since M8a (`bun run server`: `server/main.ts`), and since
`track/net-host` two people can play:
- **The server is a program of its own** (`bun run server:build`): `scrim-server.exe` (Windows, 83 MB) and
  `scrim-server` (Linux, 78 MB), each with its maps, modes and content inside; the Linux one was run alone in an empty
  folder with two clients (`bun tools/server-check.ts`). The app ships the Windows one in its resources (the app:
  76 files, 454 MB).
- **Host a game, in the app:** a menu entry with the Play setup plus the seats, the most players and the port. The app
  starts the server as a child (an argument list it writes itself, no shell; a fresh token in the child's environment
  alone makes the host its operator), waits for its "listening" line (a taken port, a missing program and a server
  that stops each say so), and the page joins it. The pause menu shows the address to give, with Copy and the
  sentence about forwarding the port; leaving or quitting stops the server (the child ends when its stdin closes: a
  crash of the app stops it too), and the guests are back at their menu with "The host ended the game". The page may
  ask the app only to host a validated setup and to stop.
- **A team pick** in the ready step (`ready {side}`): the sides with their head counts, "auto" first (the side with
  fewest people, then fewest bodies); a full side or a free-for-all refuses in words. A restart keeps sides.
- **An empty dedicated server pauses** its match (`--idle=run` keeps it going).
- **Checked** (`bun run desktop:host`): one packaged app hosts through its menu, a second joins the address shown, both
  on one side at the same spots, each sees the other walk; the host leaves and the guest is told at its menu.
- **Found by its security review and fixed:** any guest could end the server with one message; a guest who never
  readied held a seat for good; a guest could forge log lines; two servers could be spawned by a double ask.
- **Not tried by anyone:** the LAN and a second machine (the check binds the loopback; Windows' firewall prompt has
  not been met). The host has no Restart yet. The host's menu is still headed "Paused", though it pauses nothing.
- **Decided by the lead:** one server program for everything — the app does not serve from its page (a hidden window
  would stall everyone) nor from a second implementation on Node; by address only (D21: no list, no relay); Heist is
  not hosted until its design for more than one human is made. A cap of connections per address and a kick for the
  host come with the admin commands (M9.2). The app's Electron fuses (no `RunAsNode`) and what a public release owes
  for the server's runtime (Bun carries JavaScriptCore, LGPL: notices are in; relinking instructions are Bun's own)
  are checked before anything is published — the owner's call. A hosted match is live: the host's menu pauses nothing.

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
