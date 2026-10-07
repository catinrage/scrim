/**
 * The console's own commands: `help` (every command where the player stands,
 * group by group — or one command or variable), `find` (what mentions a
 * word, among the commands and the variables) and `clear`.
 */
import { formatSetting, settingById, SETTINGS } from "../../config";
import { TEST_PREFIX } from "../../../sim/registry";
import { COMMAND_GROUPS, COMMANDS, define, offered, refusalOf, usageOf, type DefinedCommand } from "../defs";
import { printVariable, variableOffered, variableRefusal } from "../variables";
import { serverFound, serverHelp, serverUsage } from "../server-lines";

/** Lines `find` prints at most (it says how many more there are). */
const FIND_MAX = 24;

const shipped = (id: string): boolean => !id.startsWith(TEST_PREFIX);

export const CONSOLE_COMMANDS: readonly DefinedCommand[] = [
  define({ id: "help", group: "console", may: "anyone", args: [{ name: "name", type: "name", optional: true }], help: "Every command — or what one command or variable does." }, (c, [name]) => {
    const s = c.standing;
    if (name !== undefined) {
      const command = COMMANDS.find(String(name));
      if (command) {
        c.row(usageOf(command), command.help);
        const refusal = refusalOf(command, s);
        if (refusal) c.warn(refusal);
        return;
      }
      const variable = settingById(String(name));
      // (The server's own, on a server: what it is, from the registry it runs by.)
      const server = serverUsage(String(name), s);
      if (server && !variable) return c.row(server.usage, server.help);
      if (!variable) return c.fail(`"${name}" is no command and no variable.`);
      printVariable(c, variable);
      const refusal = variableRefusal(variable, s);
      if (refusal) c.warn(refusal);
      return;
    }
    for (const group of COMMAND_GROUPS) {
      const list = COMMANDS.all.filter((d) => d.group === group.id && shipped(d.id) && offered(d, s));
      if (list.length === 0) continue;
      c.head(group.title);
      for (const d of list) c.row(usageOf(d), d.help);
    }
    // On a server: its commands, as they are typed here (it runs them: client/console/server-lines.ts).
    for (const group of serverHelp(s)) {
      c.head(group.head);
      for (const [usage, text] of group.rows) c.row(usage, text);
    }
    c.head("Variables");
    c.say("Every setting is a variable, by its id: alone it is printed, with a value it is set (audio.master 50%, env.hour night, rules.fog off, bind.fire mouse1 — and default). find <word> lists them.");
    if (s.remote && s.match) c.say(s.operator ? "On this server its own too, the server's to set: sv.*, bot.*, mp.* (CS2's names work: sv_cheats, mp_roundtime …). cvarlist lists them." : "The rest of the server is its operator's: rcon_password, then rcon <command>, for whoever knows its admin token.");
  }),
  define({ id: "find", group: "console", may: "anyone", args: [{ name: "word", type: "text", rest: true }], help: "The commands and variables that mention a word." }, (c, [word]) => {
    const needle = String(word).toLowerCase();
    const s = c.standing;
    const lines: [string, string][] = [];
    for (const d of COMMANDS.all) if (shipped(d.id) && offered(d, s) && `${d.id} ${d.help}`.toLowerCase().includes(needle)) lines.push([usageOf(d), d.help]);
    for (const d of SETTINGS.all) {
      if (!shipped(d.id) || !variableOffered(d, s) || !`${d.id} ${d.label} ${d.group} ${d.help}`.toLowerCase().includes(needle)) continue;
      lines.push([d.id, `${formatSetting(d, c.env.settings.get(d.id))}  ·  ${d.help}`]);
    }
    lines.push(...serverFound(needle, s));
    if (lines.length === 0) return c.warn(`Nothing mentions "${word}".`);
    for (const [name, text] of lines.slice(0, FIND_MAX)) c.row(name, text);
    if (lines.length > FIND_MAX) c.say(`… and ${lines.length - FIND_MAX} more: a longer word finds fewer.`);
  }),
  define({ id: "clear", group: "console", may: "anyone", args: [], help: "Empty the scrollback." }, (c) => c.clear()),
];
