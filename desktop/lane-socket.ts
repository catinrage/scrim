/**
 * What the app's lane relay needs of the system (desktop/lane.ts `LaneRelayOptions`): a UDP socket connected to one
 * server (`node:dgram`), and the server's own word of its datagram port (a GET of its `/status`: server/main.ts).
 * No Electron: the main process hands both to the relay (desktop/main.ts), and a test runs them against a server on
 * this machine.
 */
import { createSocket } from "node:dgram";
import { lookup } from "node:dns/promises";
import { request as httpRequest, type RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, isIPv6 } from "node:net";
import { LANE_PORT_MIN, type RelaySocket } from "./lane";

/** How long a server has to say its status (ms), and the most of its answer that is read (bytes: a status is a few hundred). */
const STATUS_WAIT_MS = 4000;
const STATUS_BYTES_MOST = 64 * 1024;

/** Resolve `host` once to an IP literal (IPv4 or IPv6), so `/status` and UDP connect target the exact same host. */
export async function resolveHost(host: string): Promise<string> {
  if (isIP(host) !== 0) return host;
  const { address } = await lookup(host, { verbatim: true });
  if (isIP(address) === 0) throw new Error(`unexpected address for ${host}`);
  return address;
}

/**
 * A UDP socket connected to `host`:`port` (already resolved to a pinned IP by `LaneRelay`): what it sends goes there
 * alone, and what it hears — handed to `data`, as bytes of their own — comes from there alone.
 */
export function connectUdp(host: string, port: number, data: (bytes: Uint8Array) => void): Promise<RelaySocket> {
  if (!Number.isInteger(port) || port < LANE_PORT_MIN || port > 65535) {
    return Promise.reject(new RangeError(`invalid datagram port: ${port}`));
  }
  return new Promise((resolve, reject) => {
    const socket = createSocket(isIPv6(host) ? "udp6" : "udp4");
    let made = false;
    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      try {
        socket.close();
      } catch {
        // (Never opened.)
      }
    };
    socket.on("error", (err) => {
      // Before it is connected: there is no socket. After: a datagram that could not go, or that nobody took — lost.
      if (made) return;
      close();
      reject(err);
    });
    // (A copy: what the system hands over may be a view of a larger buffer, and only the datagram crosses to the page.)
    socket.on("message", (bytes) => data(Uint8Array.prototype.slice.call(bytes) as Uint8Array));
    socket.connect(port, host, () => {
      made = true;
      resolve({
        send: (bytes) => {
          if (!closed) socket.send(bytes, () => undefined);
        },
        close,
      });
    });
  });
}

/** A `net.connect` lookup callback that always returns the already-resolved IP literal asynchronously without another DNS query. */
function pinnedLookup(address: string, family: 4 | 6): NonNullable<RequestOptions["lookup"]> {
  return ((_hostname: string, options: unknown, callback?: unknown) => {
    const done = (typeof options === "function" ? options : callback) as (err: NodeJS.ErrnoException | null, addr: unknown, fam?: number) => void;
    const all = typeof options === "object" && options !== null && Boolean((options as { all?: boolean }).all);
    // Real dns.lookup is always async; invoking the callback synchronously re-enters Bun's Win32 socket connect.
    process.nextTick(() => {
      if (all) done(null, [{ address, family }]);
      else done(null, address, family);
    });
  }) as NonNullable<RequestOptions["lookup"]>;
}

/**
 * The datagram port the server whose WebSocket is at `host`:`port` says it has (0: none — it says none, it did not
 * answer, what it said is no status, or it named a privileged port < 1024). The request connects exclusively to the
 * pinned IP (`pinnedIp`, or resolved once here) while keeping `host` for the HTTP `Host` header and TLS SNI/cert check;
 * redirects are refused, and its answer is read to a bound.
 */
export async function askUdpPort(host: string, port: number, secure: boolean, pinnedIp?: string): Promise<number> {
  const ip = pinnedIp ?? (await resolveHost(host));
  const family = isIP(ip);
  if (family !== 4 && family !== 6) throw new Error(`invalid address: ${ip}`);
  const request = secure ? httpsRequest : httpRequest;
  return new Promise<number>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const reqOpts: RequestOptions = {
      hostname: host,
      port,
      path: "/status",
      method: "GET",
      agent: false,
      headers: { accept: "application/json" },
    };
    if (host !== ip) reqOpts.lookup = pinnedLookup(ip, family);
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    const cancelKill = (): void => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
    };
    const req = request(reqOpts, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) {
        res.resume();
        return finish(() => reject(new Error(`redirect (${status})`)));
      }
      if (status < 200 || status >= 300) {
        res.resume();
        return finish(() => resolve(0));
      }
      const parts: Uint8Array[] = [];
      let size = 0;
      let overflow = false;
      res.on("data", (chunk: Uint8Array | string) => {
        if (overflow) return;
        const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        size += buf.length;
        if (size > STATUS_BYTES_MOST) {
          overflow = true;
          parts.length = 0;
          res.resume();
          finish(() => resolve(0));
          // Destroy on a macrotask only if the response is still open (avoids Bun 1.4.2 Win32 IOCP UAF while still bounding hostile streams).
          killTimer = setTimeout(() => {
            killTimer = null;
            if (!req.destroyed) req.destroy();
          }, 0);
          killTimer.unref?.();
          return;
        }
        parts.push(buf);
      });
      res.on("end", () => {
        cancelKill();
        finish(() => {
          const bytes = new Uint8Array(size);
          let at = 0;
          for (const part of parts) {
            bytes.set(part, at);
            at += part.length;
          }
          let said: unknown;
          try {
            said = JSON.parse(new TextDecoder().decode(bytes));
          } catch {
            return resolve(0);
          }
          const udp = said !== null && typeof said === "object" ? (said as { udp?: unknown }).udp : undefined;
          resolve(typeof udp === "number" && Number.isInteger(udp) && udp >= LANE_PORT_MIN && udp <= 65535 ? udp : 0);
        });
      });
      res.on("error", (err) => {
        cancelKill();
        finish(() => reject(err));
      });
      res.on("close", () => {
        cancelKill();
        finish(() => resolve(0));
      });
    });
    const timer = setTimeout(() => {
      const err = new Error("status request timed out");
      req.destroy(err);
      finish(() => reject(err));
    }, STATUS_WAIT_MS);
    req.on("error", (err) => finish(() => reject(err)));
    req.end();
  });
}
