/**
 * What the app's lane relay needs of the system (desktop/lane.ts `LaneRelayOptions`): a UDP socket connected to one
 * server (`node:dgram`), and the server's own word of its datagram port (a GET of its `/status`: server/main.ts).
 * No Electron: the main process hands both to the relay (desktop/main.ts), and a test runs them against a server on
 * this machine.
 */
import { createSocket } from "node:dgram";
import { isIPv6 } from "node:net";
import type { RelaySocket } from "./lane";

/** How long a server has to say its status (ms), and the most of its answer that is read (bytes: a status is a few hundred). */
const STATUS_WAIT_MS = 4000;
const STATUS_BYTES_MOST = 64 * 1024;

/**
 * A UDP socket connected to `host`:`port` (a name is looked up by the system): what it sends goes there alone, and
 * what it hears — handed to `data`, as bytes of their own — comes from there alone.
 */
export function connectUdp(host: string, port: number, data: (bytes: Uint8Array) => void): Promise<RelaySocket> {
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

/**
 * The datagram port the server whose WebSocket is at `host`:`port` says it has (0: none — it says none, it did not
 * answer, what it said is no status). The request goes to that address and nowhere it is sent on to; its answer is
 * read to a bound.
 */
export async function askUdpPort(host: string, port: number, secure: boolean): Promise<number> {
  const at = isIPv6(host) ? `[${host}]` : host;
  const res = await fetch(`${secure ? "https" : "http"}://${at}:${port}/status`, { signal: AbortSignal.timeout(STATUS_WAIT_MS), redirect: "error", headers: { accept: "application/json" } });
  if (!res.ok || res.body === null) return 0;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > STATUS_BYTES_MOST) {
      void reader.cancel();
      return 0;
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let at2 = 0;
  for (const part of parts) {
    bytes.set(part, at2);
    at2 += part.length;
  }
  let said: unknown;
  try {
    said = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return 0;
  }
  const udp = said !== null && typeof said === "object" ? (said as { udp?: unknown }).udp : undefined;
  return typeof udp === "number" && Number.isInteger(udp) && udp >= 1 && udp <= 65535 ? udp : 0;
}
