/**
 * A headless client's datagram socket (net/lane.ts `DatagramSocket`): `Bun.udpSocket`, connected to the server it
 * joined — what the desktop app's main process is to its page (desktop/lane.ts). For the tests of the lane over real
 * sockets and for tools/net-client.ts.
 *
 * The socket is made once the lane's offer names the server's port (`open`); what is sent before the system has made
 * it waits, a few datagrams at most (the first probe).
 */
import type { DatagramSocket } from "../src/net/lane";

/** Datagrams kept until the socket is there. */
const WAITING_MOST = 16;

export interface UdpClientSocket extends DatagramSocket {
  /** The socket is there (the system made it). */
  readonly ready: boolean;
  /** Datagrams sent and taken so far. */
  readonly sent: number;
  readonly taken: number;
  /** Let go of the socket and make another to the same server: its datagrams come from another port from now on (a client that roams). */
  roam(): void;
}

/** A datagram socket to the server at `host` (an IP address: nothing is looked up). */
export function udpSocket(host: string): UdpClientSocket {
  let socket: Awaited<ReturnType<typeof Bun.udpSocket>> | null = null;
  let handler: ((bytes: Uint8Array) => void) | null = null;
  let closed = false;
  let port = 0;
  let made = 0;
  const waiting: Uint8Array[] = [];
  const counts = { sent: 0, taken: 0 };
  const make = (): void => {
    const mine = ++made;
    void Bun.udpSocket({
      connect: { hostname: host, port },
      socket: {
        data(_socket, bytes) {
          if (mine !== made || closed) return;
          counts.taken++;
          handler?.(bytes);
        },
        // (The server is gone, or the way to it: a datagram lost. The lane hears nothing and falls back.)
        error() {},
      },
    }).then((s) => {
      // (Closed, or another was asked for, while the system made this one.)
      if (closed || mine !== made) return s.close();
      socket = s;
      for (const bytes of waiting.splice(0)) s.send(bytes);
    });
  };
  return {
    get ready() {
      return socket !== null;
    },
    get sent() {
      return counts.sent;
    },
    get taken() {
      return counts.taken;
    },
    open(to) {
      if (closed || port !== 0) return;
      port = to;
      make();
    },
    send(bytes) {
      if (closed) return;
      counts.sent++;
      if (!socket) {
        if (waiting.length < WAITING_MOST) waiting.push(bytes.slice());
        return;
      }
      // (What the system will not take is a datagram lost.)
      try {
        socket.send(bytes);
      } catch {
        // lost
      }
    },
    receive(h) {
      handler = h;
    },
    close() {
      closed = true;
      socket?.close();
      socket = null;
    },
    roam() {
      if (closed || port === 0) return;
      socket?.close();
      socket = null;
      make();
    },
  };
}
