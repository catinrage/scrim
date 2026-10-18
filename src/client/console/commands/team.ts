/**
 * The team menu from the console (ui/team-menu.ts is the menu; CS's own commands): `spectate` — watch the whole match,
 * where it allows spectators — and `jointeam <side>` — play for a side by its name, its id or its place (1, 2 …), or
 * `auto` (0): the server's choice. The match's server judges each (server/team-change.ts), the page's own too, and its
 * word is said when it comes: where the player is now, or why not.
 */
import { teamDef } from "../../../sim/teams/teams";
import { define, type ConsoleContext, type DefinedCommand } from "../defs";

/** Ask the match's server to put the player elsewhere — to watch, or to play for `side` (null: auto) —, and say its word. */
function ask(c: ConsoleContext, side: number | null, watch: boolean): void {
  const match = c.match();
  if (!match) return;
  const team = match.team;
  if (!team) return c.fail("This match has no server to ask: a replay only plays what was recorded.");
  const st = match.sim.state;
  team.choose(side, watch, (refused, now) => {
    if (refused !== null) return c.fail(refused);
    if (watch) return c.say("You are spectating: the whole match is yours to watch. jointeam brings you back.");
    if (now.watcher?.waits) return c.say(`You play for ${teamDef(st, now.watcher.side).name} as soon as the game lets you in.`);
    const own = match.sim.soldier(now.you);
    c.say(own && st.teams.length > 1 ? `You play for ${teamDef(st, own.team).name}.` : "You are in the match.");
  });
}

export const TEAM_COMMANDS: readonly DefinedCommand[] = [
  ...["kill", "suicide"].map((id) => define({ id, group: "session", may: "anyone", match: true, args: [], help: "End your own life, if this game allows it." }, (c) => {
    const match = c.match();
    if (!match) return;
    c.ask({ type: "suicide", id: match.localId }, (refusal) => { if (refusal) c.fail(refusal); });
  })),
  define({ id: "spectate", group: "session", may: "anyone", match: true, args: [], help: "Watch the whole match instead of playing, where it allows spectators (CS's spectate)." }, (c) => ask(c, null, true)),
  define(
    { id: "jointeam", group: "session", may: "anyone", match: true, args: [{ name: "side", type: "joinTeam" }], help: "Play for a side — by its name or its place (1, 2 …) — or auto (0): from watching, or from the other side (CS's jointeam)." },
    (c, [side]) => ask(c, typeof side === "number" && side >= 0 ? side : null, false),
  ),
];
