# M8 — Networked play *(size XL; after M7)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01, after the network spike: [../spikes/net.md](../spikes/net.md)).** Size XL, in two halves:
- **M8a, playable on a good link (L):** the transport, a binary delta codec (timers as deadline ticks first: half the
  delta is counters that tick), tick-stamped inputs with a jitter buffer, redundancy and clock sync, a "ready" step on
  join, an interpolation buffer, prediction of movement, aim and stance with smoothed corrections.
- **M8b, fair on a bad one (L):** the hands and the player's own effects, lag compensation, datagrams, reconnect, late
  join, spectators (in scope for the first servers: D23).
- **Datagrams move to the start (D6 adjusted):** `Transport` offers "unreliable, unordered" from day one; the desktop
  app can open a UDP socket, the browser keeps the WebSocket. Measured: at 2 % loss a reliable stream freezes the
  picture about 190 ms; the datagram model stays near 60 ms.
- **The netcode never needs bit-exact maths:** it reconciles by state. `smath` is for replays and the golden master.

**Status (2026-10-02).** M8a is under way as three pieces:
- ☑ **The server and the connection** (`track/net-server`): a headless server process (`bun run server`: its
  configuration, its clock, its match — `server/main.ts`, `server/ws-host.ts`), a WebSocket link behind a door (its
  limits, a hello waited for), joining with a ready step (a client waits without a body, then takes a bot's place),
  seats dealt again at a restart, a guest's actions refused except its own skin, "Join a server" in the menu and
  `Session.join` (`?join=ws://HOST:4477`, `Scrim.exe --query=join=…`; `--admin-token` on the server and `&admin=` make
  a player its operator). Two packaged apps and a headless client played one Team Deathmatch on one PC
  (`bun run desktop:net`): both within 7 ticks of the server, and each one's two-second walk ends on the same spot in
  the other's replica. An address that is not localhost works from `app://scrim`; a dead one says "No answer" in
  about 2 s. As JSON at 5v5 with ten players: 42.7 KB/s down and 26.9 up per client (the wire is not on the socket
  yet). A ten-minute soak with ten clients: the heap flat, nobody lost; its tick times were taken at load 12–16 and
  want a rerun on a quiet machine (`bun tools/net-soak.ts`).
  - **Not observed by anyone yet:** two people at two machines. The owner and a friend are that test.
  - **Decided by the lead:** the wire goes on the socket with `track/net-codec`. A team pick belongs to the ready
    step (by default the side with fewer people) and comes with hosting: today two players are always dealt to
    opposite sides. A mode says whether a late joiner plays at once or watches until the next round (Heist and Strike:
    watches) — with spectators (M8b). An empty server pauses its match unless told to run on (M9). Join and leave
    lines stay the client's reading of the roster until chat and spectators bring a notice from the server.
- ◐ **The client's timing** (`track/net-timing`): on `main` so far, a loopback that takes time (latency, jitter and
  loss each way: `src/net/conditions.ts`) and commands that are for a tick, buffered by the server and taken as that
  tick is made (`src/server/command-buffer.ts`). To come: clock sync, redundancy, others drawn in the past, the
  player's own soldier predicted and reconciled.
- ◐ **The wire** (`track/net-codec`): a binary format for every message (lossless unless a field declares a
  precision; a dictionary of the state's names; a refusal on a mismatch), the counters that tick taken out of the
  delta, the server's walk of the state made cheaper, and `unpack` proven against garbage (S.2). Budget: 64 kbit/s
  down per client at 5v5, events included.
- Messages are plain data on two lanes (`src/net/link.ts`); states travel on the reliable lane as patches against
  the state last sent (`src/net/delta.ts`), so M8a needs no acknowledged baseline. That comes with datagrams (M8b).

---

- [ ] **M8.1** `Transport` interface; WebSocket implementation (Bun server, browser client).
- [ ] **M8.2** Binary codec (schema-driven, versioned); handshake (protocol version, packages, content and map hashes); clock sync.
- [ ] **M8.3** Inputs with sequence numbers and redundancy (last 3); a server jitter buffer; the M3.5 missing-command policy.
- [ ] **M8.4** Snapshots: delta compression vs the acked baseline, quantisation, priority and bandwidth budget.
- [ ] **M8.5** Client interpolation buffer; extrapolation limits; snapshot-loss handling.
- [ ] **M8.6** Local prediction and reconciliation:
  - Predict the local soldier's movement, aim, stance and item timers, and cosmetic muzzle effects.
  - Re-simulate unacknowledged inputs on each authoritative state.
  - Smooth corrections.
  - Never predict damage.
- [ ] **M8.7** Lag compensation for hitscan and melee: a ~1 s hitbox history; rewind to the client's view time (cap 200 ms); tests with simulated latency.
- [ ] **M8.8** Reconnect; late join; spectators; disconnect handling (bots take over or remove, per mode; owner-gone hooks).
- [ ] **M8.9** A net graph and the network conditioner; headless "bot clients" for load tests.
- [ ] **M8.10** Evaluate unreliable datagrams (WebTransport or WebRTC) under 1–5% loss; decide (D6).

**Acceptance:**
- Strike 5v5 (humans plus headless clients) over a simulated 100 ms / 2% loss / 20 ms jitter link: smooth movement, hits register where aimed (lag-compensation tests), downstream ≤ 64 kbit/s per client.
- Packet-inspection tests show no hidden enemy data.
