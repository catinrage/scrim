/**
 * A server's door (docs/plan M8a "Joining"): what stands between a link that
 * has just opened and a seat in the match (server/match-server.ts). A server
 * elsewhere trusts nothing that knocks:
 *
 * - **From where** (`originAllowed`): a browser says which page opened the
 *   socket (its `Origin`), and only the pages the server's operator named may
 *   — the desktop app's and a local page's by default (`DEFAULT_ORIGINS`).
 *   What is no browser sends none, and is let through: this keeps a stranger's
 *   web page from using a visitor's browser to reach a server, nothing more.
 * - **Who** (`judgeHello`, `knock`): the client's first message must be its
 *   hello (net/protocol.ts `JoinMessage`), in time, speaking this server's
 *   protocol and holding its content; there must be room. Otherwise it is
 *   told why in words its player can read (`RefusedMessage`) and the link is
 *   closed. A hello that carries the server's admin token makes its client
 *   the match's operator; with no token configured nobody is. The operator
 *   is let in whatever the room: guests that fill a server do not keep out
 *   whoever runs it (a game hosted from the app always has its host).
 * - **Kept out** (M9: the server's console): an address its operator banned
 *   (`banned`), and — on a server with a password (`sv.password`) — a hello
 *   that does not carry it. The operator's token lets its client in either way.
 * - **Guesses counted** (`guesses`): a hello that carries a token or a
 *   password that is wrong is one more guess from its address; past a few a
 *   minute (the guard rcon's words go through too: server/admin/rcon.ts) the
 *   address is refused a while — a hello with any word, the right one too.
 * - **Back for its seat** (`JoinMessage.resume`: the word its hello gave it —
 *   server/holding.ts): it passes the door as anyone does — its protocol, its
 *   content, a ban, the password — but for the room: its seat is its place.
 *   Whether the word is anybody's is the match's to say (`admit` answers the
 *   refusal): the door knows no word.
 *
 * Plain TypeScript, no socket and no clock: a link's end in, a verdict out
 * (the tests knock over a loopback); whoever hosts it hands in the timer a
 * hello is waited for with (`later`).
 */
import { cleanClientIntegrityClaim } from "../core/integrity";
import type { LinkEnd } from "../net/link";
import { PROTOCOL, type ClientMessage, type JoinMessage, type RefusalReason, type RefusedMessage, type ServerMessage } from "../net/protocol";
import { CLOSE } from "../net/ws-link";
import { cleanName } from "./seating";

/** The pages that may connect unless the operator says otherwise: the desktop app's own, and a page served on this machine (the dev server). */
export const DEFAULT_ORIGINS: readonly string[] = ["app://scrim", "http://localhost:*", "http://127.0.0.1:*"];

/**
 * May a socket opened by the page at `origin` connect? `allowed`: origins as a browser sends them (`scheme://host`,
 * `scheme://host:port`), `scheme://host:*` for any port of a host, `*` for any page. No origin (null: not a browser)
 * is let through.
 */
export function originAllowed(origin: string | null, allowed: readonly string[]): boolean {
  if (origin === null) return true;
  for (const pattern of allowed) {
    if (pattern === "*" || pattern === origin) return true;
    if (pattern.endsWith(":*")) {
      const host = pattern.slice(0, -2);
      if (origin === host || (origin.startsWith(`${host}:`) && /^\d+$/.test(origin.slice(host.length + 1)))) return true;
    }
  }
  return false;
}

/** How long a client has to say hello (ms). */
export const HELLO_WAIT_MS = 10_000;

export interface DoorOptions {
  /** The content this server's build holds (sim/content `contentHash`). */
  readonly content: number;
  /** The word that makes a client the match's operator; "" or absent: nobody is. */
  readonly adminToken?: string;
  /** Is there room for another client? */
  readonly room: () => boolean;
  /** The server is closing: nobody is let in. */
  readonly closing?: () => boolean;
  /** How long a client has to say hello (ms; default HELLO_WAIT_MS). */
  readonly helloWaitMs?: number;
  /** How a wait is timed (the host's timer): returns the way to call it off. Absent: a client that says nothing is waited for as long as its link is open. */
  readonly later?: (fn: () => void, ms: number) => () => void;
  // appended (M9: the server's console)
  /** The server's password ("" or absent: none): a hello must carry it, but the operator's. */
  readonly password?: () => string;
  /** The address this link came from is banned (`ban`): it is refused, but the operator. */
  readonly banned?: () => boolean;
  /** The guesses of this link's address at the secret words (see the header): seconds it is still refused for, and one more wrong one. */
  readonly guesses?: { locked(): number; wrong(): void };
  // appended (client install integrity check — `sv.pure`)
  /** Require a verified Scrim desktop install on join (`sv.pure`). Operators are exempt. */
  readonly pure?: () => boolean;
  /** Optional 64-char SHA-256 bundle hash required when `sv.pure` is enabled (`sv.pure_hash`). */
  readonly pureHash?: () => string;
}

/** A client let in: its player's name, and whether it runs the match. */
export interface Admitted {
  readonly name: string;
  readonly operator: boolean;
  // appended (M8b: a seat that outlives its link)
  /** It asks for the seat it had: the word it says is its own (as it came: the match judges it). Absent: it asks for a new one. */
  readonly resume?: string;
}

/** What a client is told whose seat was not kept. */
export const NOT_KEPT = "The server did not keep your place in the match: you were away too long, or the match started again.";

export type Verdict = { readonly admitted: Admitted; readonly refused?: undefined } | { readonly refused: RefusedMessage; readonly admitted?: undefined };

const hex = (n: number): string => (n >>> 0).toString(16).toUpperCase().padStart(8, "0");
const refuse = (reason: RefusalReason, message: string): Verdict => ({ refused: { t: "refused", reason, message } });

/** The length every word is compared over (a word is never longer than a console line: net/protocol.ts). */
const WORD_SPAN = 512;

/**
 * Are the two words the same? Compared whole over a fixed length whatever they hold, so the time it takes says
 * nothing of where they differ, nor of how long the secret is.
 */
export function sameWord(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  if (a.length > WORD_SPAN || b.length > WORD_SPAN) diff |= 1;
  for (let i = 0; i < WORD_SPAN; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** Does hello `m` carry a secret word — a token, a password — that is not empty? */
const guessing = (m: Partial<JoinMessage> | null): boolean => !!m && ((typeof m.token === "string" && m.token !== "") || (typeof m.password === "string" && m.password !== ""));

/** What a server makes of a client's first message (see the header). */
export function judgeHello(message: unknown, o: Pick<DoorOptions, "content" | "adminToken" | "room" | "closing" | "password" | "banned" | "pure" | "pureHash">): Verdict {
  const m = message as Partial<JoinMessage> | null;
  if (!m || typeof m !== "object" || m.t !== "hello" || typeof m.protocol !== "number" || !Number.isSafeInteger(m.protocol)) return refuse("hello", "The server did not understand this game: it is not a version it knows.");
  if (o.closing?.()) return refuse("closing", "The server is shutting down.");
  if (m.protocol !== PROTOCOL) {
    const older = m.protocol < PROTOCOL ? "Your game is the older one: update it." : "The server is the older one: it needs an update.";
    return refuse("protocol", `The server and your game are different versions (protocol ${PROTOCOL} there, ${m.protocol} here). ${older}`);
  }
  if (typeof m.content !== "number" || !Number.isFinite(m.content) || m.content !== o.content) {
    return refuse("content", `The server and your game hold different content (${hex(o.content)} there, ${typeof m.content === "number" ? hex(m.content) : "none"} here): one of them is another version.`);
  }
  const token = o.adminToken ?? "";
  const operator = token !== "" && typeof m.token === "string" && sameWord(m.token, token);
  // (The token is judged first: the match's operator comes in whatever the room, the ban or the password.)
  if (!operator && o.banned?.()) return refuse("banned", "You are banned from this server.");
  const password = o.password?.() ?? "";
  if (!operator && password !== "" && !(typeof m.password === "string" && sameWord(m.password, password))) {
    return refuse("password", typeof m.password === "string" && m.password !== "" ? "The password is wrong." : "This server asks for a password.");
  }
  if (!operator && o.pure?.()) {
    const claim = cleanClientIntegrityClaim(m.integrity);
    if (!claim || !claim.verified) {
      return refuse("integrity", "This server requires a verified Scrim desktop install (sv.pure).");
    }
    const wantHash = (o.pureHash?.() ?? "").trim().toLowerCase();
    if (wantHash !== "" && !sameWord(claim.hash, wantHash)) {
      return refuse("integrity", "Your game files do not match this server's verified build (sv.pure).");
    }
  }
  // One that comes back for its seat has its place already: the room is not asked.
  if (m.resume !== undefined) {
    return typeof m.resume === "string" && m.resume.length > 0 && m.resume.length <= 256
      ? { admitted: { name: cleanName(m.name), operator, resume: m.resume } }
      : refuse("resume", NOT_KEPT);
  }
  if (!operator && !o.room()) return refuse("full", "The server is full.");
  return { admitted: { name: cleanName(m.name), operator } };
}

/** Did hello `m` carry a wrong word: a token that did not make its client the operator, a password that was refused? */
function wrongWord(m: Partial<JoinMessage>, verdict: Verdict): boolean {
  // (Another build's hello is judged on nothing else: its words were not tried.)
  if (verdict.refused?.reason === "protocol" || verdict.refused?.reason === "content") return false;
  const token = typeof m.token === "string" && m.token !== "" && verdict.admitted?.operator !== true;
  return token || (typeof m.password === "string" && m.password !== "" && verdict.refused?.reason === "password");
}

/** What a client may say at the door, and what it is answered there. */
export type DoorEnd = LinkEnd<ServerMessage | RefusedMessage, ClientMessage | JoinMessage>;

/**
 * Stand at the door of a link that has just opened: its client's first message is judged (`judgeHello`). Let in,
 * `admit` gets who it is — the link is then the match's (`MatchServer.connect`, which takes over what it receives) —
 * unless it answers a refusal of its own (the seat asked for again was not kept); refused, the client is told why
 * (`refused` hears it too) and the link is closed. One that says nothing in time is closed without a word.
 */
export function knock(end: DoorEnd, o: DoorOptions, admit: (who: Admitted) => RefusedMessage | void, refused: (why: RefusedMessage) => void = () => {}): void {
  let judged = false;
  const cancel =
    o.later?.(() => {
      if (judged || !end.open) return;
      judged = true;
      end.close({ code: CLOSE.Silent, reason: "No hello" });
    }, o.helloWaitMs ?? HELLO_WAIT_MS) ?? ((): void => {});
  end.onClose(cancel);
  end.receive((message) => {
    // (One message is the door's; whatever follows it is the match's, once the client is let in.)
    if (judged) return;
    judged = true;
    cancel();
    const m = (message && typeof message === "object" ? message : null) as Partial<JoinMessage> | null;
    // A locked address learns nothing of any word it sends: it is refused, the right word too.
    const locked = guessing(m) ? (o.guesses?.locked() ?? 0) : 0;
    const verdict = locked > 0 ? refuse("locked", `Too many wrong passwords from here: try again in ${locked} s.`) : judgeHello(message, o);
    if (locked === 0 && m && o.guesses && wrongWord(m, verdict)) o.guesses.wrong();
    const no = verdict.refused ?? admit(verdict.admitted);
    if (!no) return;
    refused(no);
    end.send(no);
    end.close({ code: CLOSE.Refused, reason: no.reason });
  });
}
