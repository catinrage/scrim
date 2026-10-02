/**
 * The debug channel (client/debug-channel.ts; docs/plan principle 6): what only the server knows — a bot's mind, the
 * match whole — reaches the client side one way, and only where the match is stepped in the page for this client to
 * run. The debug API and the tests reach the sim that is stepped through it; the debug views get their bodies from it;
 * a guest's game has none, and its debug views show what its client was sent.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { createDebugApi } from "../src/client/debug";
import { debugChannelOf } from "../src/client/debug-channel";
import { shares } from "../src/client/listen";
import { DUST_YARD } from "../src/maps/dust-yard";
import { MatchServer } from "../src/server/match-server";
import { TICK_DT } from "../src/sim/types";
import { bodiesOf } from "../src/ui/debug-overlay";
import { gamesToEnd } from "./game-fixtures";
import { join } from "./server-fixtures";

setDefaultTimeout(60_000);
const games = gamesToEnd();
afterEach(() => games.end());

describe("the debug channel", () => {
  test("single player has one: the sim that is stepped, and every living body with what its mind is at", () => {
    const { game } = games.make({ map: DUST_YARD, mode: "tdm", bots: [2, 3], seed: 4 });
    for (let f = 0; f < 90; f++) game.advance(1 / 60, false);
    const debug = game.debug!;
    expect(debug).toBeDefined();
    expect(debug.sim()).toBe(game.authority);
    expect(debug.sim()).not.toBe(game.sim);
    const truth = game.authority.state.soldiers;
    const bodies = debug.bodies();
    expect(bodies.map((b) => b.id)).toEqual(truth.filter((s) => s.alive).map((s) => s.id));
    for (const b of bodies) {
      const s = game.authority.soldier(b.id)!;
      expect(b).toEqual({ id: s.id, name: s.name, team: s.team, x: s.x, y: s.y, aim: s.aim, radius: s.radius, hp: s.hp, armour: s.armour, mode: s.bot?.mode ?? "" });
    }
    // A bot's mode is there; the player's own body has none.
    expect(bodies.filter((b) => b.mode !== "").length).toBe(truth.filter((s) => s.alive && s.isBot).length);
    expect(bodies.find((b) => b.id === game.localId)!.mode).toBe("");
  });

  test("a sim stepped in the page has one too: the sim itself", () => {
    const { game } = games.make({ map: DUST_YARD, bots: [1, 1], local: true });
    expect(game.debug!.sim()).toBe(game.sim);
    expect(game.debug!.bodies().length).toBe(game.sim.state.soldiers.length);
  });

  test("a filtered client that runs its match keeps it: the debug views show every body, the state only those its player may know", () => {
    const { game } = games.make({ map: DUST_YARD, mode: "tdm", bots: [2, 3], seed: 4, filtered: true });
    for (let f = 0; f < 120; f++) game.advance(1 / 60, false);
    const living = game.authority.state.soldiers.filter((s) => s.alive);
    expect(game.sim.state.soldiers.length).toBeLessThan(game.authority.state.soldiers.length);
    expect(game.debug!.bodies().map((b) => b.id)).toEqual(living.map((s) => s.id));
    // The state the client holds has no mind in it: what it could label by itself says nothing of one.
    for (const s of game.sim.state.soldiers) expect(s.bot).toBeNull();
    expect(bodiesOf(game.sim.state.soldiers).every((b) => b.mode === "")).toBe(true);
    expect(game.debug!.bodies().some((b) => b.mode !== "")).toBe(true);
  });

  test("a guest of a match has none: no way to the sim that is stepped, and the debug API shows it its own sim", () => {
    let server: MatchServer | null = null;
    const { game } = games.make({
      map: DUST_YARD,
      mode: "tdm",
      bots: [2, 3],
      seed: 4,
      open: (recipe) => {
        server = new MatchServer(recipe, shares());
        // (A guest, its server "elsewhere": the driver is not handed it.)
        const { driver } = join(server, { seat: { soldier: server.players[0]!, operator: false }, remote: true });
        return { sim: driver.sim, driver, you: driver.you };
      },
    });
    for (let f = 0; f < 60; f++) {
      server!.advance(TICK_DT);
      game.advance(1 / 60, false);
    }
    expect(game.sim.state.tick).toBe(server!.sim.state.tick);
    expect(game.debug).toBeUndefined();
    expect(() => game.authority).toThrow("debug channel");
    const api = createDebugApi(game);
    expect(api.game.sim.state).toBe(game.sim.state);
    expect(api.soldier()?.id).toBe(game.localId);
    // What its client was sent holds nothing of the server's own: no mind, no dice — nor the seed they start from.
    for (const s of game.sim.state.soldiers) expect(s.bot).toBeNull();
    expect([game.sim.state.rng, game.sim.state.rngBots, game.sim.seed]).toEqual([0, 0, 0]);
    expect(server!.sim.seed).toBe(4);
    server!.close();
  });

  test("a guest of a server in its own process is no operator either: its driver hands out no sim", () => {
    const server = new MatchServer({ mode: "tdm", map: DUST_YARD, bots: [1, 1], seed: 2 }, shares());
    const host = join(server).driver;
    const guest = join(server, { seat: { soldier: server.sim.state.soldiers[1]!.id, operator: false } }).driver;
    expect(host.authority(false)).toBe(server.sim);
    expect(guest.authority(false)).toBeUndefined();
    expect(debugChannelOf(host)).toBeDefined();
    expect(debugChannelOf(guest)).toBeUndefined();
    server.close();
  });
});
