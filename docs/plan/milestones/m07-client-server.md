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
