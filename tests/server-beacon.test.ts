/**
 * Beacon plays through a server (sim/teams/mode-beacon.ts `link`: a game hosted for friends offers it): a guest who
 * joins a dedicated server's match of bots gets the light as the server has it — the lanterns, which burns, the ring,
 * the scores — tick after tick, and its own soldier in the ring scores for its side. And a page's address opens it.
 */
import { describe, expect, test } from "bun:test";
import { optionsFromQuery } from "../src/client/url-options";
import { ReplicaDriver } from "../src/client/replica-driver";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { MatchServer } from "../src/server/match-server";
import type { SeatView } from "../src/server/seat";
import { Seating } from "../src/server/seating";
import { beaconOf } from "../src/sim/beacon/state";
import { BEACON_KIND, BEACON_MODE } from "../src/sim/beacon/types";
import { interestFilter } from "../src/sim/interest";
import { modeLinks } from "../src/sim/teams/modes";
import { TICK_DT } from "../src/sim/types";
import { BEACON_ARENA, litSpot } from "./beacon-fixtures";

/** A dedicated server's match of Beacon, bots two a side, its filter and seats, and a guest who joins it. */
function hosted() {
  const filter = interestFilter<SeatView>();
  const seating = new Seating();
  const server = new MatchServer(
    { mode: BEACON_MODE, map: BEACON_ARENA, bots: [2, 2], seed: 9, options: { players: [], rules: { botsAi: false } } },
    {
      filter,
      seated: (seat, sim) => seating.join(sim, seat.id, seat.name ?? "")?.soldier ?? -1,
      left: (seat, sim) => {
        filter.left(seat);
        if (!server.ended) seating.leave(sim, seat.id, seat.soldier);
      },
    },
  );
  const link = loopback<ClientMessage, ServerMessage>({ copy: "json" });
  const driver = new ReplicaDriver(link.client, { map: () => server.sim.map.data });
  server.connect(link.server, { soldier: -1, operator: false, waiting: true, name: "Ada" });
  driver.enter();
  return { server, sim: server.sim, driver };
}

describe("Beacon over a server", () => {
  test("a hosted game offers it", () => {
    expect(modeLinks(BEACON_MODE)).toBe(true);
  });

  test("a guest's replica has the light as the server has it, and its soldier in the ring scores for its side", () => {
    const h = hosted();
    const me = h.driver.you;
    expect(me).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < Math.round(3.5 / TICK_DT); i++) h.server.advance(TICK_DT);
    const truth = beaconOf(h.sim.state)!;
    const seen = beaconOf(h.driver.sim.state)!;
    expect(truth.spot).toBeGreaterThanOrEqual(0);
    expect([seen.spot, seen.next, seen.ring, seen.movesAt]).toEqual([truth.spot, truth.next, truth.ring, truth.movesAt]);
    const lanterns = h.driver.sim.state.entities.filter((e) => e.kind === BEACON_KIND) as unknown as { spot: number; state: string }[];
    expect(lanterns.map((e) => e.spot).sort()).toEqual([0, 1, 2, 3, 4]);
    expect(lanterns.filter((e) => e.state === "lit").map((e) => e.spot)).toEqual([truth.spot]);
    // Its soldier set in the ring (on the server: the truth) holds it and scores; the replica shows the same.
    const at = litSpot(h.server.sim);
    const body = h.sim.soldier(me)!;
    body.x = at.x;
    body.y = at.y;
    for (let i = 0; i < Math.round(2.2 / TICK_DT); i++) h.server.advance(TICK_DT);
    const team = body.team;
    expect(h.sim.state.teams[team]!.score).toBeGreaterThanOrEqual(2);
    expect(h.driver.sim.state.teams.map((t) => t.score)).toEqual(h.sim.state.teams.map((t) => t.score));
    expect(beaconOf(h.driver.sim.state)!.holder).toBe(team);
  });

  test("a page's address opens it: ?mode=beacon, with its limit and minutes", () => {
    const o = optionsFromQuery(new URLSearchParams("mode=beacon&limit=100&minutes=5"));
    expect([o.mode, o.modeOptions]).toEqual([BEACON_MODE, { scoreLimit: 100, timeLimit: 300 }]);
  });
});
