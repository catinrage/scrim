# M8 — Networked play *(size XL; after M7)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Pending the network spike: see the notes in [M7](m07-client-server.md). Spectators
(M8.8) are in scope for the first servers (D23, the owner).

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
