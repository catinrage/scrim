/**
 * Lag compensation over links that take time (sim/rewind.ts, server/match-server.ts `compensate`; docs/plan M8.7):
 * a shooter that stands and fires single rounds at a running body **as its own picture shows it**
 * (tests/duel-fixtures.ts), the real server and the real drivers behind loopback links with latency.
 *
 * - **In the open**: with the compensation a round held on the drawn body strikes it; without, it passes behind a
 *   body that has run on for the round trip and the buffer.
 * - **The cap**: a picture older than 200 ms is judged at 200 ms — at ping 200 a round still strikes most of the
 *   time (the body is a few centimetres off where it is judged), at ping 300 it does not.
 * - **The victim's side**: how far in behind a wall a body can be when a round still strikes it — what it has run in
 *   the age of the shooter's picture, never more than the cap's worth; and a client that claims an older picture
 *   than its link's gets no more than the cap.
 * - **It replays**: such a match, recorded by its server, plays back to the same hashes.
 */
import { describe, expect, test } from "bun:test";
import { REWIND_MOST } from "../src/sim/command";
import { KIND_TABLES, SOLDIER_GROUPS } from "../src/sim/field-groups";
import { playReplay } from "../src/sim/replay";
import { SOLDIER_RADIUS, TICK_DT } from "../src/sim/types";
import { coverDuel, DUEL_YARD_DEF, strafeDuel, type DuelResult } from "./duel-fixtures";

const share = (r: DuelResult): number => r.hits / Math.max(1, r.shots);
const most = (values: readonly number[]): number => values.reduce((a, b) => Math.max(a, b), Number.NEGATIVE_INFINITY);
const least = (values: readonly number[]): number => values.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY);
/** A body's run in a tick (m): what the yard's runner does. */
const RUN = 4.7 * TICK_DT;

describe("a round at a body running across the picture", () => {
  for (const [name, lag, age] of [
    ["ping 50", { ping: 50 }, [5, 7.5]],
    ["ping 100 ± 10", { ping: 100, jitter: 10 }, [8.5, 10.5]],
  ] as const) {
    test(`${name}: held on the drawn body it strikes; without the compensation it passes behind`, () => {
      const on = strafeDuel({ lag, seconds: 40 });
      const off = strafeDuel({ lag, seconds: 40, compensate: false });
      expect(on.shots).toBeGreaterThan(60);
      expect(off.shots).toBe(on.shots);
      expect(share(on)).toBe(1);
      expect(share(off)).toBeLessThan(0.15);
      // Judged by a picture as old as the link makes it: the commands' lead and the play-out's buffer.
      expect(least(on.ages)).toBeGreaterThan(age[0]);
      expect(most(on.ages)).toBeLessThan(age[1]);
      expect(off.ages.every((a) => a === 0)).toBe(true);
      // The body was hit where it stood then, and hurt where it stands: it had run on that far.
      expect(most(on.moved)).toBeGreaterThan(age[0] * RUN * 0.8);
      expect(most(on.moved)).toBeLessThan(age[1] * RUN * 1.1);
    }, 60_000);
  }

  test("held near the body's edge it still strikes: the picture's instant between two ticks is the one judged", () => {
    // 0.25 m off the middle of a body 0.3 m wide either side, at a run: a whole tick's rounding (4 cm) would miss one in ten.
    const edge = strafeDuel({ lag: { ping: 100, jitter: 10 }, seconds: 60, off: 0.25 });
    expect(share(edge)).toBeGreaterThan(0.97);
    expect(edge.ages.some((a) => a !== Math.round(a))).toBe(true);
  }, 60_000);

  test("a client sent only its own share, the others at their precision (a dedicated server's): the same", () => {
    const guest = strafeDuel({ lag: { ping: 100, jitter: 10 }, seconds: 40, guest: true });
    expect(guest.shots).toBeGreaterThan(60);
    expect(share(guest)).toBe(1);
  }, 60_000);

  test("a picture older than the cap is judged at the cap: most rounds still strike at ping 200, none at 300", () => {
    const at200 = strafeDuel({ lag: { ping: 200 }, seconds: 40 });
    const off200 = strafeDuel({ lag: { ping: 200 }, seconds: 40, compensate: false });
    expect(at200.ages.every((a) => a === REWIND_MOST)).toBe(true);
    // (Its picture is 16 ticks old, 3½ more than the cap: the body is 26 cm from where it is judged — inside its own width.)
    expect(share(at200)).toBeGreaterThan(0.9);
    expect(share(off200)).toBeLessThan(0.05);
    expect(most(at200.moved)).toBeLessThan(REWIND_MOST * RUN * 1.1);
    const at300 = strafeDuel({ lag: { ping: 300 }, seconds: 40 });
    expect(share(at300)).toBeLessThan(0.3);
  }, 60_000);
});

describe("the victim's side: a round that strikes a body already behind a wall", () => {
  /** The furthest a body's middle may be in behind the wall when a round strikes it: what it runs in the cap, and its own half width (a picture older than the cap, whose round still finds its edge). */
  const WORST = REWIND_MOST * RUN + SOLDIER_RADIUS;

  test("it is struck as far in as it ran while the shooter's picture was on its way — and never further than the cap's worth", () => {
    const at20 = coverDuel({ lag: { ping: 20 }, seconds: 60 });
    const at100 = coverDuel({ lag: { ping: 100 }, seconds: 60 });
    const at200 = coverDuel({ lag: { ping: 200 }, seconds: 60 });
    for (const r of [at20, at100, at200]) expect(r.hits).toBeGreaterThan(80);
    // The older the picture, the further in: 5, 10 and (capped: 12.8 judged of 16 claimed) ticks of a run.
    expect(most(at20.behind)).toBeLessThan(5 * RUN);
    expect(most(at100.behind)).toBeGreaterThan(0.5);
    expect(most(at100.behind)).toBeLessThan(10 * RUN);
    expect(most(at200.behind)).toBeGreaterThan(0.9);
    expect(most(at200.behind)).toBeLessThan(WORST);
    // How far a body had come from where it was judged: never more than the cap's worth of running.
    for (const r of [at20, at100, at200]) expect(most(r.moved)).toBeLessThan(REWIND_MOST * RUN * 1.02);
    // Past the cap by more than a body's width, nothing strikes: at ping 300 a round at the picture finds no body there.
    const at300 = coverDuel({ lag: { ping: 300 }, seconds: 60 });
    expect(most(at300.behind)).toBeLessThan(0);
  }, 60_000);

  test("a client that claims an older picture than its link's gets the cap, no more", () => {
    const lie = (m: Parameters<NonNullable<Parameters<typeof coverDuel>[0]["tamper"]>>[0]) => (m.t === "cmd" ? { ...m, seen: m.tick - 64 } : m);
    const honest = coverDuel({ lag: { ping: 20 }, seconds: 60 });
    expect(most(honest.ages)).toBeLessThan(5);
    // It says its picture was a second old, on a link of 20 ms: it is judged by one of 200 ms. Aiming where its
    // picture has the body, it mostly misses — the body is judged a few steps back from there …
    const liar = coverDuel({ lag: { ping: 20 }, seconds: 60, tamper: lie });
    expect(liar.shots).toBeGreaterThan(80);
    expect(liar.ages.every((a) => a === REWIND_MOST)).toBe(true);
    expect(share(liar)).toBeLessThan(0.4);
    // … and aiming where it knows the body was eight ticks before, it strikes a body further in behind the wall
    // than its link would let it — but no further than a player at the cap does.
    const cheat = coverDuel({ lag: { ping: 20 }, seconds: 60, tamper: lie, aimBack: 8 });
    expect(cheat.ages.every((a) => a === REWIND_MOST)).toBe(true);
    expect(share(cheat)).toBeGreaterThan(0.9);
    expect(most(cheat.behind)).toBeGreaterThan(most(honest.behind) + 0.4);
    expect(most(cheat.behind)).toBeLessThan(REWIND_MOST * RUN);
    expect(most(cheat.moved)).toBeLessThan(REWIND_MOST * RUN * 1.02);
    // One that claims a picture from the future, or no number at all, is judged at the present.
    const ahead = strafeDuel({ lag: { ping: 100 }, seconds: 20, tamper: (m) => (m.t === "cmd" ? { ...m, seen: m.tick + 50 } : m) });
    const none = strafeDuel({ lag: { ping: 100 }, seconds: 20, tamper: (m) => (m.t === "cmd" ? { ...m, seen: Number.NaN } : m) });
    // … and so is one that writes the rewind into its commands itself: that field is the server's to write.
    const forged = strafeDuel({
      lag: { ping: 100 },
      seconds: 20,
      tamper: (m) => (m.t === "cmd" ? { t: "cmd", tick: m.tick, commands: m.commands.map(([id, c]) => [id, { ...c, rewind: 12 }] as const) } : m),
    });
    for (const r of [ahead, none, forged]) {
      expect(r.shots).toBeGreaterThan(20);
      expect(r.ages.every((a) => a === 0)).toBe(true);
      expect(share(r)).toBeLessThan(0.2);
    }
  }, 60_000);
});

describe("the cap is each link's own delay (M8b hardening)", () => {
  test("on a server with a clock, a client that claims an older picture than its link's is judged by its link: the lie gains nothing", () => {
    const lie = (m: Parameters<NonNullable<Parameters<typeof coverDuel>[0]["tamper"]>>[0]) => (m.t === "cmd" ? { ...m, seen: m.tick - 64 } : m);
    const honest = coverDuel({ lag: { ping: 20 }, seconds: 60, clock: true });
    expect(honest.hits).toBeGreaterThan(80);
    // Its link: 20 ms there and back, the picture a few ticks behind the newest state — well under the sim's cap.
    const cheat = coverDuel({ lag: { ping: 20 }, seconds: 60, tamper: lie, aimBack: 8, clock: true });
    expect(cheat.ages.length).toBeGreaterThan(0);
    expect(most(cheat.ages)).toBeLessThan(REWIND_MOST / 2);
    expect(most(cheat.ages)).toBeLessThanOrEqual(most(honest.ages) + 3);
    // Aiming where it knows the body was eight ticks before, it strikes it no further in behind the wall than its link lets.
    expect(most(cheat.behind)).toBeLessThan(most(honest.behind) + 3 * RUN);
    expect(share(cheat)).toBeLessThan(share(honest));
  }, 60_000);

  test("an honest link is judged as before: a round held on the drawn body strikes at ping 100 ± 10", () => {
    const on = strafeDuel({ lag: { ping: 100, jitter: 10 }, seconds: 40, clock: true });
    expect(on.shots).toBeGreaterThan(60);
    expect(share(on)).toBe(1);
    expect(least(on.ages)).toBeGreaterThan(8.5);
  }, 60_000);

  test("drones and hulls are not rewound: a rewind puts soldiers back, nothing else", () => {
    // (sim/rewind.ts keeps trails of soldiers alone: a hull or a drone is judged where it is, its lead the shooter's.)
    expect(Object.keys(SOLDIER_GROUPS)).toContain("trail");
    for (const kind of ["vehicle", "drone"] as const) expect(Object.keys(KIND_TABLES[kind])).not.toContain("trail");
  });
});

describe("it replays", () => {
  test("a match with rounds judged in the past, recorded by its server, plays back to the same hashes", () => {
    const duel = strafeDuel({ lag: { ping: 100, jitter: 10 }, seconds: 30, record: true });
    expect(duel.hits).toBeGreaterThan(40);
    const replay = JSON.parse(JSON.stringify(duel.replay)) as NonNullable<DuelResult["replay"]>;
    expect(replay.commands.filter(([, , c]) => c?.rewind !== undefined).length).toBeGreaterThan(1000);
    const played = playReplay(replay, () => DUEL_YARD_DEF);
    expect(played.ok).toBe(true);
    expect(played.final).toBe(replay.final);
  }, 60_000);
});
