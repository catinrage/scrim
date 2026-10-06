/**
 * Nightfall over a server (docs/plan M8, M9; the mode's `seat`: sim/teams/mode-nightfall.ts): a dedicated server plays
 * the night like any match; a player who comes in before the Hollow wake is a survivor in a survivor bot's place,
 * whatever side it asked for — the ready step offers no pick —; one who comes in once they are awake is Hollow, at the
 * dark edge; each one's replica holds its own body as the server has it.
 */
import { describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { ReplicaDriver } from "../src/client/replica-driver";
import type { LinkEnd } from "../src/net/link";
import { loopback } from "../src/net/loopback";
import { PROTOCOL, type ClientMessage, type HelloMessage, type JoinMessage, type RefusedMessage, type ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { contentHash } from "../src/sim/content";
import { nightfallOf } from "../src/sim/nightfall/state";
import { NIGHTFALL_SIDE } from "../src/sim/nightfall/types";
import { TICK_DT } from "../src/sim/types";

/** A dedicated server playing a night on the Depot, seven survivor bots, and the way a client joins it. */
function served() {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, mode: "nightfall", map: "depot", bots: "7v0", maxPlayers: 4 });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const dedicated = new Dedicated(made.config, { log: () => {} });
  const sim = dedicated.match.sim;
  const join = (name: string) => {
    const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ copy: "wire" });
    const got: ServerMessage[] = [];
    const end = link.client as unknown as LinkEnd<ClientMessage, ServerMessage>;
    const driver = new ReplicaDriver(
      {
        get open() {
          return end.open;
        },
        send: (m, lane) => end.send(m, lane),
        receive: (handler) => end.receive((m, lane) => (got.push(m), handler(m, lane))),
        onClose: (h) => end.onClose(h),
        close: (why) => end.close(why),
      },
      { map: () => sim.map.data },
    );
    dedicated.open(link.server as DoorEnd, "test");
    link.client.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name });
    return { got, driver, body: () => sim.soldier(driver.you) };
  };
  const run = (seconds: number): void => {
    for (let t = 0; t < Math.round(seconds / TICK_DT); t++) dedicated.advance(TICK_DT);
  };
  return { sim, join, run };
}

describe("a night over a server", () => {
  test("one who comes in before the wake is a survivor, one after it Hollow — whatever side it asks for; the replica holds its body", () => {
    const s = served();
    const ada = s.join("Ada");
    // The night seats whoever comes: no pick in the ready step.
    expect((ada.got[0] as HelloMessage).sides?.pick).toBe(false);
    ada.driver.enter(NIGHTFALL_SIDE.Hollow);
    s.run(1);
    expect([ada.body()?.team, ada.body()?.actor, s.sim.state.soldiers.filter((o) => o.team === NIGHTFALL_SIDE.Survivors).length]).toEqual([NIGHTFALL_SIDE.Survivors, "soldier", 7]);
    // The Hollow wake; then Bo comes in, asking to be a survivor.
    s.run(61);
    expect(nightfallOf(s.sim.state)!.phase).toBe("night");
    const bo = s.join("Bo");
    bo.driver.enter(NIGHTFALL_SIDE.Survivors);
    s.run(1);
    const body = bo.body()!;
    expect([body.team, body.actor, body.items.map((i) => i.def), body.alive]).toEqual([NIGHTFALL_SIDE.Hollow, "hollow", ["hollow-claws"], true]);
    // Its replica holds its own body as the server has it.
    const own = bo.driver.sim.soldier(bo.driver.you)!;
    expect([own.team, own.actor, Math.abs(own.x - body.x) < 0.05]).toEqual([NIGHTFALL_SIDE.Hollow, "hollow", true]);
    // The night's state reaches it: who turned, the counts.
    const st = nightfallOf(bo.driver.sim.state)!;
    expect(st.turns.map((t) => t.how)).toContain("wake");
    expect(st.hollow).toBe(nightfallOf(s.sim.state)!.hollow);
  });
});
