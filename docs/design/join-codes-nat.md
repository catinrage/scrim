# Design Plan: Community Server Browser + Short Join Codes & UDP NAT Hole-Punching (D21 Revisit)

> **Status:** Planned (not yet scheduled — revisit of Decision D21 in `docs/plan/README.md`).
> **Goal:** Run one lightweight self-hostable **Scrim Directory & Rendezvous Service** (`server/directory.ts`) on a single small VPS + domain that powers **both**:
> 1. **Community Server Browser (Master List)** — one-click discovery of public dedicated servers and public player-hosted matches.
> 2. **Short Join Codes + UDP NAT Hole-Punching** — instant `K7M-4P2` friend invites without manual port forwarding or sharing raw IP addresses.

---

## 1. Unified Architecture (One Domain, One Small VPS)

Scrim already ships:
- Self-contained desktop hosting (`desktop/host.ts`) with UPnP (`desktop/upnp.ts`) and LAN discovery (`desktop/lan-discover.ts`), plus standalone dedicated servers (`server/`).
- Low-bandwidth binary snapshots (`~5.7 KB/s` per client at 5v5) with an authenticated UDP lane (`desktop/lane-socket.ts`, 48-bit session tokens + path validation).

One Bun process (`server/directory.ts`) behind Caddy/TLS serves **both** features from a single in-memory TTL registry (zero database required):

```
                ┌──────────────────────────────────────────┐
                │  Scrim Directory & Rendezvous (tiny VPS) │
                │  HTTPS/WSS :443  +  UDP :3478 & :3479    │
                │  • Public Server Browser (/v1/servers)   │
                │  • Private/Public Join Codes (/v1/signal)│
                │  • Dual-Port UDP NAT Endpoint Mapping    │
                └────────────┬────────────────┬────────────┘
         Register / Heartbeat│                │ Browse list / Resolve code
         + UDP STUN bind     │                │ + UDP STUN bind
                ┌────────────▼──┐          ┌──▼────────────┐
                │ Dedicated or  │◄════════►│  Player App   │
                │ Desktop Host  │ Direct / │  (Join /      │
                │ (NAT/Public)  │ UDP Punch│   Browser)    │
                └───────────────┘          └───────────────┘
```

---

## 2. Pillar A — Community Server Browser (Master List)

### Server Registration & Heartbeats
- Dedicated servers opt in via `sv.public = true` (`--public`, `sv.name`, `sv.region`, `sv.tags`); desktop hosts have a **"List publicly in Server Browser"** toggle (off by default for private friend sessions).
- Servers register over HTTPS/WSS (`POST /v1/servers/register` or persistent WSS session) and send lightweight heartbeats every **20 s** (TTL **50 s** so crashed servers vanish automatically).
- **Liveness verification:** Before listing a direct-IP dedicated server publicly, the directory performs a single fast probe (UDP/HTTP handshake echo) to verify the server is actually reachable and prevent spoofed/dead entries.

### Server Entry Schema
- `id`, `code` (every listed server also gets a shareable join code!), `name`, `region` (`eu`, `na`, `as`, etc.)
- `game` (e.g. `strike`, `battle-royale`, `heist`, or custom `.scrimpack` id), `mode`, `map`
- `players`, `bots`, `maxPlayers`
- `protocolVersion`, `hasPassword`, `pure` (`sv.pure`), `packRequired` + `packSizeBytes`
- `connectivity`: `"direct"` (dedicated/UPnP) or `"punch"` (NAT-traversed desktop host)

### In-Game Server Browser UI (`Join a server` screen)
- Tabs: **Internet (Community)** · **Local Network (LAN)** · **Join by Code / Address** · **Favorites / Recent**.
- Filters & sorting: game/mode filter, hide empty/full/passworded, search by name/map, sort by player count or **real client-measured UDP/HTTP ping** (pinged directly from the client, not the VPS).
- One-click **Join** resolves either direct address or NAT punch seamlessly.

---

## 3. Pillar B — Short Join Codes + UDP NAT Hole-Punching

### Short Join Codes
- **Format:** 6 characters from Crockford Base32 (`23456789ABCDEFGHJKMNPQRSTVWXYZ`, omitting ambiguous `0/O/1/I/L`), formatted as `K7M-4P2` (accepted case-insensitively with or without hyphen).
- **Keyspace:** `30^6 = 729,000,000` active codes — collision-free and easy to read over voice chat.
- Every hosted match gets a join code (private by default — unlisted from `/v1/servers` unless `public: true`).

### Connection & NAT Traversal Waterfall
When a player joins via either a **Server Browser entry** or a **Join Code**, the client runs candidates fastest-first:

1. **Same-LAN direct (`localCandidates`)**: If host and joiner share a router / LAN, connect directly at `<1 ms` without NAT hairpinning.
2. **UPnP / Direct WAN (`directEndpoint`)**: If the server is publicly reachable (dedicated server or verified UPnP), connect immediately.
3. **Simultaneous UDP Hole-Punch**:
   - Both Host and Joiner bind their match UDP socket (reusing `desktop/lane-socket.ts` — no socket rebind!) and send a `PUNCH_BIND` packet to Rendezvous UDP port A and port B (port-delta detects Endpoint-Independent vs Symmetric NAT).
   - Rendezvous exchanges each peer's observed `publicUdp` + a one-time HMAC-signed `punchNonce` (blocks third-party UDP reflection/amplification).
   - Both sides fire a staggered burst (`12` packets over `1.8 s`) of `PUNCH_HELLO(punchNonce)` directly at each other's public `ip:port` to open stateful firewall pinholes.
   - First bidirectional `PUNCH_ACK` promotes the pair directly into Scrim's existing match transport.
4. **Optional Relay Fallback (Phase 3 — for strict CGNAT / Symmetric-to-Symmetric NAT)**:
   - Hole-punching works across ~80–85% of home routers, but fails when *both* peers sit behind carrier-grade or symmetric NAT.
   - On punch timeout (`2.0 s`), peers can fall back to an authenticated UDP/WSS packet forwarder on the same VPS (`~6 KB/s` per player).

---

## 4. Infrastructure & Cost

| Component | Requirement | Approx. Cost |
| --- | --- | --- |
| **Domain** | e.g. `net.scrim.gg` (DNS + automatic Caddy/Let's Encrypt TLS) | ~$10–15 / year |
| **VPS** | Single small Linux VPS (2 vCPU / 2–4 GB RAM / 20 TB transfer, e.g. Hetzner CX22) | ~$4–5 / month |
| **Runtime** | Single Bun process (`server/directory.ts`) — pure in-memory TTL store, zero DB ops | $0 |

- **Self-hostable & future-proof:** Clients read `net.directory_url` from settings (defaulting to the official domain). Communities can point to their own directory server or set `""` for offline/pure IP+LAN mode. Using a domain lets us migrate VPS providers or add multi-region GeoDNS later without breaking released builds.

---

## 5. Security & Anti-Abuse Guardrails

- **No UDP amplification:** `PUNCH_BIND` responses are `<=` request size; peers only send `PUNCH_HELLO` to targets authorized by a live Rendezvous HMAC token.
- **Anti-spam & anti-spoofing:** Max 3 active rooms per IP, 10 private code lookups/min per IP, strict 256-byte signaling datagram cap, server names/tags sanitized & length-capped, and reachability check before listing direct servers publicly.
- **Zero match eavesdropping:** Server passwords, `.scrimpack` payloads, chat, and gameplay traffic never touch the directory/signaling channel (and relay fallback carries already-authenticated session streams).
- **Browser client behavior:** Browsers can browse the full Server Browser and join direct WSS/dedicated servers (or Phase 3 WSS-relayed hosts); UDP-punched desktop-only hosts clearly show a "Desktop app required" badge.

---

## 6. Phased Implementation Plan

### Phase 1 — Directory + Server Browser + Join Codes (MVP)
- Implement `server/directory.ts` (Bun HTTPS/WSS + dual-port UDP STUN/punch listener, `/v1/servers` public list, `/v1/signal` room code registry).
- Add server-side heartbeat client (`src/server/directory-client.ts`) and desktop signaling helper (`desktop/signal.ts`), controlled by `net.directory_url` and `sv.public`.
- Add the **Internet (Community)** Server Browser tab + **Join Code** input to `Join a server`, and show a copyable `K7M-4P2` code + "List publicly" toggle in `Host a game`.
- Automated tests covering TTL expiry, rate limits, private vs public visibility, liveness probes, and simulated NAT tables.

### Phase 2 — Simultaneous UDP Hole-Punching
- Unify host/joiner UDP socket lifecycle in `desktop/lane-socket.ts` so the punched pinhole stays open straight into match traffic (plus lightweight reliable framing over the punched UDP socket for initial join/handshake so no separate TCP port is required).
- Live 2-machine WAN verification across consumer routers & mobile hotspots.

### Phase 3 — Relay Fallback & Polish
- Authenticated relay fallback for symmetric-NAT / CGNAT pairs with per-room bandwidth caps.
- Favorites / Recent servers persistence, server player-list hover preview, and regional latency filtering.
