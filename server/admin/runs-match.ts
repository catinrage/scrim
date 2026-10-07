/**
 * The match's commands and its bots' (server/admin/console.ts): `mp.restartgame` (after its seconds, told to
 * everyone), `mp.pause_match` and `mp.unpause_match` (in Strike at its next freeze, as CS2), `bot.add` and `bot.kick`
 * (a seat more or fewer on a side: the bots are the sim's actions, so a replay holds them).
 */
import { MAX_BOTS_PER_TEAM } from "../../src/sim/recipe";
import { players } from "../../src/sim/summons/bond";
import { teamDef } from "../../src/sim/teams/teams";
import type { AdminRun } from "./console";
import { addBot, botNamed, botsOf, sideNamed, smallestSide } from "./players";

/** Seconds a restart waits unless it says (CS2's mp_restartgame 1). */
const RESTART_SECONDS = 1;

const restartgame: AdminRun = (c, [seconds]) => {
  const s = seconds === undefined ? RESTART_SECONDS : Number(seconds);
  c.host.restartIn(s);
  c.changed(`mp.restartgame ${s}`);
  c.say(s > 0 ? `The match restarts in ${s} second${s === 1 ? "" : "s"}.` : "The match restarts.");
};

const pause: AdminRun = (c) => {
  const when = c.host.pauseMatch();
  if (when === "already") return c.warn("The match is paused already.");
  c.changed(when === "now" ? "mp.pause_match: paused" : "mp.pause_match: at the next freeze");
  c.say(when === "now" ? "The match is paused." : "The match pauses at the next freeze.");
};

const unpause: AdminRun = (c) => {
  if (!c.host.unpauseMatch()) return c.warn("The match is not paused.");
  c.changed("mp.unpause_match");
  c.say("The match goes on.");
};

const botAdd: AdminRun = (c, [side]) => {
  const host = c.host;
  const sim = host.match.sim;
  const team = side === undefined ? smallestSide(sim) : sideNamed(sim, String(side));
  if (typeof team === "string") return c.fail(team);
  const id = addBot(sim, team);
  if (typeof id === "string") return c.fail(id);
  host.setSeats(host.seats.map((n, t) => (t === team ? Math.min(MAX_BOTS_PER_TEAM + players(sim.state).filter((s) => s.team === t && !s.isBot).length, n + 1) : n)));
  host.match.sync();
  const name = sim.soldier(id)?.name ?? "A bot";
  c.changed(`bot.add: ${name} for ${teamDef(sim.state, team).name}`);
  c.say(`${name} joins ${teamDef(sim.state, team).name}.`);
};

const botKick: AdminRun = (c, [which]) => {
  const host = c.host;
  const sim = host.match.sim;
  const bots = botsOf(sim);
  if (bots.length === 0) return c.warn("There is no bot in the match.");
  const text = which === undefined ? "" : String(which).trim();
  let out = text.toLowerCase() === "all" ? bots : [bots[bots.length - 1]!];
  if (text !== "" && text.toLowerCase() !== "all") {
    const bot = botNamed(sim, text);
    if (typeof bot === "string") return c.fail(bot);
    out = [bot];
  }
  const seats = [...host.seats];
  for (const bot of out) {
    // (Its seat goes with it, so it does not come back: but never fewer seats than the side has people.)
    const people = players(sim.state).filter((s) => s.team === bot.team && !s.isBot).length;
    seats[bot.team] = Math.max(people, (seats[bot.team] ?? 0) - 1);
    sim.dispatch({ type: "removeSoldier", id: bot.id });
  }
  host.setSeats(seats);
  host.match.sync();
  const names = out.map((b) => b.name).join(", ");
  c.changed(`bot.kick: ${names}`);
  c.say(out.length === 1 ? `${names} is out.` : `${out.length} bots are out.`);
};

export const MATCH_RUNS: Readonly<Record<string, AdminRun>> = {
  "mp.restartgame": restartgame,
  "mp.pause_match": pause,
  "mp.unpause_match": unpause,
  "bot.add": botAdd,
  "bot.kick": botKick,
};
