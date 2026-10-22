/** A real network client joins mid-round, watches its team, receives its private HUD and plays from the next deal. */
import { afterEach, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { joinServer, type JoinedMatch } from "../src/client/join/join";
import { LagHost, lagLink } from "../src/client/net/lag";
import { customGameScripts } from "../src/custom-games/catalog";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { respawnDelayOf } from "../src/sim/teams/modes";
import { gamesToEnd } from "./game-fixtures";
import { hostOn, source } from "./script-host-fixtures";
import { widgetsFor } from "../src/ui/script-widgets";
import { wildcardHud } from "../src/client/looks/mode-hud-wildcard";

const games = gamesToEnd();
afterEach(() => games.end());
test("Wildcard late joins have a team, spectate and receive the next kit with a compact HUD", async () => {
  const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ ...lagLink({ ping: 0, jitter: 0, seed: 12 }), copy: "wire" });
  const made = configOf({ mode: "wildcard", map: "wildcard", bots: "2v2", maxPlayers: 16, idle: "run", rules: { botsAi: false }, modeOptions: { overTime: 1 } });
  expect(made.errors).toEqual([]);
  const server = new Dedicated(made.config, { log: () => {}, now: () => link.now });
  const h = await hostOn(server.match.sim, [...customGameScripts("wildcard"), source("test-control", `import{command,players}from'scrim';command('kill0',()=>{for(const p of players.ofTeam(0))p.kill()});`)]);
  let leave: (() => void) | undefined;
  try {
    const host = new LagHost({ link, server });
    for (let i = 0; i < 300; i++) host.pass(1 / 60);
    expect(h.sim.state.scripts!.bags.wildcard!.data.phase).toBe("live");
    let joined: JoinedMatch | null = null;
    const joining = joinServer({ address: "wildcard:4480", name: "Late" }, { joined: m => void (joined = m), failed: why => { throw new Error(why.message); } }, {
      link: () => { server.open(link.server as DoorEnd, "test"); return link.client; }, later: () => () => {}, now: host.now,
    });
    leave = () => joining.cancel();
    host.pass(.2); const opened = joined as JoinedMatch | null; if (!opened) throw new Error("No joined match");
    const { game, renderer } = games.make({ map: opened.map, mode: opened.mode, open: opened.open });
    const frames = (n: number) => { for (let i = 0; i < n; i++) { host.pass(1 / 60); game.advance(1 / 60); renderer.frames.length = 0; } };
    game.enter(1); frames(20);
    // A game of rounds: one who comes in while a round is played watches with its team, with no body, until the next deal.
    for (let f = 0; f < 120 && game.watcher === null; f++) frames(1);
    expect([game.localId, game.watcher]).toEqual([-1, { side: 1, waits: true }]);
    // The card in play reaches the client: a watcher reads that it plays next round.
    expect(wildcardHud(game.sim.state, game.localId)).toMatchObject({ dress: "wildcard", deal: { status: "You play next round", tone: "own", rule: "" } });
    h.host.runCommand("kill0", []); frames(6);
    expect(game.matchOver).toBe(false);
    expect(wildcardHud(game.sim.state, game.localId)?.banner).toMatchObject({ title: "Task Force win", look: "announcement", podium: [] });
    frames(75);
    expect(game.sim.soldier(game.localId)).toMatchObject({ name: "Late", alive: true, team: 1 });
    expect(respawnDelayOf(game.sim, game.sim.soldier(game.localId)!)).toBeNull();
    // The next deal, on the bar's card (no panel of the script's): its rule to read before the fight.
    frames(5); expect(widgetsFor(game.sim.state, game.localId)).toEqual([]);
    expect(wildcardHud(game.sim.state, game.localId)?.deal).toMatchObject({ status: "Get ready", tone: "calm", rule: expect.stringMatching(/\w/) });
    expect(wildcardHud(game.sim.state, game.localId)?.clock?.seconds).toBeGreaterThan(0);
    expect(h.reports.filter(r => r.level === "error")).toEqual([]);
  } finally { leave?.(); games.end(); h.host.close(); server.close({ code: 1000, reason: "Test complete" }); }
});
