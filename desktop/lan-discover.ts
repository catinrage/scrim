/**
 * UDP LAN server discovery listener (desktop/main.ts, desktop/window.ts):
 * binds a UDP4 socket on port 44780 on demand while the Join screen is open,
 * parses incoming Scrim LAN beacons (server/lan-beacon.ts), expires stale
 * servers after ~6 s, and pushes clean server lists to the page over IPC.
 *
 * Pure tracker (`LanServerTracker`) is decoupled from `node:dgram` so packet
 * parsing, deduplication, and TTL expiry are unit-tested without real sockets.
 * Never opens a socket until `start()` is explicitly called, and silently
 * degrades to an empty list if UDP bind fails in restricted environments.
 */
import { createSocket, type Socket } from "node:dgram";
import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import { isVirtualAdapter } from "../server/announce";
import { LAN_DISCOVERY_PORT, LAN_SERVER_TTL_MS, parseLanBeacon } from "../server/lan-beacon";
import { LAN_SERVERS_MAX, type LanServerInfo } from "../src/client/desktop-api";
import type { Log } from "./log";

/** How often stale servers are pruned while listening (ms). */
export const LAN_PRUNE_INTERVAL_MS = 1000;

interface TrackedServer {
  /** Active sender addresses seen for this server -> lastSeen timestamp. */
  readonly addresses: Map<string, number>;
  info: LanServerInfo;
  lastSeen: number;
}

/** Normalize sender IP (strips IPv4-mapped IPv6 prefix `::ffff:`). */
export function normalizeLanAddress(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith("::ffff:") ? trimmed.slice(7) : trimmed;
}

/** Collect IPv4 addresses belonging to local virtual adapters (WSL, Docker, Hyper-V, VMware, etc.). */
export function localVirtualAddresses(ifaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()): ReadonlySet<string> {
  const out = new Set<string>();
  for (const [adapter, entries] of Object.entries(ifaces)) {
    if (!entries || !isVirtualAdapter(adapter)) continue;
    for (const info of entries) {
      if (!info.internal && info.family === "IPv4") out.add(info.address);
    }
  }
  return out;
}

/**
 * Rank candidate sender addresses for the same server (lower is preferred):
 * real LAN host IPs ahead of `.1` virtual host-only gateways, `172.16-31` bridges,
 * known local virtual adapters, link-local, and loopback.
 */
function lanAddressRank(address: string, virtualAddresses?: ReadonlySet<string>): number {
  let score = 0;
  if (virtualAddresses?.has(address)) score += 100;
  if (address === "::1" || address.startsWith("127.")) return score + 200;
  if (address.startsWith("192.168.")) score += 0;
  else if (address.startsWith("10.")) score += 1;
  else if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(address)) score += 2;
  else if (address.startsWith("169.254.")) score += 9;
  else score += 3;
  // Virtual host-only adapters (WSL/Hyper-V/Docker/VMware) almost always bind `.1` on the host.
  if (address.endsWith(".1")) score += 10;
  return score;
}

/** Pick the single best, deterministic sender address from active candidates so the displayed IP never flickers. */
function pickBestAddress(addresses: Iterable<string>, virtualAddresses?: ReadonlySet<string>): string {
  let best = "";
  let bestRank = Number.POSITIVE_INFINITY;
  for (const addr of addresses) {
    const r = lanAddressRank(addr, virtualAddresses);
    if (best === "" || r < bestRank || (r === bestRank && addr.localeCompare(best) < 0)) {
      best = addr;
      bestRank = r;
    }
  }
  return best;
}

const SAME_SERVER = (a: LanServerInfo, b: LanServerInfo): boolean =>
  a.id === b.id &&
  a.address === b.address &&
  a.port === b.port &&
  a.name === b.name &&
  a.mode === b.mode &&
  a.map === b.map &&
  a.players === b.players &&
  a.maxPlayers === b.maxPlayers &&
  a.version === b.version &&
  a.passworded === b.passworded;

/**
 * Pure in-memory table of discovered LAN servers with TTL expiry.
 * Emits `onChange` only when the visible server list actually changes.
 */
export class LanServerTracker {
  private readonly servers = new Map<string, TrackedServer>();

  constructor(
    private readonly now: () => number = () => Date.now(),
    private readonly ttlMs: number = LAN_SERVER_TTL_MS,
    private readonly onChange?: (servers: readonly LanServerInfo[]) => void,
    private readonly virtualAddresses?: ReadonlySet<string>,
  ) {}

  /** Ingest one raw UDP packet from `remoteAddress`. Returns true if accepted as a valid Scrim beacon. */
  ingest(data: Uint8Array | string, remoteAddress: string): boolean {
    const beacon = parseLanBeacon(data);
    if (!beacon) return false;
    const address = normalizeLanAddress(remoteAddress);
    if (!address || !/^[0-9a-fA-F:.]{2,45}$/.test(address)) return false;
    const key = beacon.sid ? `sid:${beacon.sid}` : `${address}:${beacon.port}`;
    const at = this.now();
    const cutoff = at - this.ttlMs;
    const existing = this.servers.get(key);
    if (!existing && this.servers.size >= LAN_SERVERS_MAX) {
      // Evict the oldest server if the table is full.
      let oldestKey: string | null = null;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [k, v] of this.servers) {
        if (v.lastSeen < oldestAt) {
          oldestAt = v.lastSeen;
          oldestKey = k;
        }
      }
      if (oldestKey !== null) this.servers.delete(oldestKey);
    }
    const addresses = existing ? existing.addresses : new Map<string, number>();
    addresses.set(address, at);
    for (const [addr, seenAt] of addresses) {
      if (seenAt < cutoff) addresses.delete(addr);
    }
    const bestAddress = pickBestAddress(addresses.keys(), this.virtualAddresses);
    const id = `${bestAddress}:${beacon.port}`;
    const info: LanServerInfo = {
      id,
      address: bestAddress,
      port: beacon.port,
      name: beacon.name,
      mode: beacon.mode,
      map: beacon.map,
      players: beacon.players,
      maxPlayers: beacon.maxPlayers,
      version: beacon.version,
      passworded: beacon.passworded,
    };
    const changed = !existing || !SAME_SERVER(existing.info, info);
    this.servers.set(key, { addresses, info, lastSeen: at });
    if (changed) this.onChange?.(this.list());
    return true;
  }

  /** Expire servers (and stale interfaces on multi-NIC servers) older than `ttlMs`. Returns true if the list changed. */
  prune(): boolean {
    const cutoff = this.now() - this.ttlMs;
    let changed = false;
    for (const [key, entry] of this.servers) {
      for (const [addr, seenAt] of entry.addresses) {
        if (seenAt < cutoff) entry.addresses.delete(addr);
      }
      if (entry.addresses.size === 0 || entry.lastSeen < cutoff) {
        this.servers.delete(key);
        changed = true;
      } else if (!entry.addresses.has(entry.info.address)) {
        const bestAddress = pickBestAddress(entry.addresses.keys(), this.virtualAddresses);
        entry.info = { ...entry.info, id: `${bestAddress}:${entry.info.port}`, address: bestAddress };
        changed = true;
      }
    }
    if (changed) this.onChange?.(this.list());
    return changed;
  }

  /** Remove all tracked servers. */
  clear(): void {
    const had = this.servers.size > 0;
    this.servers.clear();
    if (had) this.onChange?.([]);
  }

  /** Current non-expired LAN servers, sorted stably by name then address:port. */
  list(): LanServerInfo[] {
    const cutoff = this.now() - this.ttlMs;
    const out: LanServerInfo[] = [];
    for (const entry of this.servers.values()) {
      if (entry.lastSeen >= cutoff) out.push(entry.info);
    }
    out.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return out;
  }
}

export interface LanDiscoverOptions {
  /** Deliver updated server list to the renderer page. */
  readonly deliver: (servers: readonly LanServerInfo[]) => void;
  readonly log?: Log;
  /** UDP port to bind (default `LAN_DISCOVERY_PORT`). */
  readonly port?: number;
  /** Stale server expiry in ms (default `LAN_SERVER_TTL_MS`). */
  readonly ttlMs?: number;
  /** Optional clock override (tests). */
  readonly now?: () => number;
}

/**
 * On-demand UDP4 listener for LAN server beacons.
 * Inactive until `start()` is called; stops cleanly on `stop()`.
 */
export class LanDiscover {
  private readonly tracker: LanServerTracker;
  private socket: Socket | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private active = false;

  constructor(private readonly o: LanDiscoverOptions) {
    this.tracker = new LanServerTracker(
      o.now ?? (() => Date.now()),
      o.ttlMs ?? LAN_SERVER_TTL_MS,
      (servers) => {
        if (this.active) this.o.deliver(servers);
      },
      localVirtualAddresses(),
    );
  }

  /** Whether the listener is currently active. */
  get running(): boolean {
    return this.active;
  }

  /** Start listening for UDP LAN beacons and return the current list of known servers. */
  start(): Promise<readonly LanServerInfo[]> {
    if (this.active) return Promise.resolve(this.tracker.list());
    this.active = true;
    const port = this.o.port ?? LAN_DISCOVERY_PORT;
    return new Promise<readonly LanServerInfo[]>((resolve) => {
      let settled = false;
      const done = (): void => {
        if (settled) return;
        settled = true;
        resolve(this.tracker.list());
      };
      try {
        const sock = createSocket({ type: "udp4", reuseAddr: true });
        this.socket = sock;
        sock.on("error", (err) => {
          this.o.log?.(`lan: discovery unavailable (${err.message})`);
          this.stop();
          done();
        });
        sock.on("message", (msg, rinfo) => {
          if (!this.active) return;
          this.tracker.ingest(msg, rinfo.address);
        });
        sock.bind(port, () => {
          if (!this.active || this.socket !== sock) {
            try {
              sock.close();
            } catch {
              // Already closed.
            }
            return done();
          }
          try {
            sock.setBroadcast(true);
          } catch {
            // Receiving broadcasts does not strictly require setBroadcast on all platforms.
          }
          sock.unref?.();
          this.timer = setInterval(() => this.tracker.prune(), LAN_PRUNE_INTERVAL_MS);
          this.timer.unref?.();
          done();
        });
      } catch {
        this.stop();
        done();
      }
    });
  }

  /** Stop listening, release the UDP socket, and clear cached entries. */
  stop(): void {
    this.active = false;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.socket) {
      const sock = this.socket;
      this.socket = null;
      try {
        sock.close();
      } catch {
        // Already closed.
      }
    }
    this.tracker.clear();
  }
}
