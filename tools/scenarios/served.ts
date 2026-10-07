/**
 * A real server for a scenario (not a scenario itself): what `bun run server` makes — server/dedicated.ts behind
 * server/ws-host.ts, on its own 64 Hz loop — in the harness's own process, on a free port of this machine, with what
 * it logged kept. The page joins it as a player would (`?join=…`, the menu's Join a server), and a headless client
 * (tools/net-client.ts) is the other player.
 */
import { configOf } from "../../server/config";
import { Dedicated } from "../../server/dedicated";
import { startLoop } from "../../server/loop";
import { listenWs, type WsHost } from "../../server/ws-host";
import type { DoorEnd } from "../../src/server/door";

export interface Served {
  readonly dedicated: Dedicated;
  readonly host: WsHost;
  readonly address: string;
  readonly log: string[];
  stop(): void;
}

/**
 * A server as `bun run server` makes one, on a free port, on its own clock. `clocked`: it has the machine's clock and
 * timers, as the real process does (it times its clients' round trips by them: src/server/latency.ts).
 */
export function serve(config: Readonly<Record<string, unknown>>, clocked = false): Served {
  const made = configOf({ port: 0, host: "127.0.0.1", logEvery: 0, ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, {
    log: (line) => void log.push(line),
    seed: 11,
    ...(clocked
      ? {
          now: () => performance.now(),
          later: (fn: () => void, ms: number) => {
            const timer = setTimeout(fn, ms);
            return () => clearTimeout(timer);
          },
        }
      : {}),
  });
  const host = listenWs({ port: 0, hostname: "127.0.0.1", origins: made.config.origins, onLink: (end, peer) => dedicated.open(end as unknown as DoorEnd, peer.address) });
  dedicated.listening = { port: host.port, udp: null };
  const loop = startLoop({ advance: (seconds) => void dedicated.advance(seconds) });
  return {
    dedicated,
    host,
    address: `localhost:${host.port}`,
    log,
    stop() {
      loop.stop();
      host.stop();
    },
  };
}
