/**
 * A dedicated server with no sockets, for the tests of its console (server/admin/; not a test file itself): its log,
 * its terminal's lines and what they printed, and clients over loopback links that say hello, are ready, and send it
 * console lines — each answered once the server's next `advance` has run them.
 */
import { configOf } from "../server/config";
import { printed } from "../server/admin";
import { Dedicated, type DedicatedOptions } from "../server/dedicated";
import type { Closing } from "../src/net/link";
import { loopback } from "../src/net/loopback";
import { PROTOCOL, type ClientMessage, type ConsoleLine, type JoinMessage, type RefusedMessage, type ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { contentHash } from "../src/sim/content";
import { TICK_DT } from "../src/sim/types";

export interface TestClient {
  /** Everything the server sent it, in order. */
  readonly inbox: (ServerMessage | RefusedMessage)[];
  /** How its link closed (null: open). */
  readonly closed: () => Closing | null;
  /** Send a console line (`rcon`: with that word) and answer what came back, once the server ran it. */
  console(line: string, rcon?: string): ConsoleLine[];
  /** What the server said to everyone, as this client heard it. */
  said(): string[];
  send(message: ClientMessage): void;
}

export interface ConsoleServer {
  readonly dedicated: Dedicated;
  readonly log: string[];
  /** Run a line at the server's terminal: what it printed, as the log prints it. */
  run(line: string): string[];
  /** A client that says hello as `name` (with `token`, `password`), and — `ready` — says it is ready. */
  join(name: string, o?: { readonly token?: string; readonly password?: string; readonly ready?: boolean; readonly side?: number; readonly from?: string }): TestClient;
  /** Real seconds pass for the server (a tick's at a time). */
  pass(seconds: number): void;
  /** The server's clock goes on `ms`, and nothing else happens. */
  tick(ms: number): void;
}

export function consoleServer(config: Readonly<Record<string, unknown>> = {}, o: Partial<DedicatedOptions> = {}): ConsoleServer {
  const made = configOf({ port: 0, logEvery: 0, seed: 7, bots: "2v2", adminToken: "sesame", ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  // (The server's clock, ms: a console line comes a moment after the one before — a client's budget is a few a second.)
  let clock = 0;
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), now: () => clock, ...o });
  let seq = 0;
  return {
    dedicated,
    log,
    run(line) {
      const out: string[] = [];
      dedicated.run(line, (l) => void out.push(printed(l)));
      return out;
    },
    join(name, j = {}) {
      const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>();
      const inbox: (ServerMessage | RefusedMessage)[] = [];
      let closed: Closing | null = null;
      link.client.receive((m) => void inbox.push(m));
      link.client.onClose((why) => void (closed = why));
      dedicated.open(link.server as DoorEnd, j.from ?? "127.0.0.1", j.from ?? "127.0.0.1");
      link.client.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name, ...(j.token ? { token: j.token } : {}), ...(j.password !== undefined ? { password: j.password } : {}) });
      if (j.ready !== false) link.client.send({ t: "ready", ...(j.side !== undefined ? { side: j.side } : {}) });
      const send = (m: ClientMessage): void => link.client.send(m);
      return {
        inbox,
        closed: () => closed,
        send,
        console(line, rcon) {
          clock += 300;
          const mine = ++seq;
          send({ t: "console", seq: mine, line, ...(rcon !== undefined ? { rcon } : {}) });
          dedicated.advance(0);
          const answer = inbox.find((m) => m.t === "console" && m.seq === mine);
          if (!answer || answer.t !== "console") throw new Error(`No answer to "${line}"`);
          return [...answer.lines];
        },
        said: () => inbox.flatMap((m) => (m.t === "say" ? [m.text] : [])),
      };
    },
    pass(seconds) {
      for (let t = 0; t < seconds - 1e-9; t += TICK_DT) {
        clock += TICK_DT * 1000;
        dedicated.advance(TICK_DT);
      }
    },
    tick(ms) {
      clock += ms;
    },
  };
}

/** The text of a console's lines, each as the log prints it. */
export const texts = (lines: readonly ConsoleLine[]): string[] => lines.map(printed);
