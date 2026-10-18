/** Bot roster controls for any locally hosted mode; the same names route to a dedicated server's admin console. */
import { rosterOf } from "../../../sim/interest/roster";
import { teamDef } from "../../../sim/teams/teams";
import { addBot, botCount, isFull, MAX_BOTS_PER_TEAM, type RosterHost } from "../../../ui/roster";
import { define, type ConsoleContext, type DefinedCommand } from "../defs";

const base = { group: "session", may: "operator", match: true, local: true } as const;
const add = (c: ConsoleContext, [side]: readonly (string | number | boolean | undefined)[]): void => {
  const match = c.match(); if (!match) return;
  const st = match.sim.state;
  const roster = rosterOf(st);
  let team = st.teams.map((_, i) => i).sort((a, b) => roster.filter((s) => s.team === a).length - roster.filter((s) => s.team === b).length)[0] ?? -1;
  if (side !== undefined) {
    const text = String(side).toLowerCase();
    team = st.teams.findIndex((t, i) => text === t.def.toLowerCase() || text === teamDef(st, i).name.toLowerCase() || text === String(i + 1));
  }
  if (team < 0) return c.fail(`There is no such team: ${String(side)}.`);
  const host: RosterHost = { get state() { return match.sim.state; }, dispatch: (a) => match.dispatch(a), request: (a, done) => c.ask(a, done) };
  if (isFull(host) || botCount(host, team, match.homeId ?? match.localId) >= MAX_BOTS_PER_TEAM) return c.fail("No room for another bot.");
  if (c.standing.replaying) return c.fail("A replay cannot add bots.");
  addBot(host, team, match.homeId ?? match.localId, (id) => id < 0 ? c.fail("No room for another bot.") : c.say(`Bot added to ${teamDef(st, team).name}.`));
};
const remove = (c: ConsoleContext, [which]: readonly (string | number | boolean | undefined)[]): void => {
  if (c.standing.replaying) return c.fail("A replay cannot remove bots.");
  const match = c.match(); if (!match) return;
  const bots = rosterOf(match.sim.state).filter((s) => s.isBot && s.id !== (match.homeId ?? match.localId));
  const text = String(which ?? "").toLowerCase();
  const out = text === "all" ? bots : text ? bots.filter((s) => s.name.toLowerCase() === text || String(s.id) === text) : bots.slice(-1);
  if (out.length === 0) return c.fail("No matching bot.");
  let at = 0;
  const next = (): void => {
    const bot = out[at++];
    if (!bot) return c.say(`${out.length} bot${out.length === 1 ? "" : "s"} removed.`);
    c.ask({ type: "removeSoldier", id: bot.id }, next);
  };
  next();
};

export const BOT_COMMANDS: readonly DefinedCommand[] = [
  define({ ...base, id: "bot_add", args: [{ name: "team", type: "text", optional: true }], help: "Add a bot: optional team name or number (1, 2…)." }, add),
  ...["bot_kick", "bot_remove"].map((id) => define({ ...base, id, args: [{ name: "bot", type: "text", optional: true, rest: true }], help: "Remove the newest bot, a named bot, or all bots: bot_remove all." }, remove)),
];
