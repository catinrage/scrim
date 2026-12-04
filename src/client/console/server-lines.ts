/**
 * The server's console, from the page's (docs/plan M9; src/server/admin/defs.ts: the server's registry). On a match
 * whose server is elsewhere, a line whose first word is one of the server's commands or variables — `status`, `kick`,
 * `mp.friendly_fire`, `sv_cheats`, `map` — goes to the server as it was typed (client/net/server-console.ts), and what
 * it printed comes back into the scrollback: the server runs it as this client may (its operator, as a CS listen
 * server's host does; a guest, `status` and `help`), and says so when it may not. `rcon` sends a line with the
 * password `rcon_password` was given.
 *
 * The page's own commands come first — `help`, `find`, `clear`, `bind`, `quit`, `connect` … — but those that are the
 * match's server's to do (`map`: `local`), which go to it. In a match of the page's own the server's names are none:
 * said so in words. `help`, `find` and the completion list the server's where they are reached.
 */
import { ADMIN_COMMANDS, ADMIN_GROUPS, adminUsage, adminVariables, lookup, namesOf, shippedAdmin, type AdminNamed } from "../../server/admin/defs";
import { offered as ruleOffered, ruleById } from "../../sim/match-rules";
import type { Candidate } from "./args";
import { COMMANDS } from "./defs";
import type { Standing } from "./env";

/** What the server's console calls the commands it lets anyone run. */
const ANYONE = "anyone";

/** Does variable `v` of the server's mean something in the match `s` stands in (a rule its mode offers; any other)? */
const fits = (v: { readonly rule?: string }, s: Standing): boolean => {
  if (v.rule === undefined) return true;
  const def = ruleById(v.rule);
  return def !== undefined && s.match !== null && ruleOffered(def, s.match.sim.state.mode.id);
};

/** The server's command or variable `name` names, as the page reaches it (null: none, or the page's own wins). */
export function serverNamed(name: string, _s: Standing): AdminNamed | null {
  const own = COMMANDS.find(name.toLowerCase());
  if (own && own.local !== true) return null;
  return lookup(name);
}

/** Does a line whose first word is `name` go to the match's server (see the header)? */
export const goesToServer = (name: string, s: Standing): boolean => s.remote && s.match !== null && serverNamed(name, s) !== null;

/** Why the server's `name` cannot be run from here — this match is the page's own. */
export const noServer = (name: string): string => `${name} is a server's: this match is not on one (the server's console is reached on a server — connect <address>).`;

/** Whom the server's names are offered for: `operator` — as its operator (rcon's line); `all` — every one, those the page's own commands take too (a line that all goes to the server). */
export interface ServerOffer {
  readonly operator?: boolean;
  readonly all?: boolean;
}

/** The server's names the completion offers where they are reached: what the player may run, and — its operator — the variables. */
export function serverCandidates(s: Standing, as: ServerOffer = {}): Candidate[] {
  if (!s.remote || !s.match) return [];
  const operator = s.operator || as.operator === true;
  const out: Candidate[] = [];
  for (const d of ADMIN_COMMANDS.all) {
    if (!shippedAdmin(d) || (!operator && d.may !== ANYONE)) continue;
    if (!as.all && COMMANDS.find(d.id) && COMMANDS.find(d.id)?.local !== true) continue;
    out.push({ value: d.id, hint: adminUsage(d).slice(d.id.length).trim(), help: d.help });
    // (A CS2 spelling is offered too: a CS player's habit finds it.)
    for (const alias of d.aliases ?? []) if (as.all || !COMMANDS.find(alias)) out.push({ value: alias, hint: `= ${d.id}`, help: d.help });
  }
  if (!operator) return out;
  for (const v of adminVariables()) {
    if (!shippedAdmin(v) || !fits(v, s)) continue;
    out.push({ value: v.id, hint: v.takes, help: v.help });
    for (const alias of v.aliases ?? []) out.push({ value: alias.name, hint: `= ${v.id}`, help: v.help });
  }
  return out;
}

/** The server's commands as `help` lists them on a server: what the player may run there, group by group. */
export function serverHelp(s: Standing): { readonly head: string; readonly rows: readonly (readonly [string, string])[] }[] {
  if (!s.remote || !s.match) return [];
  const out: { head: string; rows: [string, string][] }[] = [];
  for (const group of ADMIN_GROUPS) {
    const rows = ADMIN_COMMANDS.all.filter((d) => d.group === group.id && shippedAdmin(d) && (s.operator || d.may === ANYONE)).map((d): [string, string] => [adminUsage(d), d.help]);
    if (rows.length > 0) out.push({ head: `Server · ${group.title}`, rows });
  }
  return out;
}

/** The server's commands and variables that mention `needle` (lower case), for `find` on a server. */
export function serverFound(needle: string, s: Standing): [string, string][] {
  if (!s.remote || !s.match) return [];
  const lines: [string, string][] = [];
  for (const d of ADMIN_COMMANDS.all) if (shippedAdmin(d) && (s.operator || d.may === ANYONE) && `${namesOf(d).join(" ")} ${d.help}`.toLowerCase().includes(needle)) lines.push([adminUsage(d), `${d.help}  ·  the server's`]);
  if (s.operator) for (const v of adminVariables()) if (shippedAdmin(v) && fits(v, s) && `${namesOf(v).join(" ")} ${v.help}`.toLowerCase().includes(needle)) lines.push([namesOf(v).join(", "), `${v.help}  ·  the server's`]);
  return lines;
}

/** The usage and help of the server's `name` (the line under the input), or null. */
export function serverUsage(name: string, s: Standing): { readonly usage: string; readonly help: string } | null {
  if (!s.remote || !s.match) return null;
  const named = serverNamed(name, s);
  if (named?.command) return { usage: adminUsage(named.command), help: named.command.help };
  if (named?.variable) return { usage: named.alias?.name ?? named.variable.id, help: named.variable.help };
  return null;
}
