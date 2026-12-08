/**
 * UDP LAN server discovery beacon (server/main.ts, desktop/lan-discover.ts):
 * dedicated and desktop-hosted servers periodically broadcast a tiny JSON
 * announcement on UDP port 44780 so players on the same local network see
 * live games under Join a server without typing an IP address.
 *
 * Respects `--no-lan` to disable; silently no-ops if UDP bind or broadcast
 * fails in restricted environments. Pure encode/parse helpers are shared with
 * the desktop listener and tested without sockets.
 */
import { randomBytes } from "node:crypto";
import { createSocket, type Socket } from "node:dgram";
import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import { isVirtualAdapter } from "./announce";

/** UDP port LAN beacons are broadcast to and listened on. */
export const LAN_DISCOVERY_PORT = 44780;
/** How often a server broadcasts its LAN beacon (ms). */
export const LAN_BEACON_INTERVAL_MS = 2000;
/** How long a discovered LAN server stays listed without a fresh beacon (ms). */
export const LAN_SERVER_TTL_MS = 6000;
/** Maximum accepted UDP beacon datagram size (bytes). */
export const LAN_PACKET_MAX = 512;

const MAX_NAME_LEN = 64;
const MAX_ID_LEN = 32;
const MAX_VERSION_LEN = 32;
const MAX_PLAYERS = 64;

/** The JSON payload broadcast over UDP on the local network. */
export interface LanBeacon {
  readonly game: "scrim";
  readonly name: string;
  readonly mode: string;
  readonly map: string;
  readonly players: number;
  readonly maxPlayers: number;
  readonly port: number;
  readonly version: string;
  readonly passworded: boolean;
  /** Stable per-process server instance ID so multi-NIC clients deduplicate one server heard on several interfaces. */
  readonly sid?: string;
}

/** Input passed to `encodeLanBeacon` (the constant `"scrim"` tag is added automatically). */
export type LanBeaconInfo = Omit<LanBeacon, "game">;

/** Strip control characters, collapse spaces, and clip to `max` characters. */
function cleanText(raw: string, max: number): string {
  let out = "";
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    out += code < 0x20 || code === 0x7f ? " " : ch;
  }
  return out.replace(/\s+/g, " ").trim().slice(0, max).trim();
}

const isWhole = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/;

/** Serialize a server snapshot into a compact UTF-8 JSON beacon datagram. */
export function encodeLanBeacon(info: LanBeaconInfo): Uint8Array {
  const maxPlayers = Math.max(1, Math.min(MAX_PLAYERS, Math.trunc(info.maxPlayers)));
  const players = Math.max(0, Math.min(MAX_PLAYERS, Math.trunc(info.players)));
  const port = Math.max(1, Math.min(65535, Math.trunc(info.port)));
  const sid = typeof info.sid === "string" ? cleanText(info.sid, MAX_ID_LEN) : "";
  const payload: LanBeacon = {
    game: "scrim",
    name: cleanText(info.name, MAX_NAME_LEN) || "Scrim server",
    mode: cleanText(info.mode, MAX_ID_LEN),
    map: cleanText(info.map, MAX_ID_LEN),
    players,
    maxPlayers,
    port,
    version: cleanText(info.version, MAX_VERSION_LEN) || "0.0.0",
    passworded: info.passworded === true,
    ...(sid && SAFE_ID.test(sid) ? { sid } : {}),
  };
  return new TextEncoder().encode(JSON.stringify(payload));
}

/** Parse and validate an incoming UDP LAN beacon packet; returns null for any malformed or foreign packet. */
export function parseLanBeacon(raw: Uint8Array | string): LanBeacon | null {
  let text: string;
  if (typeof raw === "string") {
    if (raw.length === 0 || raw.length > LAN_PACKET_MAX) return null;
    text = raw;
  } else {
    if (raw.byteLength === 0 || raw.byteLength > LAN_PACKET_MAX) return null;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
    } catch {
      return null;
    }
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const r = parsed as Record<string, unknown>;
  if (r.game !== "scrim") return null;
  if (typeof r.name !== "string" || typeof r.mode !== "string" || typeof r.map !== "string" || typeof r.version !== "string") return null;
  if (typeof r.passworded !== "boolean") return null;
  if (!isWhole(r.port, 1, 65535)) return null;
  if (!isWhole(r.maxPlayers, 1, MAX_PLAYERS)) return null;
  if (!isWhole(r.players, 0, MAX_PLAYERS)) return null;
  const name = cleanText(r.name, MAX_NAME_LEN);
  const mode = cleanText(r.mode, MAX_ID_LEN);
  const map = cleanText(r.map, MAX_ID_LEN);
  const version = cleanText(r.version, MAX_VERSION_LEN);
  if (name === "" || !SAFE_ID.test(mode) || !SAFE_ID.test(map) || version === "") return null;
  let sid: string | undefined;
  if (r.sid !== undefined) {
    if (typeof r.sid !== "string") return null;
    const cleaned = cleanText(r.sid, MAX_ID_LEN);
    if (!SAFE_ID.test(cleaned)) return null;
    sid = cleaned;
  }
  return {
    game: "scrim",
    name,
    mode,
    map,
    players: r.players,
    maxPlayers: r.maxPlayers,
    port: r.port,
    version,
    passworded: r.passworded,
    ...(sid !== undefined ? { sid } : {}),
  };
}

/** Compute IPv4 subnet broadcast address from `address` and `netmask`; null if either is not a dotted IPv4 address. */
export function ipv4Broadcast(address: string, netmask: string): string | null {
  const a = address.split(".").map(Number);
  const m = netmask.split(".").map(Number);
  if (a.length !== 4 || m.length !== 4) return null;
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const ao = a[i]!;
    const mo = m[i]!;
    if (!Number.isInteger(ao) || ao < 0 || ao > 255 || !Number.isInteger(mo) || mo < 0 || mo > 255) return null;
    out.push((ao | (~mo & 0xff)) & 0xff);
  }
  return out.join(".");
}

/** Broadcast destinations for active non-internal IPv4 interfaces (skipping virtual switches when real NICs exist), plus 255.255.255.255. */
export function broadcastTargets(ifaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()): string[] {
  const real = new Set<string>();
  const virtual = new Set<string>();
  for (const [adapter, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    const bucket = isVirtualAdapter(adapter) ? virtual : real;
    for (const info of entries) {
      if (info.internal || info.family !== "IPv4") continue;
      const bcast = ipv4Broadcast(info.address, info.netmask);
      if (bcast && bcast !== "0.0.0.0") bucket.add(bcast);
    }
  }
  const chosen = real.size > 0 ? real : virtual;
  return ["255.255.255.255", ...chosen];
}

export interface LanBeaconOptions {
  /** Called before each broadcast to build the live server announcement. */
  readonly snapshot: () => LanBeaconInfo;
  /** Destination UDP port (default `LAN_DISCOVERY_PORT`). */
  readonly port?: number;
  /** Broadcast period in ms (default `LAN_BEACON_INTERVAL_MS`). */
  readonly intervalMs?: number;
  /** Optional override for target broadcast addresses (tests). */
  readonly targets?: () => readonly string[];
}

export interface LanBeaconHandle {
  stop(): void;
}

/**
 * Start periodically broadcasting UDP LAN announcements for this server.
 * Silently no-ops if UDP socket creation, bind, or broadcast fails.
 */
export function startLanBeacon(options: LanBeaconOptions): LanBeaconHandle {
  const port = options.port ?? LAN_DISCOVERY_PORT;
  const intervalMs = options.intervalMs ?? LAN_BEACON_INTERVAL_MS;
  const getTargets = options.targets ?? broadcastTargets;
  const instanceSid = randomBytes(6).toString("hex");
  let socket: Socket | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    if (socket) {
      const s = socket;
      socket = null;
      try {
        s.close();
      } catch {
        // Already closed.
      }
    }
  };

  const broadcast = (): void => {
    if (stopped || !socket) return;
    let bytes: Uint8Array;
    try {
      const snap = options.snapshot();
      bytes = encodeLanBeacon({ ...snap, sid: snap.sid ?? instanceSid });
    } catch {
      return;
    }
    for (const target of getTargets()) {
      try {
        socket.send(bytes, port, target, () => {
          // Silently ignore per-interface send errors (e.g. unreachable/restricted network).
        });
      } catch {
        // Silently ignore send exceptions.
      }
    }
  };

  try {
    socket = createSocket({ type: "udp4", reuseAddr: true });
    socket.on("error", () => {
      // Restricted environment or closed socket: silently turn into a no-op.
      stop();
    });
    socket.bind(0, () => {
      if (stopped || !socket) return;
      try {
        socket.setBroadcast(true);
      } catch {
        stop();
        return;
      }
      socket.unref?.();
      broadcast();
      timer = setInterval(broadcast, intervalMs);
      timer.unref?.();
    });
  } catch {
    stop();
  }

  return { stop };
}
