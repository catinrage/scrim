/** Dedicated link + real Game: late seating, dead cameras and playable round breaks. */
import { afterEach, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { joinServer, type JoinedMatch } from "../src/client/join/join";
import { LagHost, lagLink } from "../src/client/net/lag";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { matchOf } from "../src/sim/teams/match";
import { respawnDelayOf } from "../src/sim/teams/modes";
import { tdmHud } from "../src/client/looks/mode-hud-match";
import { gamesToEnd } from "./game-fixtures";
import { example, hostOn, source } from "./script-host-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

test("late team picks spectate until the next round; deaths spectate and the round break stays playable", async () => {
  const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ ...lagLink({ ping: 0, jitter: 0, seed: 11 }), copy: "wire" });
  const made = configOf({ mode: "tdm", map: "doghouse", scripts: ["examples/scripts/doghouse.ts"], bots: "2v2", maxPlayers: 8, idle: "run", rules: { botsAi: false }, modeOptions: { scoreLimit: 0, timeLimit: 0, intermission: 1 } });
  expect(made.errors).toEqual([]);
  const server = new Dedicated(made.config, { log: () => {}, now: () => link.now });
  const sim = server.match.sim;
  const control = source("control", `import {command,players,player} from "scrim";
    command("killTeam", (_p,[team])=>{for(const p of players.ofTeam(Number(team)))p.damage(10000)});
    command("kill", (_p,[id])=>player(Number(id))?.damage(10000));`);
  const h = await hostOn(sim, [example("doghouse.ts"), control]);
  try {
    const host = new LagHost({ link, server });
    for (let i = 0; i < 120; i++) host.pass(1 / 60);
    expect(sim.state.scripts!.bags.doghouse!.data.phase).toBe("live");
    let joined: JoinedMatch | null = null;
    joinServer({ address: "doghouse:4478", name: "Late" }, { joined: (m) => void (joined = m), failed: (why) => { throw new Error(why.message); } }, {
      link: () => { server.open(link.server as DoorEnd, "test"); return link.client; }, later: () => () => {}, now: host.now,
    });
    host.pass(0.2);
    const opened = joined as JoinedMatch | null;
    if (!opened) throw new Error("No joined match");
    const { game, renderer } = games.make({ map: opened.map, mode: opened.mode, open: opened.open });
    game.onFatal = (message, cause) => { throw cause ?? new Error(message); };
    const frames = (n: number) => { for (let i = 0; i < n; i++) { host.pass(1 / 60); game.advance(1 / 60); renderer.frames.length = 0; } };
    game.enter(1);
    frames(15);
    // Choosing a side joins its roster immediately, as a dead player until the next round.
    expect(game.localId).toBeGreaterThanOrEqual(0);
    expect(game.sim.soldier(game.localId)).toMatchObject({ name: "Late", alive: false, team: 1 });
    expect(game.watcher).toBeNull();
    expect(game.deadWatch.now.follow).toBeGreaterThanOrEqual(0);
    expect(sim.soldier(game.localId)).toMatchObject({ name: "Late", team: 1, alive: false, deaths: 0 });
    game.team!.choose(0, false, (refused) => expect(refused).toBeNull());
    frames(15);
    expect(game.watcher).toBeNull();
    expect(sim.soldier(game.localId)).toMatchObject({ team: 0, alive: false });
    game.team!.choose(1, false);
    frames(15);
    expect(sim.soldier(game.localId)).toMatchObject({ team: 1, alive: false });
    h.host.runCommand("killTeam", ["0"]);
    frames(6);
    expect(matchOf(sim.state)?.phase).toBe("over");
    expect(game.matchOver).toBe(false);
    expect(tdmHud(game.sim.state, game.localId)!.banner).toMatchObject({ title: "Task Force win", look: "announcement", podium: [], next: null });
    frames(75);
    expect(game.localId).toBeGreaterThanOrEqual(0);
    expect(game.watcher).toBeNull();
    const human = sim.soldier(game.localId)!;
    expect(human.team).toBe(1);
    const data = sim.state.scripts!.bags.doghouse!.soldiers[String(human.id)]!;
    const cells = sim.state.scripts!.bags.doghouse!.data.cells as unknown as { x: number; y: number }[];
    const cell = cells[data.cell as number]!;
    sim.dispatch({ type: "teleport", id: human.id, x: cell.x + 1, y: cell.y });
    frames(90);
    if (sim.state.scripts!.bags.doghouse!.data.phase !== "live") frames(64 * 13);
    expect(sim.state.scripts!.bags.doghouse!.data.phase).toBe("live");
    frames(60);
    h.host.runCommand("kill", [String(human.id)]);
    frames(10);
    expect(human.alive).toBe(false);
    expect(game.sim.soldier(human.id)!.alive).toBe(false);
    expect(respawnDelayOf(game.sim, game.sim.soldier(human.id)!)).toBeNull();
    expect(game.deadWatch.now.follow).toBeGreaterThanOrEqual(0);
    expect(game.sim.soldier(game.deadWatch.now.follow)!.alive).toBe(true);
    expect(game.sim.rules.fogOfWar).toBe(false);
    expect(h.reports.filter((r) => r.level === "error")).toEqual([]);
  } finally { h.host.close(); }
});
