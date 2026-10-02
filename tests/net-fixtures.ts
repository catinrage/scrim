/**
 * Real sockets on this machine, for the tests of the WebSocket link and of a
 * server behind it (not a test file itself): a host on a port of the
 * system's choosing, and the way to wait for what a socket brings — a later
 * turn of the event loop, never a fixed sleep.
 */
import { listenWs, type Peer, type WsHost, type WsHostOptions, type WsServerEnd } from "../server/ws-host";
import { DEFAULT_ORIGINS } from "../src/server/door";

/** Wait until `done()` holds (asked every turn of the event loop); throws, saying `what`, after `ms`. */
export async function until(done: () => boolean, what = "what was waited for", ms = 5000): Promise<void> {
  const t0 = performance.now();
  while (!done()) {
    if (performance.now() - t0 > ms) throw new Error(`Timed out after ${ms} ms waiting for ${what}`);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

/** A few turns of the event loop: what is on its way between two sockets of this process has arrived. */
export async function settle(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

export interface TestHost {
  readonly host: WsHost;
  readonly url: string;
  /** Every link that opened, in order, with where it came from. */
  readonly links: { readonly end: WsServerEnd; readonly peer: Peer }[];
}

const hosts: WsHost[] = [];

/** A host on a free port of this machine; `onLink` hears each link as well as `links` keeps it. */
export function testHost(o: Partial<WsHostOptions> = {}): TestHost {
  const links: TestHost["links"] = [];
  const host = listenWs({
    port: 0,
    hostname: "127.0.0.1",
    origins: DEFAULT_ORIGINS,
    ...o,
    onLink: (end, peer) => {
      links.push({ end, peer });
      o.onLink?.(end, peer);
    },
  });
  hosts.push(host);
  return { host, url: `ws://127.0.0.1:${host.port}`, links };
}

/** Stop every host a test made (a test file's `afterEach`). */
export function stopHosts(): void {
  for (const host of hosts.splice(0)) host.stop();
}
