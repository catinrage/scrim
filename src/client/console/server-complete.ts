/**
 * The completion of a line the server reads (client/console/complete.ts): what a word after one of the server's
 * commands may be — its map, its mode, a side, a player, a name of the server's — and what one of its switches may be
 * set to; and the whole of a line after `rcon`, which is the server's line as its operator types it (its names, then
 * their arguments), whatever this client may run itself. The server judges every line: this only offers.
 */
import { MAPS } from "../../maps";
import { BOT_DIFFICULTIES } from "../../sim/content";
import { rosterOf } from "../../sim/interest/roster";
import { TEST_PREFIX } from "../../sim/registry";
import { teamDef } from "../../sim/teams/teams";
import { adminUsage, lookup, type AdminArg, type AdminNamed } from "../../server/admin/defs";
import { ARG_KINDS, type ArgScope, type Candidate } from "./args";
import { wordAtCaret } from "./parse";
import { serverCandidates, type ServerOffer } from "./server-lines";
import type { Standing } from "./env";

const NONE: readonly Candidate[] = [];
const SWITCH: readonly Candidate[] = [
  { value: "1", hint: "on", help: "" },
  { value: "0", hint: "off", help: "" },
];

/** What argument `arg` of a server's command may be, where the player stands. */
function argOffer(arg: AdminArg, scope: ArgScope, as: ServerOffer): readonly Candidate[] {
  const st = scope.standing.match?.sim.state;
  switch (arg.type) {
    // (Any map: a change of map may name another mode too — the server says when one is not played on it.)
    case "map":
      return MAPS.filter((m) => !m.id.startsWith(TEST_PREFIX)).map((m) => ({ value: m.id, hint: m.name, help: "" }));
    case "mode":
      return ARG_KINDS.mode!.offer!(scope, { name: arg.name, type: "mode" });
    case "side":
      return st ? st.teams.map((_, t) => ({ value: teamDef(st, t).id, hint: teamDef(st, t).name, help: "" })) : NONE;
    case "who":
      return st ? rosterOf(st).map((r) => ({ value: r.name, hint: teamDef(st, r.team).name, help: r.isBot ? "A bot." : "" })) : NONE;
    case "name":
      return serverCandidates(scope.standing, as);
    default:
      return NONE;
  }
}

/** What a word after the server's `named` may be: its argument's (`index` 1 the first), or what its variable may be set to. */
export function serverArgOffer(named: AdminNamed, index: number, scope: ArgScope, as: ServerOffer = {}): readonly Candidate[] {
  if (named.command) {
    const args = named.command.args;
    const arg = args[index - 1] ?? (args.at(-1)?.rest ? args.at(-1) : undefined);
    return arg ? argOffer(arg, scope, as) : NONE;
  }
  if (index !== 1) return NONE;
  const v = named.variable;
  if (v.takes === "on or off") return SWITCH;
  if (v.id === "bot.difficulty") return BOT_DIFFICULTIES.all.filter((d) => !d.id.startsWith(TEST_PREFIX)).map((d) => ({ value: d.id, hint: d.name, help: "" }));
  return NONE;
}

/** What the caret's word of `line` — a line the server reads as its operator's (`rcon`'s) — may be, and what the line is about. */
export function rconWords(line: string, caret: number, scope: ArgScope): { readonly at: ReturnType<typeof wordAtCaret>; readonly pool: readonly Candidate[]; readonly usage: string; readonly help: string } {
  const at = wordAtCaret(line, caret);
  const as: ServerOffer = { operator: true, all: true };
  if (at.index === 0) return { at, pool: serverCandidates(scope.standing, as), usage: "", help: "" };
  const named = lookup(at.before[0]?.text ?? "");
  if (!named) return { at, pool: NONE, usage: "", help: "" };
  const usage = named.command ? adminUsage(named.command) : (named.alias?.name ?? named.variable.id);
  const help = named.command ? named.command.help : named.variable.help;
  return { at, pool: serverArgOffer(named, at.index, scope, as), usage, help };
}

/** Is a line that begins with `name` sent to the server as `rcon` sends it, where the player stands? */
export const isRcon = (name: string, s: Standing): boolean => name === "rcon" && s.remote && s.match !== null;
