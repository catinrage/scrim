/**
 * The server's console as a client reaches it (docs/plan M9; server/admin/, net/protocol.ts): a line sent to the
 * server (`ConsoleRequest`) and the lines it printed for it, heard when they come back (`ConsoleMessage`); what the
 * server said to everyone (`SayMessage`: the HUD's feed prints it, client/console the scrollback); and what it last
 * said of itself (`InfoMessage`: its name, whether its cheats are on). The replica driver of a match on a server makes
 * one (client/replica-driver.ts) and hands it what arrives; nothing of it is the sim's.
 *
 * The server judges every line: what this client may run is its word, not this one's (a guest is told in words).
 */
import { CONSOLE_LINE_MOST, type ConsoleLine, type ConsoleMessage, type ConsoleRequest, type InfoMessage, type SayMessage, type ServerInfo } from "../../net/protocol";

/** What the server said to everyone, kept (the newest last); a line the HUD has not shown yet is told by `saidCount`. */
export const SAID_KEPT = 16;
/** Lines whose answer is awaited at most: a server that never answers holds no more than this many hearers. */
const AWAITED_MOST = 32;

/** What hears the lines a server's console printed for a line. */
export type ConsoleHearer = (lines: readonly ConsoleLine[]) => void;

export class ServerConsole {
  private seq = 0;
  private readonly hearers = new Map<number, ConsoleHearer>();
  /** What the server said to everyone, the newest last (at most `SAID_KEPT`). */
  readonly said: string[] = [];
  /** How many things it has said in all (whoever shows them shows those past the count it last saw). */
  saidCount = 0;

  constructor(
    private readonly send: (message: ConsoleRequest) => void,
    /** What the server said of itself: in its hello, and since (null: nothing — a match stepped in this page). */
    public info: ServerInfo | null = null,
  ) {}

  /** Are the sandbox's tools everyone's on this server (`sv.cheats`)? */
  get cheats(): boolean {
    return this.info?.cheats === true;
  }

  /** Run `line` on the server — as this client may, or with `rcon`, as whoever has that word — and hear what it printed. */
  run(line: string, hear: ConsoleHearer, rcon?: string): void {
    const seq = ++this.seq;
    this.hearers.set(seq, hear);
    // (A server that never answers keeps no more than a few: the oldest is given up.)
    for (const key of this.hearers.keys()) {
      if (this.hearers.size <= AWAITED_MOST) break;
      this.hearers.delete(key);
    }
    this.send({ t: "console", seq, line: line.slice(0, CONSOLE_LINE_MOST), ...(rcon !== undefined ? { rcon } : {}) });
  }

  /** What the server sent of its console: a line's output, a word to everyone, what it says of itself. */
  take(message: ConsoleMessage | SayMessage | InfoMessage): void {
    if (message.t === "server") {
      this.info = message.server;
      return;
    }
    if (message.t === "say") {
      this.said.push(String(message.text));
      if (this.said.length > SAID_KEPT) this.said.shift();
      this.saidCount++;
      return;
    }
    const hear = this.hearers.get(message.seq);
    if (!hear) return;
    this.hearers.delete(message.seq);
    hear(Array.isArray(message.lines) ? message.lines : []);
  }

  /** What was said since `seen` things had been (oldest first): what the HUD has not shown yet. */
  since(seen: number): readonly string[] {
    const fresh = Math.min(this.said.length, Math.max(0, this.saidCount - seen));
    return fresh === 0 ? [] : this.said.slice(this.said.length - fresh);
  }
}
