/**
 * A match's link that drops, over real sockets (client/join/join.ts, server/dedicated.ts): the client — the app's and
 * the browser's alike: one join — comes back by itself on a new socket with its seat's word, its driver says so while
 * it does ("Connection lost · reconnecting N s": client/net/link-trouble.ts), and the server's hello there is taken
 * into the same replica — the same soldier, the match whole again, the server's share to the bit. A server that goes
 * quiet is said to be, before its link is let go. A goodbye of the client's own is never come back on.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { linkLine, linkTrouble, QUIET_MS } from "../src/client/net/link-trouble";
import type { ReplicaDriver } from "../src/client/replica-driver";
import { hashValue } from "../src/sim/hash";
import type { SimState } from "../src/sim/state";
import { HeadlessClient } from "../tools/net-client";
import { held } from "./holding-fixtures";
import { cut, round, stopHosts, testServer, until } from "./net-fixtures";

const clients: HeadlessClient[] = [];
afterEach(() => {
  for (const c of clients.splice(0)) c.leave();
  stopHosts();
});

const driverOf = (c: HeadlessClient): ReplicaDriver => c.driver as ReplicaDriver;

describe("a match's link that drops, over real sockets", () => {
  test("the client comes back by itself, with its seat's word: the same soldier, the same replica, the server's share again", async () => {
    const s = testServer({ bots: "1v1", maxPlayers: 2 });
    const ada = await HeadlessClient.join(s.url, "Ada", { env: { timed: false, retryMs: 20 } });
    clients.push(ada);
    ada.enter();
    await until(() => ada.you >= 0, "Ada's seat");
    for (let i = 0; i < 4; i++) await round(s, [[ada]]);
    const id = ada.you;
    const replica = ada.sim;
    const said: string[] = [];
    // The cable is pulled under the server's end: the client hears its socket's 1006.
    cut(s.links.at(-1)!.end);
    await until(() => {
      const t = driverOf(ada).trouble();
      if (t) said.push(`${t.phase} ${linkLine(t).title}`);
      return driverOf(ada).resumes === 1;
    }, "Ada back on a new socket");
    expect([ada.lost, ada.you, ada.sim === replica, s.links.length]).toEqual([null, id, true, 2]);
    expect(s.log.some((l) => l.startsWith('away: "Ada" (client 1) lost its link (1006)'))).toBe(true);
    expect(s.log.some((l) => l.startsWith('back: "Ada" (client 1)'))).toBe(true);
    if (said.length > 0) expect(said[0]).toBe("lost Connection lost");
    // The match goes on, and her replica is what the server holds that she has.
    for (let i = 0; i < 4; i++) await round(s, [[ada]]);
    const sim = s.dedicated.match.sim;
    expect([sim.soldier(id)?.isBot, sim.soldier(id)?.away, driverOf(ada).trouble()]).toEqual([false, undefined, null]);
    expect(hashValue(ada.sim.state)).toBe(hashValue(s.dedicated.match.heldBy(s.seat("Ada")) as SimState));
  });

  test("a goodbye is not come back on: the client left, and its seat with it", async () => {
    const s = testServer({ bots: "1v1", maxPlayers: 2 });
    const ada = await HeadlessClient.join(s.url, "Ada", { env: { timed: false, retryMs: 20 } });
    ada.enter();
    await until(() => ada.you >= 0, "Ada's seat");
    ada.leave();
    await until(() => s.dedicated.match.clients === 0, "the server to hear Ada leave");
    expect([s.links.length, s.dedicated.status().held]).toEqual([1, 0]);
  });
});

describe("what the player is told of the link", () => {
  test("quiet once the server, which speaks all along, has said nothing for a while; lost, with the seat's time left", () => {
    expect([linkTrouble(QUIET_MS - 1, null), linkTrouble(QUIET_MS + 1500, null)]).toEqual([null, { phase: "quiet", seconds: QUIET_MS / 1000 + 1.5, left: 0 }]);
    expect(linkLine(linkTrouble(3200, null)!)).toEqual({ title: "Connection problem", detail: "3 s" });
    expect(linkLine(linkTrouble(0, { ms: 108_200, holdS: 120 })!)).toEqual({ title: "Connection lost", detail: "reconnecting 12 s" });
    // A driver whose server goes quiet says so, and is up again once the server speaks.
    const h = held();
    const ada = h.join("Ada");
    ada.ready();
    h.pass(1);
    expect(ada.driver.trouble()).toBeNull();
    ada.mute();
    h.pass(2);
    expect(ada.driver.trouble()?.phase).toBe("quiet");
    ada.back();
    expect(ada.driver.trouble()).toBeNull();
  });
});
