/**
 * The net graph's lines (ui/net-graph.ts `netLines`): how a link that takes
 * time reads — the round trip, the play-out, the commands' lead, the last
 * correction.
 */
import { describe, expect, test } from "bun:test";
import type { NetStats } from "../src/client/net/timeline";
import { netLines } from "../src/ui/net-graph";

const LINK: NetStats = { ping: 97.3, jitter: 9.8, states: 64, behind: 33.3, room: 1.34, waiting: 1, rate: 1.004, lead: 123.6, correction: 0, exact: 0.9983, replayed: 8, held: 0, lane: "stream", lossIn: Number.NaN, lossOut: Number.NaN, stood: 0 };

describe("the net graph's lines", () => {
  test("a link at rest: the ping, the states a second, how far behind and ahead, an exact prediction", () => {
    expect(netLines(LINK)).toEqual([
      "ping   97 ms   jitter 10    64 states/s",
      "world  33 ms   behind      buffer 1.3  ×1.00",
      "you    124 ms  ahead       held 0/s",
      "fix    0       exact 99.8 %  replay 8",
      "lane   stream                         stood 0/s",
    ]);
  });

  test("the lane the link is on: datagrams, with what was lost each way and the frames the picture stood", () => {
    expect(netLines({ ...LINK, lane: "datagram", lossIn: 0.021, lossOut: 0, stood: 2 })[4]).toBe("lane   datagrams   lost 2 % in 0 % out   stood 2/s");
    expect(netLines({ ...LINK, lane: "datagram" })[4]).toBe("lane   datagrams   lost … in … out   stood 0/s");
  });

  test("before the server has said how the commands come the ping is not known; a correction reads in millimetres, then metres", () => {
    expect(netLines({ ...LINK, ping: Number.NaN })[0]).toBe("ping   …       jitter 10    64 states/s");
    const fix = (correction: number): string => netLines({ ...LINK, correction })[3]!.slice(7, 15).trim();
    expect([fix(0.0042), fix(0.054), fix(0.6), fix(2.5)]).toEqual(["4.2 mm", "54 mm", "600 mm", "2.50 m"]);
    expect(netLines({ ...LINK, held: 11, rate: 1.5 }).slice(1, 3)).toEqual(["world  33 ms   behind      buffer 1.3  ×1.50", "you    124 ms  ahead       held 11/s"]);
  });
});
