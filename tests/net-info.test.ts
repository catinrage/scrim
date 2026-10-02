/**
 * The network information (ui/net-info.ts): the two small lines a player can switch on in the settings — frames a
 * second and the ping, what is lost on the way in and out — and the setting that shows them.
 */
import { describe, expect, test } from "bun:test";
import { SETTINGS } from "../src/client/config";
import type { NetStats } from "../src/client/net/timeline";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { FrameRate, netInfo, type NetInfoRow } from "../src/ui/net-info";

const LINK: NetStats = { ping: 41.6, jitter: 3, states: 64, behind: 33.3, room: 1.3, waiting: 1, rate: 1, lead: 70, correction: 0, exact: 1, replayed: 5, held: 0, lane: "stream", lossIn: Number.NaN, lossOut: Number.NaN, stood: 0 };

const read = (rows: readonly NetInfoRow[]): string[] => rows.map((r) => `${r.label}  ${r.values.map((v) => v.text).join(" / ")}`);
const tones = (rows: readonly NetInfoRow[]): string[] => rows.flatMap((r) => r.values.map((v) => v.tone));

describe("the network information's lines", () => {
  test("on a link: frames a second and the ping, then the share lost on the way in and out", () => {
    // Arrange + Act
    const rows = netInfo(164.6, LINK, 1);

    // Assert
    expect(read(rows)).toEqual(["FPS / PING  165 / 42", "LOSS IN / OUT  0% / 0%"]);
    expect(tones(rows)).toEqual(["ok", "ok", "ok", "ok"]);
  });

  test("alone there is no link: the frames are there, the rest reads as nothing", () => {
    expect(read(netInfo(60.2, null, 1))).toEqual(["FPS / PING  60 / –", "LOSS IN / OUT  – / –"]);
    expect(tones(netInfo(60.2, null, 1))).toEqual(["ok", "none", "none", "none"]);
  });

  test("before the server has said how the commands come, the ping is not known yet", () => {
    expect(read(netInfo(120, { ...LINK, ping: Number.NaN }, 1))[0]).toBe("FPS / PING  120 / …");
  });

  test("states that did not come in the last second are lost on the way in; ticks the server made without the player's commands, on the way out", () => {
    // 64 ticks a second: 58 states came (6 short: 9 %), 3 ticks were held (5 %).
    const rows = netInfo(144, { ...LINK, states: 58, held: 3 }, 1);
    expect(read(rows)[1]).toBe("LOSS IN / OUT  9% / 5%");
    expect(tones(rows).slice(2)).toEqual(["warn", "warn"]);
    // More states than ticks (a burst after a stall, an action's answer between two ticks) is nothing lost.
    expect(read(netInfo(144, { ...LINK, states: 80 }, 1))[1]).toBe("LOSS IN / OUT  0% / 0%");
    // Everything lost reads 100 %, never more.
    expect(read(netInfo(144, { ...LINK, states: 0, held: 90 }, 1))[1]).toBe("LOSS IN / OUT  100% / 100%");
  });

  test("on a datagram lane the loss is the lane's own count: what never came, each way — and the stream's reading until it has one", () => {
    // 61 states came of 64 (a state lost is not waited for), and the lane counted 5 % in, 1.6 % out.
    const rows = netInfo(144, { ...LINK, lane: "datagram", states: 61, held: 0, lossIn: 0.05, lossOut: 0.016 }, 1);
    expect(read(rows)[1]).toBe("LOSS IN / OUT  5% / 2%");
    expect(tones(rows).slice(2)).toEqual(["warn", "ok"]);
    // A lane that has counted nothing yet reads as a stream does: by the states that came short, by the ticks held.
    expect(read(netInfo(144, { ...LINK, lane: "datagram", states: 58, held: 3 }, 1))[1]).toBe("LOSS IN / OUT  9% / 5%");
    // Nothing lost reads 0 %, whatever the states did (a burst, a pause in the match's own pace).
    expect(read(netInfo(144, { ...LINK, lane: "datagram", states: 40, lossIn: 0, lossOut: 0 }, 1))[1]).toBe("LOSS IN / OUT  0% / 0%");
  });

  test("a match at half pace is owed half the states; a paused one none, and nothing is said of loss", () => {
    expect(read(netInfo(144, { ...LINK, states: 32, held: 0 }, 0.5))[1]).toBe("LOSS IN / OUT  0% / 0%");
    expect(read(netInfo(144, { ...LINK, states: 16, held: 0 }, 0.5))[1]).toBe("LOSS IN / OUT  50% / 0%");
    expect(read(netInfo(144, { ...LINK, states: 0 }, 0))[1]).toBe("LOSS IN / OUT  – / –");
  });

  test("a link not counted for a whole second yet says nothing of loss: the last second's count is short", () => {
    const rows = netInfo(144, { ...LINK, states: 20, held: 0 }, 1, false);
    expect(read(rows)).toEqual(["FPS / PING  144 / 42", "LOSS IN / OUT  … / …"]);
    expect(tones(rows).slice(2)).toEqual(["none", "none"]);
  });

  test("what is poor is marked, what is bad more so", () => {
    const tone = (fps: number, net: Partial<NetStats>): string[] => tones(netInfo(fps, { ...LINK, ...net }, 1));
    expect(tone(49, { ping: 119 })).toEqual(["warn", "ok", "ok", "ok"]);
    expect(tone(29, { ping: 120 })).toEqual(["bad", "warn", "ok", "ok"]);
    expect(tone(165, { ping: 200, states: 62, held: 7 })).toEqual(["ok", "bad", "warn", "bad"]);
    expect(tone(165, { states: 57 })).toEqual(["ok", "ok", "bad", "ok"]);
  });

  test("no frame counted yet reads as nothing", () => {
    expect(read(netInfo(0, null, 1))[0]).toBe("FPS / PING  – / –");
  });
});

describe("the frame rate that is shown", () => {
  test("is the frames of the last half second, said when that is over", () => {
    // Arrange
    const rate = new FrameRate();

    // Act: 82 frames of 1/165 s (0.497 s), then one more that passes the half second.
    let said = 0;
    for (let i = 0; i < 82; i++) if (rate.frame(1 / 165)) said++;
    expect(said).toBe(0);
    expect(rate.fps).toBe(0);
    expect(rate.frame(1 / 165)).toBe(true);

    // Assert
    expect(rate.fps).toBeCloseTo(165, 0);
  });

  test("a long frame counts as the time it took", () => {
    const rate = new FrameRate();
    rate.frame(0.25);
    expect(rate.frame(0.25)).toBe(true);
    expect(rate.fps).toBeCloseTo(4, 5);
  });
});

describe("the setting", () => {
  test("is a switch on the Game tab, off unless the player turns it on", () => {
    const def = SETTINGS.all.find((d) => d.id === "game.net_info");
    expect(def).toBeDefined();
    expect(def!.type).toBe("toggle");
    expect(def!.tab).toBe("game");
    expect(def!.default).toBe(false);
    expect(DEFAULT_SETTINGS.netInfo).toBe(false);
  });
});
