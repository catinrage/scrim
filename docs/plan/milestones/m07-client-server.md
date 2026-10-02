# M7 — Client/server split, in-process *(size XL; after M2, M3, M4)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01, after the network spike: [../spikes/net.md](../spikes/net.md)).** Size **L**, not XL. What
the spike changed:
- **No port of the client systems.** The client keeps a `Sim` as a never-stepped *replica*, loaded from the server's
  states, with the server's events re-emitted through its emitter: all 39 systems, the HUD and the audio ran unchanged.
  The replica behind M3.4's read-only type *is* the `ClientWorld` (M7.2 and M7.3 fall away).
- **M7's real work:** `snapshot`/`loadState` and the field groups (public, presence, owner-only, server-only); an
  in-process server with a loopback link and actions; the interest filter, a public roster apart from presence, and
  the classification of the 77 event types (the largest part); the debug API and the shot harness through the server.
- **Single player must not get slower (D2):** the in-process link either steps the server inside the client's frame
  with no play-out delay, or predicts the local soldier; decide by measurement in the first work package.
- **Before it:** the M3 items listed in the spike ("M3 must deliver first"), then the perception service (M2.1) for a
  *player's* view, which the filter needs.
- The desktop app is the primary client (D16): a game for friends is hosted from the app, because a browser tab cannot
  accept connections.

**Status (2026-10-02).**
- ☑ **The path** (`track/loopback`): a `MatchServer`, a link with a loopback implementation, the `ReplicaDriver` — the
  game's own driver now; `LocalDriver` stays for one release behind `?local=1`. The server is stepped inside the
  client's frame: the input-to-picture delay is identical to before (0 frames at 60 fps; 0.68 of a frame at 165),
  where prediction would have shown the player's own shot a frame late. Cost: about a fifth more JavaScript in a
  60 fps frame (+0.73 ms on 3.1), +7 % median at 165 fps; 70 % of it is one walk of the state per tick, of which 38 %
  is the bots' minds — to be cut with the codec (M8a). The app's boot check: 165 fps on the 165 Hz panel. Every mode,
  the sandbox's tools, the menu's backdrop, replays and the debug API play through the server; a test shows the same
  frames, state, events and sounds as the local driver in every mode. A test that sets a scene writes to
  `game.authority`. Six places read an action's answer at once (fine with the page's server, undefined with a remote
  one): fixed with the real connection.
- ☑ **What each client may know** (`track/interest`): one set of functions judges a *player's* view for the client's
  fog and the server's filter (`src/sim/perception/player.ts`); groups public, presence, team, owner, server; 109
  event types classed (public 4, seen 11, heard 74, team 5, owner 6, server 8); a public roster; the dead where they
  fell; wired into the page's server, where every client is filtered except the local player's own
  (`?filtered=1` filters that too). Cost: 50–70 µs per client per tick at 5v5. Tests: tick-by-tick invariants over
  whole bot matches in every mode, and single player whole against filtered, frame for frame.
- ☑ **The client reads only what it is sent** (`track/client-fair`): the client's view is typed from the field-group
  tables themselves (`src/sim/known.ts`) — a server field is not on `SimView` (reading one does not compile), team
  and owner fields are optional and narrowed by `ownSoldier` / `isOwn` / `ownThing`. Heist's fan reads
  `Soldier.noticedBy` (owner; written at the tick's end) and is drawn only for guards the player perceives. What only
  the server knows reaches the client by one door, the debug channel (`src/client/debug-channel.ts`: the operator of
  a match stepped in its page; a guest has none). Five fields changed group (a thrown thing's `armed` and `bounces`
  and a station's `restock` are presence; a pickup's `age` and a drone's `dropIn` are owner); the seed is withheld
  from filtered snapshots. Tests: every mode plays the same behind the filter on the real HUD and audio (own and
  match print identical every frame; eye-dependent print differs on at most 4 of 540 frames).
- **Decided by the lead:** single player stays unfiltered by default until two things exist, so that its picture does
  not lose anything: marks of unseen fights (blood, scorch, holes) as world state, and coarser knowledge of bodies
  known only by ear, by their light or by team sight. Earshot stays the audio's reach without a wall cut (the client
  needs the sound to play it muffled).
- **Decided by the lead after `track/client-fair`:** whether another's weapon is spent or locked, and a belt's count,
  stay the owner's (the picture of another's body at rest is the accepted difference); the filter is to trim
  `noticedBy` to the guards the player perceives; a mount's `shotCount` is to be split into what the brass pile shows
  (presence) and what seeds its spread (server). The last two go with M8b's hardening.
- **Leaks that remain, for M8b's hardening:** a body known by ear, light or team sight is sent with full presence
  (place, aim, hp, item in hand); a `sound` record carries the exact muzzle, gun and aim; lit things on screen are
  known through walls; the roster's alive/K/D is public. A server constraint: clients are asked in seat order with
  nothing written between them (shared copies).

---

**Goal:** single player runs as a local server plus client over loopback. No client code reads the `Sim`.

- [ ] **M7.1 Replication model:** per-kind net schemas (fields, quantisation, priority); per-client snapshots filtered by interest (the M2.1 perception service); classification of every sim event (§5.12).
- [ ] **M7.2 `ClientWorld`:** replicated state plus an event stream, with interpolation. A compatibility adapter exposes the read API systems use today, so migration can be mechanical.
- [ ] **M7.3 Port the client systems, UI, audio and debug API to `ClientWorld`,** one system at a time. Lint: nothing in `client`, `ui` or `audio` imports the mutable `Sim`.
- [ ] **M7.4 Loopback transport,** with an optional artificial latency, loss and jitter conditioner.
- [ ] **M7.5 Fog of war from replication:** hidden enemies simply don't exist on the client. The client fog service handles only dimming and drawing rules for what was replicated.
- [ ] **M7.6 Tracer and hit timing** (`src/client/tracer.ts`) works from replicated events stamped with server ticks.
- [ ] **M7.7 Who-sees-what tests:** for scripted scenarios, assert that a client never receives an entity or event its player couldn't perceive.

**Acceptance:**
- Every package plays in single player exclusively through the loopback path, with identical gameplay (the server-side golden master is unchanged).
- The lints pass.
- The who-sees-what tests pass.
