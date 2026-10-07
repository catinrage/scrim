/**
 * `status`, as CS2's (server/admin/): the server — its name, its build, where it listens —, its match — the map, the
 * mode, the score, the time —, and who plays: each client's number, name, side, ping and loss, and the bots. Its
 * clients' addresses are for its operator alone: a guest's `status` has none.
 */
import { BUILD, buildLabel } from "../../src/core/build-info";
import { mapById } from "../../src/maps";
import { PROTOCOL } from "../../src/net/protocol";
import type { Sim } from "../../src/sim/sim";
import { strikeOf } from "../../src/sim/strike/state";
import { matchElapsed, matchOf, timeLeft } from "../../src/sim/teams/match";
import { modeById } from "../../src/sim/teams/modes";
import { teamDef } from "../../src/sim/teams/teams";
import { players } from "../../src/sim/summons/bond";
import type { AdminContext } from "./console";
import { botsOf } from "./players";

const clock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The score as it stands: each side's, or — a free-for-all — the three ahead. */
function scoreOf(sim: Sim): string {
  const st = sim.state;
  if (st.teams.length > 1) return st.teams.map((t, i) => `${teamDef(st, i).name} ${t.score}`).join(" : ");
  const top = [...players(st)].sort((a, b) => b.kills - a.kills).slice(0, 3);
  return top.length > 0 ? top.map((s) => `${s.name} ${s.kills}`).join(", ") : "nobody plays";
}

/** How far the match is: its clock (played, and what is left), or Strike's round. */
function timeOf(sim: Sim): string {
  const st = sim.state;
  const strike = strikeOf(st);
  if (strike) return `round ${strike.round} of ${strike.rounds} (${strike.phase}), half ${strike.half}`;
  const match = matchOf(st);
  if (!match) return `${clock(st.time)} played`;
  const left = timeLeft(st.time, match);
  return `match ${match.match}, ${clock(matchElapsed(st.time, match))} played${Number.isFinite(left) ? `, ${clock(left)} left` : ""}${match.phase === "over" ? " (over)" : ""}`;
}

/** Print the server's status (see the header). */
export function printStatus(c: AdminContext): void {
  const { host, caller } = c;
  const { config, settings, match } = host;
  const sim = match.sim;
  const mode = modeById(host.mode);
  const addresses = caller.operator;
  c.head(JSON.stringify(settings.name));
  c.row("version", `Scrim ${buildLabel(BUILD)} · protocol ${PROTOCOL}`);
  const port = host.listening?.port ?? config.port;
  const udp = host.listening ? host.listening.udp : config.udp === null ? null : config.udp === 0 ? config.port : config.udp;
  if (addresses) c.row("address", `${config.host}:${port}${udp === null ? ", no datagram lane" : `, datagrams on UDP ${udp}`}`);
  c.row("map", `${mapById(host.map).name} (${host.map}) · ${mode.name} (${mode.id})`);
  c.row("score", scoreOf(sim));
  c.row("time", `${timeOf(sim)}${match.timeScale === 0 ? " · paused" : ""}`);
  const people = match.joined.filter((s) => !s.waiting).length;
  const bots = botsOf(sim);
  c.row("players", `${people} playing, ${match.clients - people} joining, ${bots.length} bots · ${settings.maxPlayers} at most${settings.password !== "" ? " · a password is asked" : ""}`);
  c.head(`#  name · side · ping · loss${addresses ? " · address" : ""}`);
  for (const seat of match.joined) {
    const soldier = seat.soldier >= 0 ? sim.soldier(seat.soldier) : undefined;
    const side = seat.waiting ? "joining" : soldier ? teamDef(sim.state, soldier.team).name : "watching";
    const ping = match.pingOf(seat);
    const loss = Math.round(match.lossOf(seat) * 100);
    const facts = [`${JSON.stringify(seat.name ?? "")}${seat.operator ? " (operator)" : ""}${caller.seat === seat ? " (you)" : ""}`, side, ping === null ? "– ms" : `${ping} ms`, `${loss} %`];
    if (addresses) facts.push(host.addressOf(seat));
    c.row(`#${seat.id}`, facts.join(" · "));
  }
  for (const bot of bots) c.row("BOT", `${JSON.stringify(bot.name)} · ${teamDef(sim.state, bot.team).name}`);
}
