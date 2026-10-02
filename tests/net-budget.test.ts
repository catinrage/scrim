/**
 * The wire's budget (docs/plan M8: "downstream ≤ 64 kbit/s per client" at 5 v 5), held so that it cannot rot
 * silently: a team deathmatch of bots behind a real server, a client seated at every soldier and sent what its
 * player may know, every message — states 64 times a second, their events, how its commands arrived — packed as a
 * socket's link packs it (tests/wire-bytes.ts; `bun tools/net-bytes.ts` prints the same count, field by field).
 *
 * The budget is 8 KB a second; the match is held to 7, and no single client to more than the budget itself. When
 * this fails, something new travels every tick: `bun tools/net-bytes.ts 60 --fields` names it. A field that moves by
 * itself wants a step (sim/field-steps.ts), one that is only watched a precision (sim/field-precision.ts), an event's
 * new field its place in the events' shapes (`bun tools/wire-words.ts --write`).
 */
import { describe, expect, test } from "bun:test";
import { measure } from "./wire-bytes";
import { TDM_2V2, TDM_5V5 } from "./wire-matches";

/** 64 kbit/s. */
const BUDGET = 8 * 1024;
/** What a match is held to: the budget, with an eighth of it to spare. */
const HELD = 7 * 1024;

describe("what a client is sent, a second", () => {
  test("5 v 5, at precision: under the budget with room to spare — the mean of the ten clients, and the one sent most", () => {
    const m = measure(TDM_5V5, { seconds: 30, server: { precise: true } });
    expect(m.clients).toBe(10);
    expect(m.mean.down).toBeLessThan(HELD);
    expect(m.worst).toBeLessThan(BUDGET);
    // What it is made of: the patches most of it, the events a fifth, each message's own counts under half a KB.
    expect(m.mean.patch).toBeLessThan(5.2 * 1024);
    expect(m.mean.events).toBeLessThan(1.5 * 1024);
    expect(m.mean.envelope).toBeLessThan(0.5 * 1024);
    // (And it is a match: the patches and the events are there.)
    expect(m.mean.patch).toBeGreaterThan(1024);
    expect(m.mean.events).toBeGreaterThan(200);
  }, 180_000);

  test("2 v 2, at precision: half of that", () => {
    const m = measure(TDM_2V2, { seconds: 20, server: { precise: true } });
    expect(m.clients).toBe(4);
    expect(m.mean.down).toBeLessThan(3.6 * 1024);
    expect(m.worst).toBeLessThan(4 * 1024);
  }, 120_000);

  test("to the bit, what moves by itself is what is left out: a third of the packed patches' bytes, and the packing itself two thirds of the JSON's", () => {
    const m = measure(TDM_5V5, { seconds: 8, before: true });
    expect(m.packedPlain).toBeLessThan(m.json * 0.36);
    expect(m.mean.down).toBeLessThan(m.packedPlain * 0.7);
    // The hello — the match whole, as a player may know it — is a few KB.
    expect(m.hello).toBeLessThan(8 * 1024);
  }, 120_000);
});
