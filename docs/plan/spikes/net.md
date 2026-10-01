# Network spike

> Part of the [Scrim plan](../README.md). Status: **reported** (2026-10-01); the code is on the branch `spike/net` (never merged
> automatically). This file holds the brief and the findings.

## Why

Multiplayer is the riskiest part of the plan and reshapes everything before it. Milestones M7–M9 were designed on
paper; this spike runs a real server and two clients on today's code, to learn what the split needs before we commit.

## What it builds (throwaway quality)

- A headless Bun server that steps today's `Sim` at 64 Hz and serves WebSocket clients.
- A client mode (`?net=ws://host:port`) where the game's `Sim` is a replica fed by the server, and every existing client
  system keeps working.
- A scripted two-client check, and a latency/loss conditioner.

## Questions it must answer, with measurements

1. **State:** how big is a full snapshot, how long do saving and loading take, and what would a delta be?
2. **Replica:** which client systems and UI assume the sim is stepped locally, or read state a server would not send?
3. **Prediction:** how separable is the local soldier's step from the rest of the world? What does reconciliation cost?
4. **Hidden information:** what would it take to send each client only what its player can perceive?
5. **Determinism:** how fast does a client-side sim (V8) drift from the server (Bun), with and without `smath`?
6. **Feel:** at 100 ms and 2% loss, what is playable with no prediction, and what needs it?
7. **Recommendation:** the shape and size of M7–M9, and what M3 must deliver first.

## Findings

**Verdict: keep D1.** (2026-10-01; about 2,400 throwaway lines, most in `server/` and `src/net/`; main merged in at
`6461a42`.) A headless Bun server steps today's `Sim` at 64 Hz; headless clients and the game play on it. In the game the `Sim`
is kept as a **replica** — never stepped, loaded from the server's states, the server's events re-emitted through its
emitter — and all 39 client systems, the HUD, the radar and the kill feed run with **no file under `src/client/systems`,
`src/ui`, `src/audio` or `src/render` changed** (headless: the real `Game`, 5v5, three modes, no handler threw; Chrome:
two runs with no console error, one screenshot looked at). Predicting the local soldier is cheap and exact.

### Run it

```bash
bun server/spike.ts        # Team Deathmatch on dust-yard, 2v2 bots, ws://0.0.0.0:4477 (BOTS=5v5 for more)
PORT=4456 bun run dev      # the client's dev server
# desktop app: --dev=4456 --query="net=ws://localhost:4477&predict=1"   (a second window is a second player)
# browser:     http://localhost:4456/?net=ws://localhost:4477&predict=1
```

Page options: `predict=0|1|2` (off; movement and aim; the hands too), `ping=100&jitter=10&loss=2` (this client's link,
both ways; `tcp=0`: the datagram model), `buffer=0..3`, `filter=1` (hidden enemies left out), `format=`, `name=`, `team=`.
Checks, one command each: `bun server/check.ts [lag]` (two clients agree, A's movement reaches B), `game-check.ts` (the
real `Game` as a replica, headless), `measure.ts`, `feel.ts`, `bash server/drift-all.sh` (`SMATH=1`: with smath).

**Built:** the server (each tick a client's next command, or its held one without impulses; every second tick the state
and the events since, as JSON: whole, lean — no bot minds, numbers to 0.1 mm — or a delta against the last one sent);
`loadSnapshot` (assign the state, apply its tiles, `World.rebuild`); a conditioner (loss as a TCP model — a lost
message stalls the stream about a round trip — or a datagram model: it is gone. **The stall is a model, not a capture**).

### Measurements

Team Deathmatch on dust-yard, bots fighting, 60 s. Timings are from a quiet machine; they tripled when it was busy.

| A state, every 2 ticks (32 Hz) | 2v2 (4 soldiers, 28 entities) | 5v5 (10 soldiers, 48 entities) |
| --- | --- | --- |
| Whole, JSON (bot minds / entities in it) | 20.1 KB (5.9 / 6.0) → 633 KB/s | 43.3 KB (13.1 / 10.6) → 1,363 KB/s |
| Lean | 13.5 KB → 425 KB/s | 28.2 KB → 891 KB/s |
| Delta, JSON | 0.49 KB (38 values) → 19 KB/s | 1.34 KB (108 values) → 52 KB/s |
| Delta and events, deflated | 0.32 KB → 10 KB/s | 0.68 KB → 21 KB/s |
| Delta, binary and quantised (**estimate**: 3 B a value) | 4.4 KB/s | 12.6 KB/s |
| Serialise / parse / load into a sim | 0.09 / 0.15 / 0.06 ms | 0.14 / 0.19 / 0.05 ms |
| Lean copy / diff / patch / `stateHash` | 0.04 / 0.05 / 0.01 / 0.44 ms | 0.06 / 0.09 / 0.02 / 0.73 ms |
| Server tick (`sim.step`), mean / p99 | 0.06 / 0.35 ms | 0.15 / 0.86 ms: **1 % of a core** |

- KB/s include the events (3.7 and 10 KB/s as JSON). Upstream: 7 KB/s. The state holds no static tiles (only tile
  *changes*); about 3.8 KB of it is what the map placed and nothing moved: free in a delta.
- **55 % of the delta's bytes are counters that tick:** `entities.age` 25 %, then `stride`, `sinceShot`, `respawnTimer`,
  `spawnGuard`, `fireCooldown`, `time`, `tick`. Motion (`x`, `y`, `vx`, `vy`, `aim`) is 22 %.
- Bots are the tick's cost: 0.04 ms at 5v5 with their AI off (0.21 ms on dust-valley with it on). The live loop runs
  0.7 ms late (p50); p99 1–2 ms on a quiet machine, 10–45 ms on a busy one.

| A's link, both ways (2v2, 20 s) | Echo: a command sent → the first state that includes it, mean (p99) | Gap between states, p99 | Ticks on a held command | Prediction exact to the bit | Correction, p99 |
| --- | --- | --- | --- | --- | --- |
| localhost | 23 ms (36) | 38 ms | 0.1 % | 99 % | ≤ 28 mm |
| ping 50 ms | 75 ms (83) | 39 ms | 0.1 % | 99 % | 3 mm |
| ping 100 ms ± 10 | 126 ms (138) | 48 ms | 0.1 % | 98–100 % | ≤ 54 mm |
| ping 100 ± 10, 2 % loss, TCP model | 141 ms (285) | **187 ms** | **15 %** | 89–93 % | **0.6 m** |
| ping 100 ± 10, 2 % loss, datagram model | 122 ms (144) | 60 ms | 2.2 % | 94 % | 77 mm |
| ping 200 ms ± 20 | 229 ms (254) | 65 ms | 3 % | 86–98 % | 77 mm |

### What broke, and what surprised

- **Nothing threw.** But the sandbox panel, the pickers, pause, slow motion, time of day and weather write to the local
  sim: on a replica they are ignored, or (with deltas) leave it wrong. Pause stops the client's ticks, so the server
  repeated "run" for good: the hold policy needs a time limit (the spike: 16 ticks).
- The page connects before its shaders are built (15–35 s in headless Chrome): 2,253 states queued, the soldier shot
  while loading: a join needs a "ready" step. The server's command FIFO keeps up to 47 ms of delay after any hiccup.
- `stateHash` costs 5–7 times the tick and changes across a JSON round trip (H4: `entities.vx = -0` in 15 of 3,840
  ticks of a brawl): a hash per tick is not affordable, and not comparable across the wire today.
- The server imports the client's module graph to build a match (`rulesFrom`, `addBots`, `modeHudOf` are in
  `src/client/`) and ran on `DEFAULT_SETTINGS`: the client's sky showed its own hour, the sim another (H2).
- Events are replayed after the state is loaded, up to 2 ticks late: effects that read the state see the later one.

### Answers

1. **State.** The tables. A whole state is cheap to make and load (well under a millisecond) and far too big to send 32
   times a second; the delta is 30–40 times smaller with no change to the sim. Bot minds are 30 % of the state.
2. **Replica.** Of 413 files in `client`, `ui` and `audio`: 100 reference the `Sim`, 150 import sim code, 39 hold the
   153 event subscriptions (55 of 77 event types), 22 iterate `state.soldiers` (11 of them never ask the visibility
   service). All of it works on a replica. What assumes a local, writable sim: `client/game.ts` (9 call sites: `step`,
   the rules three times, `addSoldier` twice, `takeControl`, `reset`, `setSkin`); `ui/roster.ts`, `give-picker.ts`,
   `vehicles-picker.ts`; restart and pause in three UI files; `client/debug.ts`; the tools (72 mutator calls in 26 files;
   the 81 scenario files step a local sim). Read beyond what a fair server sends: every system gets the whole state.
3. **Prediction.** For its own fields the soldier's step is separable: aim, stance and `moveSoldier` read the soldier,
   the command, the map and the bodies nearby; `stepHands` adds the weapon timers. It matched the server exactly in
   98–100 % of states up to ping 100 ± 10, in Bun and in V8, with or without the hands. Cost: 30 lines in `sim.ts`, a
   110-line predictor, 2–5 µs a command, 7 commands replayed a state at ping 100 (14 at 200). What blocks doing it
   properly: (a) the hands write to the world through `SimContext` — of 1,280 predicted commands of a brawling
   soldier, 11 did: 10 changed the entity list, 3 drew from the RNG, 2 hurt another soldier, 1 scored; (b) events
   carry no id and no tick, so a predicted shot cannot be matched with the server's (the spike mutes them: one's own
   gunfire comes a ping late); (c) parts of a soldier's tick are outside its step: statuses (wrong in 25–50 % of
   states), separation, seats, portals, death and respawn; (d) commands carry no tick: the server takes them as they
   arrive, and every tick it repeats one is a misprediction; (e) there is one interpolation timeline (`Interpolator`,
   `frame.alpha`): the spike overwrites the local soldier's pose each frame.
4. **Hidden information.** The filter sits in the server's send path, per client, on the copied state (`wireFor` in
   `server/spike.ts`). It needs the perception service (M2.1) to answer for a *player's view*, which today exists only
   on the client (camera, scope push, drone eye, portal windows); the sim has team sight, and nothing per player in a
   free-for-all (H9). With `filter=1` (living enemies the team does not see are left out: 14 % fewer delta bytes)
   nothing throws, headless or in Chrome. What breaks, by reading the code: (a) the scoreboard, the deathmatch board
   and kill-feed names lose their rows: a public roster (name, team, score) must travel apart from presence (position,
   aim, what is in hand) and owner-only fields (ammo, timers); (b) 30 of 77 event types carry no position and handlers
   look the soldier up, so a hidden enemy's reload is silent — and events need the same filter (the spike sends them
   all, ids included: a leak); (c) what is event-driven has no past for whoever walks into view (a body that fell
   unseen, blood); (d) a hidden enemy is solid: the predicted soldier walks into it and is put back. Also to keep on
   the server: bot minds, `state.rng`, `shotCount` (it seeds the spread), the enemy's sightings and pings.
5. **Determinism.** One command stream, Bun 1.4.2 against Node 22 (V8), 19,200 ticks. **Without smath** the hash first
   differs at tick 1 (5v5), 2 (2v2), 33 (one soldier alone), and nothing visible follows: from a server state the own
   soldier is exact after 6 and after 64 ticks (59 of 59 windows), any soldier within 3 × 10⁻¹⁴ m, and in five minutes
   from tick 0 none is 1 µm off (last bits; no decision flipped in these runs). **With smath** (a shim over `Math`: the
   sim is not converted on main yet): bit-exact, every tick, all three scenarios.
6. **Feel** (measured, not played: the owner should try the URLs). With no prediction the player's own soldier answers
   after the echo plus 31–47 ms of play-out: 55–70 ms on localhost (fine), 160–175 ms at ping 100 (moving and turning feel
   late; a running target needs 0.75 m of lead, more than a body, with no lag compensation). At 2 % loss the TCP model
   freezes the picture about 190 ms every 1.5 s and stalls input twice as often. Needs prediction: movement, aim,
   stance (done here), then the player's own fire. Needs lag compensation: hits, from about 50 ms. Needs datagrams:
   loss. Fine without: other soldiers (interpolated), grenades, the HUD, spectating.

### Recommendation (question 7): keep D1 as written, with five adjustments around it

1. **The client keeps a `Sim` as its replica.** M7.2–M7.3 plan a `ClientWorld` and a port of every system; the port is
   not needed. A never-stepped `Sim` behind M3.4's read-only type *is* the `ClientWorld`. M7's work is to remove the
   writes (answer 2) and to split what is sent (answer 4).
2. **Deltas against the last state sent, on the reliable link, first;** acknowledged baselines come with datagrams.
3. **Datagrams at the start of M8, not its end (D6).** `Transport` offers "unreliable, unordered" from day one. The
   desktop app is the primary client (D16) and can open a UDP socket (not tried here); the browser keeps the WebSocket.
4. **The netcode must not need bit-exact maths (D7, D18).** Prediction reconciles by state 32 times a second and is
   exact across engines without smath. Convert the sim to smath for what it buys: replays that play on any machine
   (D23) and a portable golden master. A client never compares hashes with the server.
5. **Single player over loopback (D2) needs prediction.** It is affordable (copy, diff, patch, rebuild: 0.2 ms a state
   at 5v5), but without prediction, a state every tick and no play-out buffer it is about 50 ms slower than today.

| | Size | After the spike |
| --- | --- | --- |
| M7 | **L** (was XL) | `snapshot`/`loadState` and the field groups; an in-process server, a loopback link, actions; the interest filter, the roster split and the classification of 77 events (the largest part); the debug API and the shot harness through the server. No port of the systems. |
| M8 | **XL**, in two halves | *M8a, playable on a good link (L):* the transport, a binary delta codec, tick-stamped inputs with a jitter buffer, redundancy and clock sync, an interpolation buffer, prediction of movement, aim and stance with smoothed corrections. *M8b, fair on a bad one (L):* the hands and the player's own effects, lag compensation, datagrams, reconnect, late join, spectators. |
| M9 | **M–L** (was L) | The headless server exists in 400 lines and costs 1 % of a core at 5v5; what is left is operations (config, admin, chat, replay files, hardening). |

**M3 must deliver first:** (1) actions and the read-only view (M3.1, M3.4): a replica cannot be written to; (2) weather,
time of day and bot view in the sim (M3.2, M3.3); (3) `snapshot()` / `loadState()` and a canonical hash (M3.6); (4) the
missing-command policy with a time limit (M3.5); (5) events after the step, each with its tick and a sequence number
(M3.7). **New, from the spike:** (6) every `Soldier` and entity field marked public, presence, owner-only or server-only;
(7) timers as deadline ticks: half the delta goes away; (8) the soldier's step exported, with a context whose emit,
spawn, damage and RNG can be made inert; (9) the match recipe out of `src/client/`.

### Not done

- Nobody played it: the feel answers come from numbers, and the UI was not driven by hand in net mode.
- Lag compensation; a binary codec; acknowledged baselines; clock sync; tick-stamped inputs; a jitter buffer; reconnect;
  spectators; smoothed corrections; an in-process loopback link (the checks use a real localhost WebSocket); filtering
  of events and of entities (only soldiers are filtered, by team sight); a capture of real TCP under loss; the sim on
  smath for real (measured through a shim); the browser client's frame times.
