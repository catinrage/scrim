/**
 * The wire and the steps in any engine (not a test file itself): bot matches behind a server that sends each player
 * what it may know, at precision; every message packed as on a socket (net/wire), every client's copy kept up by the
 * patches and by the steps it takes itself (net/delta-steps.ts). What went down and up each link as bytes, and what
 * each copy holds at the end, folded into digests. tests/net-wire-engines.test.ts bundles this for Node
 * (`bun build --target=node`) and runs it under V8 and under Bun: the two must print the same — the same bytes for
 * the same match, the same bits in every copy.
 *
 * Under V8 it also asks the engine whether the records a client keeps are ordinary objects or dictionaries
 * (net/fast.ts: a soldier read as a dictionary costs every client system a look-up a field): what the wire's reader
 * made and the patches then wrote into, and what a shadow hands a client in the page.
 *
 *   node --allow-natives-syntax wire-engine-runner.mjs
 */
import { applyPatch, plainOf, shadowOf } from "../src/net/delta";
import { ticksBetween } from "../src/net/delta-plan";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { statePlan, stepsPlan } from "../src/net/state-plan";
import { dictionary, newSession, pack, unpack } from "../src/net/wire";
import { hashValue } from "../src/sim/hash";
import { MATCHES, play } from "./wire-matches";

export interface ClientReport {
  /** The soldier it plays (-1: it watches). */
  readonly soldier: number;
  /** Every byte sent down its link, in order: how many, and folded (FNV-1a). */
  readonly bytes: number;
  readonly down: string;
  /** Its copy of the state at the end, and what the server holds that it has: the canonical hash of each. */
  readonly copy: string;
  readonly held: string;
  /** The soldiers and things of its copy that the engine keeps as dictionaries (null: this engine does not say). */
  readonly slow: number | null;
}

export interface MatchReport {
  readonly name: string;
  readonly ticks: number;
  /** Every byte sent up, by every client, folded. */
  readonly up: string;
  readonly clients: readonly ClientReport[];
  /** The same count for the server's state as a shadow hands it to a client in its own page (no bytes between them). */
  readonly slow: number | null;
}

export interface WireReport {
  /** The dictionary's hash: what a handshake compares. */
  readonly dictionary: string;
  readonly matches: readonly MatchReport[];
}

const hex = (h: number): string => (h >>> 0).toString(16).padStart(8, "0");

/** V8's own word on an object (with `--allow-natives-syntax`); null in any other engine. */
const isFast: ((o: object) => boolean) | null = (() => {
  try {
    return new Function("o", "return %HasFastProperties(o)") as (o: object) => boolean;
  } catch {
    return null;
  }
})();

/** How many of a state's soldiers and things the engine keeps as dictionaries. */
function slowIn(state: unknown): number | null {
  if (!isFast) return null;
  const { soldiers, entities } = state as { soldiers: object[]; entities: object[] };
  return [...soldiers, ...entities].filter((record) => !isFast(record)).length;
}

/** FNV-1a over bytes. */
class Fold {
  private h = 0x811c9dc5;
  count = 0;
  add(bytes: Uint8Array): void {
    let h = this.h;
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i]!, 0x01000193);
    this.h = h;
    this.count += bytes.length;
  }
  get hex(): string {
    return hex(this.h);
  }
}

/** Seconds of each match played (a few: every mode's own things have happened by then). */
const SECONDS = 5;

function run(match: (typeof MATCHES)[number]): MatchReport {
  const downs: Fold[] = [];
  const sessions: ReturnType<typeof newSession>[] = [];
  const copies: (object | null)[] = [];
  const up = new Fold();
  const played = play(match.recipe, {
    server: { known: true, precise: true },
    talk: true,
    ...(match.drive ? { drive: match.drive } : {}),
    onDown: (seat, message: ServerMessage) => {
      // As a socket would carry it: packed against what this link has carried, and read again from the bytes.
      const bytes = pack(message, (sessions[seat] ??= newSession()));
      (downs[seat] ??= new Fold()).add(bytes);
      const read = unpack<ServerMessage>(bytes, undefined, (sessions[seat + 1000] ??= newSession()));
      if (read.bad !== undefined) throw new Error(`A message of the server's own is bad to its client: ${read.bad}`);
      const m = read.message;
      if (m.t === "hello") copies[seat] = m.snapshot.state;
      else if (m.t === "state") {
        if (m.snapshot) copies[seat] = m.snapshot.state;
        else {
          const copy = copies[seat] as { tick: number };
          applyPatch(copy, m.patch ?? null, stepsPlan(), ticksBetween(copy.tick, m.tick));
        }
      }
    },
    onUp: (_seat, message: ClientMessage) => up.add(pack(message)),
  });
  const ticks = SECONDS * 64;
  played.run(ticks);
  const clients = played.seats.map((seat, i) => ({
    soldier: seat.soldier,
    bytes: downs[i]!.count,
    down: downs[i]!.hex,
    copy: hex(hashValue(copies[i])),
    held: hex(hashValue(played.server.heldBy(seat))),
    slow: slowIn(copies[i]),
  }));
  return { name: match.name, ticks, up: up.hex, clients, slow: slowIn(plainOf(shadowOf(played.server.sim.state, statePlan({ known: true })))) };
}

const report: WireReport = { dictionary: hex(dictionary().hash), matches: MATCHES.map(run) };
process.stdout.write(JSON.stringify(report));
