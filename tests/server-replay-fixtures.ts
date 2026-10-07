/**
 * A dedicated server whose matches are short and whose folder of replays is in memory, and a player who plays in it
 * (not a test file itself): tests/replays-server.test.ts, tests/replays-v8.test.ts.
 */
import { consoleServer, type TestClient } from "./server-console-fixtures";
import type { DedicatedOptions } from "../server/dedicated";
import type { ReplayDisk } from "../server/replays";

/** A server's dice as a test has them: numbers no client could foresee, the same every run. */
export function serverDice(seed = 99): () => number {
  let x = seed >>> 0;
  return () => (x = (Math.imul(x, 1103515245) + 12345) >>> 0);
}
import { idleCommand, type Command } from "../src/sim/command";
import { TICK_DT } from "../src/sim/types";

/** A folder of replays in memory: what a server writes and removes, as the disk would hold it. */
export class MemoryDisk implements ReplayDisk {
  readonly files = new Map<string, Uint8Array>();
  names(): string[] {
    return [...this.files.keys()];
  }
  head(name: string, most: number): Uint8Array | null {
    return this.files.get(name)?.slice(0, most) ?? null;
  }
  size(name: string): number | null {
    return this.files.get(name)?.length ?? null;
  }
  async read(name: string): Promise<Uint8Array | null> {
    return this.files.get(name)?.slice() ?? null;
  }
  async write(name: string, bytes: Uint8Array): Promise<boolean> {
    this.files.set(name, bytes.slice());
    return true;
  }
  remove(name: string): boolean {
    return this.files.delete(name);
  }
}

/** A clock of dates that moves a minute a call: every sitting's file has a name of its own. */
function minutes(): () => Date {
  let n = 0;
  return () => new Date(Date.UTC(2026, 9, 7, 20, n++, 0));
}

/** The soldier the server says `client` is (its first state that names one). */
export function youOf(client: TestClient): number {
  const said = client.inbox.find((m) => m.t === "state" && m.you !== undefined);
  if (!said || said.t !== "state") throw new Error("the server never said who the client is");
  return said.you!;
}

/** A player who runs, turns and fires, by the tick — and says how old its picture was (lag compensation's rewind). */
export function playerCommand(step: number): Command {
  return { ...idleCommand(Math.atan2(Math.sin(step * 0.02), Math.cos(step * 0.015))), moveX: Math.cos(step * 0.011) > 0 ? 1 : -1, moveY: step % 180 < 90 ? 0 : 0.7, buttons: step % 50 < 12 ? 1 : 0 };
}

/** A server whose matches are short (`seconds` of Team Deathmatch), its folder in memory. */
export function shortServer(seconds = 6, config: Record<string, unknown> = {}, options: Partial<DedicatedOptions> = {}) {
  const disk = new MemoryDisk();
  const server = consoleServer({ mode: "tdm", map: "dust-yard", bots: "2v2", minutes: seconds / 60, ...config }, { replayDisk: () => disk, date: minutes(), ...options });
  return { ...server, disk };
}

/** Real seconds pass while `client` drives its soldier: its commands stamped for each tick the server makes next. */
export function play(server: ReturnType<typeof shortServer>, client: TestClient, seconds: number): void {
  const me = youOf(client);
  const match = server.dedicated.match;
  for (let t = 0; t < seconds - 1e-9; t += TICK_DT) {
    const tick = match.steps + 1;
    client.send({ t: "cmd", tick, commands: [[me, playerCommand(tick)]], seen: tick - 3 });
    server.tick(TICK_DT * 1000);
    server.dedicated.advance(TICK_DT);
  }
}


/** Wait (a millisecond a turn, `most` of them) until `done()` holds: a file made on the way (gzipped) is on its way to its client. */
export async function until(done: () => boolean, what: string, most = 2000): Promise<void> {
  for (let i = 0; i < most && !done(); i++) await Bun.sleep(1);
  if (!done()) throw new Error(`Never came: ${what}`);
}

/** A replay file is on its way to one of the server's clients (its making — a gzip — done). */
export const queued = (server: ReturnType<typeof shortServer>): boolean => server.dedicated.match.joined.some((s) => server.dedicated.match.files.to(s));
