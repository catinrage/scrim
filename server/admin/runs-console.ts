/**
 * The console's own commands (server/admin/console.ts): `help` (what whoever asks may run — or one command or
 * variable), `find` (what mentions a word), `cvarlist` (every variable with its value), `echo`, and `exec` (a file of
 * commands beside the server, a line each: `server.cfg` runs as the server starts — server/main.ts).
 */
import { ADMIN_COMMANDS, ADMIN_GROUPS, adminUsage, adminVariables, lookup, namesOf, shippedAdmin, type AdminCommandDef, type AdminVarDef } from "../../src/server/admin/defs";
import { EXEC_DEPTH, EXEC_LINES_MOST, OPERATOR_ONLY, type AdminContext, type AdminRun } from "./console";
import { printVariable, variableValue } from "./variables";

/** Lines `find` prints at most (it says how many more there are). */
const FIND_MAX = 40;
/** A file of commands is named so: letters, digits, dots, dashes — nothing that leaves the server's folder. */
const FILE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/;
/** What Windows takes for a device whatever its folder or extension (CON, NUL, COM1 …): never a file of commands. */
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$|clock\$)(?:\.|$)/i;

/** A command's line in a listing: how it is used, its other names, its help. */
function commandRow(c: AdminContext, def: AdminCommandDef): void {
  const also = def.aliases && def.aliases.length > 0 ? ` (also ${def.aliases.join(", ")})` : "";
  c.row(adminUsage(def), `${def.help}${also}`);
}

/** A variable's line in a listing: its names, its value, what it takes. */
function variableRow(c: AdminContext, def: AdminVarDef): void {
  const also = def.aliases && def.aliases.length > 0 ? ` (also ${def.aliases.map((a) => a.name).join(", ")})` : "";
  c.row(`${def.id}${also}`, `${variableValue(c.host, def)}  ·  ${def.help}`);
}

const help: AdminRun = (c, [name]) => {
  const operator = c.caller.operator;
  if (name !== undefined) {
    const named = lookup(String(name));
    if (!named) return c.fail(`"${name}" is no command and no variable of the server.`);
    if (named.command) {
      commandRow(c, named.command);
      if (named.command.may === "operator" && !operator) c.warn(`${named.command.id}: ${OPERATOR_ONLY}.`);
      return;
    }
    if (!operator) return c.fail(`${named.variable.id}: ${OPERATOR_ONLY}.`);
    return printVariable(c, named.variable, named.alias);
  }
  for (const group of ADMIN_GROUPS) {
    const list = ADMIN_COMMANDS.all.filter((d) => d.group === group.id && shippedAdmin(d) && (operator || d.may === "anyone"));
    if (list.length === 0) continue;
    c.head(group.title);
    for (const d of list) commandRow(c, d);
  }
  if (!operator) return c.say("Everything else on the server is its operator's: whoever runs it, or joined with its admin token (rcon_password, then rcon).");
  c.head("Variables");
  c.say("sv.* (the server's), bot.* (its bots'), mp.* (the match's rules): alone a variable is printed, with a value it is set. CS2's names work too (sv_cheats, mp_roundtime …). cvarlist lists them, find <word> finds them.");
};

const find: AdminRun = (c, [word]) => {
  const needle = String(word).toLowerCase();
  const lines: [string, string][] = [];
  for (const d of ADMIN_COMMANDS.all) if (shippedAdmin(d) && `${namesOf(d).join(" ")} ${d.help}`.toLowerCase().includes(needle)) lines.push([adminUsage(d), d.help]);
  for (const v of adminVariables()) if (shippedAdmin(v) && `${namesOf(v).join(" ")} ${v.help}`.toLowerCase().includes(needle)) lines.push([namesOf(v).join(", "), `${variableValue(c.host, v)}  ·  ${v.help}`]);
  if (lines.length === 0) return c.warn(`Nothing on the server mentions "${word}".`);
  for (const [name, text] of lines.slice(0, FIND_MAX)) c.row(name, text);
  if (lines.length > FIND_MAX) c.say(`… and ${lines.length - FIND_MAX} more: a longer word finds fewer.`);
};

const cvarlist: AdminRun = (c, [start]) => {
  const prefix = start === undefined ? "" : String(start).toLowerCase();
  const list = adminVariables().filter((v) => shippedAdmin(v) && namesOf(v).some((n) => n.startsWith(prefix)));
  for (const v of list) variableRow(c, v);
  c.say(`${list.length} variable${list.length === 1 ? "" : "s"}.`);
};

const echo: AdminRun = (c, [text]) => c.say(text === undefined ? "" : String(text));

/** The lines of a file of commands: each one's own, with what follows `//` (CS's comments) or a leading `#` left out. */
export function commandLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\/\/.*$/, "").trim())
    .filter((l) => l !== "" && !l.startsWith("#"));
}

const exec: AdminRun = (c, [file]) => {
  const given = String(file);
  if (!FILE_NAME.test(given) || given.includes("..") || DEVICE.test(given)) return c.fail(`exec: "${given}" is no file's name beside the server (letters, digits, dots and dashes: server.cfg, practice.cfg).`);
  if (c.depth >= EXEC_DEPTH) return c.fail(`exec ${given}: files run each other ${EXEC_DEPTH} deep at most.`);
  const name = given.includes(".") ? given : `${given}.cfg`;
  const text = c.host.readFile(name);
  if (text === null) return c.fail(`exec: no file "${name}" beside the server.`);
  const all = commandLines(text);
  // (Files that run each other run EXEC_LINES_MOST lines at most for the line typed, all told.)
  const lines = all.slice(0, Math.max(0, c.budget.lines));
  c.budget.lines -= lines.length;
  for (const l of lines) c.run(l);
  if (lines.length < all.length) c.fail(`exec ${name}: files of commands run ${EXEC_LINES_MOST} lines at most for one line typed — ${all.length - lines.length} left out.`);
  c.say(`exec ${name}: ${lines.length} line${lines.length === 1 ? "" : "s"} run.`);
};

export const CONSOLE_RUNS: Readonly<Record<string, AdminRun>> = { help, find, cvarlist, echo, exec };
