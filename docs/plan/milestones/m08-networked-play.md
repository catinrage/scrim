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
- ☑ **The client's timing** (`track/net-timing`): on a link that takes time the driver keeps time of its own
  (`src/client/net/`). The others are shown at the server's beat, two ticks behind its clock, and never past the
  newest state (the picture slows, stands, then catches up at 1.5× at most). Each tick's commands are stamped for a
  server tick ahead by the measured round trip, with the last three repeated; the server takes each once, in order,
  on its tick (`src/server/command-buffer.ts`). The player's own body, aim and stance are predicted at once and
  replayed against every state shown; corrections ease over about 50 ms and snap at 1 m. Alone, nothing changed (the
  same path, the same input-to-picture delay). Measured over 60 s with two twitchy players among fighting bots
  (`bun tools/net-feel.ts 60 60 guest`):

  | Link | Prediction exact | Correction p99 (worst) | Ticks on a held command | Another's body |
  | --- | --- | --- | --- | --- |
  | ping 50 | 98.6 % | 4.9 mm (43) | 0 % | at its speed, never stands |
  | 100 ± 10 | 98.4 % | 9.4 mm (93) | 0 % | the same |
  | 200 ± 40 | 97.9 % | 11 mm (94) | 0 % | the same |
  | 100 ± 10, 2 % loss, one stream | 88.6 % | 120 mm (293) | 17.7 % | stands in 12.5 % of frames |
  | the same, commands as datagrams | 98.1 % | 15 mm (89) | 0 % | stands in 12.5 % (states still on the stream) |

  To feel it alone: `?ping=100&jitter=10&mode=tdm&map=dust-yard&bots=3v3` (then `&loss=2`, `&lanes=datagram`);
  `&netgraph=1` shows the link. Still late for the player, about 140 ms at ping 100: its own muzzle flash, tracer,
  reload and hit marks (the next piece). Rubbing against a moving body feels soft; one stands about 150 ms at a
  portal's mouth.
  - **Decided by the lead:** the spread's seed stays the server's (the player's own tracer is drawn for show along
    the aim); the net graph is off by default; the soak's clients keep time by default; `replica-driver.ts` and
    `match-server.ts`, both over the size guideline after three tracks, are split by whoever is last in them.
- ☑ **The wire** (`track/net-codec`): a binary format for every message, on the socket (`src/net/wire/`). A head
  byte and tagged values; each number as the shortest of integer, binary fraction, f32 or f64 that returns it to the
  bit; keys and repeating strings by their place in a dictionary (unknown ones inline); a patch's shapes with tags of
  their own; an event of its usual fields as its values alone; a tick's commands as what changed. The first message
  each way carries the format, the dictionary's hash and the protocol: another build is refused with a sentence.
  - **Counters** are declared beside the groups as steps (`src/sim/field-steps.ts`: a count, a drift such as `x by
    vx`, a path, rest): the server calls "moved by its step" unchanged and the replica moves it itself. Nothing
    changed in the sim, the state or the golden master; a wrong declaration only costs bytes.
  - **Precision** is a tolerance the server allows on others' bodies and things; the player's own soldier stays exact
    and nothing a replay's hash depends on is touched. The dedicated server is precise by default (`--exact` off).
  - **Bytes a second per client** (Team Deathmatch on Dust Yard, 64 states a second, events included):

    | | JSON | packed | with steps | with precision |
    | --- | --- | --- | --- | --- |
    | 5v5 | 72.0 KB | 22.4 | 13.6 | **5.7** (the worst client 6.1; the budget is 8) |
    | 2v2 | 35.8 KB | 10.3 | 6.0 | 3.2 |

  - **The walk** of the state for the page's own client (`tools/loopback-bench.ts`, 60 fps): in Bun from +24.5 % of
    a frame's JavaScript to +10.3 %; in V8 from +22.8 % to +16.0 % (mostly by not walking the server's own fields:
    98 → 43 µs a tick). **Accepted by the lead for now** (the app holds 165 fps); further would need the sim to mark
    what it writes, or the page's own client to read the server's records.
  - **`unpack` is fed by strangers:** 30 000 noise frames, every truncation, 24 000 mutations, crafted bombs and
    another build's dictionary never throw; V8 and Bun pack the same bytes.
  - A fault of its own, fixed: for about three hours of 2026-10-02 (17:23–20:10) the replica's soldiers and vehicles
    were dictionary objects in V8; app timings taken then are off.
- **M8b, as pieces** (the lead, 2026-10-02):
  1. ☑ **The player's own hands and shots, and lag compensation** (`track/net-timing`).
     - **Hands:** the soldier's own step with its hands runs on a copy for every sampled command, re-made from every
       state shown and replayed; the copy's body, hand timers, items and channel are written into the replica's record,
       so the HUD, the crosshair and the rig read them unchanged. The server's copies of the player's own step, shot
       and its line, dry click, reload stages, switch, pin, throw, swing, scope, charge and channel are swallowed; a
       shot the server never made passes, one never predicted is heard from the server. Impacts, hits, blasts, drops
       and launches are never predicted. A thrown grenade has a stand-in until the server's own is shown.
     - **Compensation:** each command says which server tick the player's picture showed; for that soldier's step,
       rounds, beams and blades are judged against the other soldiers where each stood that long ago, never more than
       200 ms back, never across a respawn or a teleport, never for a bot. The history is the sim's own
       (`Soldier.trail`, server group; `src/sim/rewind.ts`), absent until a command first asks — no-delay matches and
       the golden master keep their bits; a recorded duel with rewound shots replays to its hashes.
     - **Measured:** well-aimed shots at a strafing body hit 100 % at ping 100 ± 10 and 97–100 % at 200 with it, 0 %
       without (beyond the cap, at 300: 0 %). A victim is struck up to 0.70 m past a corner at ping 100, 1.14 m at 200
       (the bound is 1.24 m). The hands agree with the server on 100 % of ticks up to ping 200 ± 40; on one stream with
       2 % loss, 98.9 %. The prediction costs about 0.2 ms a frame at 165 fps.
     - **Still late for the player:** impacts, hit marks and kills (the server's word: 183 ms after the click at ping
       150, the tracer's flight on top); beams, streams and launched projectiles have no stand-in.
     - **Decided by the lead, for the hardening (piece 4):** the spread is not secret today (a round's scatter is a
       hash of the soldier's id and its round count, which a client can count): it gets a salt only the server knows,
       with the golden master re-recorded for it in a commit of its own. The rewind's cap becomes each link's measured
       delay rather than a flat 200 ms (a client that lies about its picture gains up to 0.92 m today). Drones and
       vehicle hulls are not rewound: they are led. Starting the tracer's clock at the click is a nicety for later.
  2. ◐ **An unreliable lane of its own** (`track/net-codec`, the wire's author): a UDP socket beside the server's TCP
     port; the app's main process carries datagrams for its page (pinned to the server joined, capped); the browser
     keeps the WebSocket. The WebSocket stays for what must arrive and hands each side the token a datagram proves
     itself with; the client speaks first; states are deltas against what the client acknowledged, their events
     repeated until acknowledged; a blocked UDP falls back to the stream and says so. It is the only thing that mends
     the loss rows above. A host over the internet then forwards UDP as well as TCP.
  3. ◐ **Reconnect, late joiners by the mode's rule, spectators** (D23), what happens to a body whose player left
     (`track/net-timing`, the same agent).
  4. ☐ **Hardening:** the leaks listed in M7, no `window.__scrim` in a production page, every input and action
     validated, limits, the protocol fuzzed.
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
