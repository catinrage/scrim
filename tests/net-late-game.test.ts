/**
 * One who comes late into a round of Strike, in the real `Game` over a link of ping 50 (what `?join=…&side=0` opens):
 * it watches with its side — no soldier of its own, the camera on a living team mate, its fog that mate's eyes — and
 * plays from the next freeze, the game following it into its body.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { joinServer, type JoinedMatch } from "../src/client/join/join";
import { LagHost, lagLink } from "../src/client/net/lag";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { gamesToEnd } from "./game-fixtures";
import { killTeam } from "./net-strike-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

const watched = (): number => (DEBUG_EXT.spectate!.state as unknown as () => { watched: number })().watched;

describe("a late joiner in a game of Strike", () => {
  test("watches a living team mate with no soldier of its own, then plays from the next freeze", () => {
    const made = configOf({ port: 0, logEvery: 0, seed: 5, mode: "strike", map: "dust-yard", bots: "2v2", maxPlayers: 3, idle: "run", rules: { botsAi: false }, modeOptions: { freezeTime: 1, roundTime: 30, overTime: 1, buyTime: 1 } });
    const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ ...lagLink({ ping: 50, seed: 3 }), copy: "wire" });
    const dedicated = new Dedicated(made.config, { log: () => {}, now: () => link.now });
    const host = new LagHost({ link, server: dedicated });
    const sim = dedicated.match.sim;
    for (let i = 0; i < 100 && strikeOf(sim.state)!.phase !== STRIKE_PHASE.Live; i++) host.pass(0.1);
    expect(strikeOf(sim.state)!.phase).toBe(STRIKE_PHASE.Live);
    let match: JoinedMatch | null = null;
    joinServer({ address: "my-host:4500", name: "Ada" }, { joined: (m) => void (match = m), failed: () => {} }, { link: () => (dedicated.open(link.server as DoorEnd, "test"), link.client), later: () => () => {}, now: host.now });
    host.pass(0.2);
    const opened = match as JoinedMatch | null;
    if (!opened) throw new Error("not joined");
    const { game } = games.make({ map: opened.map, mode: opened.mode, open: opened.open });
    const frames = (n: number): void => {
      for (let f = 0; f < n; f++) {
        host.pass(1 / 60);
        game.advance(1 / 60);
      }
    };
    game.enter(0);
    for (let f = 0; f < 120 && game.watcher === null; f++) frames(1);
    frames(10);
    const mate = sim.soldier(watched());
    expect([game.localId, game.watcher, mate?.team, mate?.alive, game.visibility.enabled]).toEqual([-1, { side: 0, waits: true }, 0, true, true]);
    // The round is the Raiders': the next freeze lets her in, and the game follows her into her body.
    killTeam(sim, 1);
    for (let f = 0; f < 600 && game.localId < 0; f++) frames(1);
    frames(30);
    expect([game.localId >= 0, game.watcher, sim.soldier(game.localId)?.team, sim.soldier(game.localId)?.isBot, strikeOf(sim.state)!.phase]).toEqual([true, null, 0, false, STRIKE_PHASE.Freeze]);
    expect(game.sim.soldier(game.localId)?.alive).toBe(true);
  });
});
