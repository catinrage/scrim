/**
 * The server's console as its clients reach it (net/protocol.ts `console`; server/dedicated.ts): a client's line is
 * kept until the match's turn is over (`push`: it may restart the match, or close it), then judged — its operator's
 * runs as the terminal's, a guest's as a guest's, and one with an rcon word as the operator's when that word is the
 * admin token (server/admin/rcon.ts: a few wrong ones a minute an address) — run, and answered to that client alone.
 * An operator's line goes in the log (a secret's value left out); an rcon word never does, nor is it said back.
 */
import type { ConsoleLine, ConsoleRequest } from "../../src/net/protocol";
import type { MatchServer } from "../../src/server/match-server";
import type { SeatView } from "../../src/server/seat";
import { oneLine } from "../log-line";
import { loggable, runLine } from "./console";
import type { AdminHost, Caller } from "./host";
import { RconGuard } from "./rcon";

/** The most lines a client's console line is answered with. */
const PRINTED_MOST = 400;

export class RemoteConsole {
  private readonly lines: { readonly match: MatchServer; readonly seat: SeatView; readonly request: ConsoleRequest }[] = [];
  private readonly rcon: RconGuard;

  /** `now`: the host's clock, ms (what the rcon guard counts a minute by). */
  constructor(now: () => number) {
    this.rcon = new RconGuard(now);
  }

  /** Client `seat` of `match` sent a line: run at the next `run`. */
  push(match: MatchServer, seat: SeatView, request: ConsoleRequest): void {
    this.lines.push({ match, seat, request });
  }

  /** Run every line kept (between two ticks): each judged, run on `host`, and answered — none of a match that is no longer `host`'s. */
  run(host: AdminHost): void {
    for (const { match, seat, request } of this.lines.splice(0)) {
      if (match !== host.match || match.ended) continue;
      const caller = this.callerOf(host, seat, request);
      const out: ConsoleLine[] = [];
      if ("refused" in caller) out.push({ kind: "error", text: caller.refused });
      else {
        if (caller.operator) host.log(`console (${caller.who}): ${oneLine(loggable(request.line), 200)}`);
        runLine(host, request.line, caller, (l) => void (out.length < PRINTED_MOST && out.push(l)));
      }
      match.print(seat, request.seq, out);
    }
    if (host.match.dirty) host.match.sync();
  }

  /** Who runs client `seat`'s line: its operator, a guest — or, with an rcon word, the operator when that is the admin token. */
  private callerOf(host: AdminHost, seat: SeatView, request: ConsoleRequest): Caller | { readonly refused: string } {
    const name = `"${oneLine(seat.name ?? "", 40)}" (client ${seat.id})`;
    if (request.rcon === undefined) return { who: name, operator: seat.operator, seat };
    const address = host.addressOf(seat);
    const verdict = this.rcon.judge(address, request.rcon, host.config.adminToken);
    if (verdict.ok) return { who: `rcon from ${address}, ${name}`, operator: true, seat };
    host.log(`rcon from ${address}, ${name}: ${verdict.why === "off" ? "no admin token is set" : verdict.why === "locked" ? "refused (too many wrong passwords)" : "a wrong password"}`);
    if (verdict.why === "off") return { refused: "rcon: this server has no admin token, so no rcon." };
    if (verdict.why === "locked") return { refused: `rcon: too many wrong passwords from here — refused for ${verdict.seconds} s.` };
    return { refused: `rcon: wrong password (${verdict.left} more ${verdict.left === 1 ? "try" : "tries"} this minute).` };
  }
}
