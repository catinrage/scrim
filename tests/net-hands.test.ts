/**
 * The player's own hands on a link that takes time (client/net/prediction.ts, prediction-record.ts,
 * prediction-events.ts; docs/plan M8.6): the item's timers, the rounds in it, a reload, a switch and a throw are
 * stepped on the client's copy as the keys go down, shown in the replica's record (what the HUD reads), and put
 * right against every state; what the hands say — a shot, a reload's stages — is heard at once, and the server's
 * own copies are not heard again.
 *
 * - **Agreement** (tests/hands-fixtures.ts: a busy player among bots that fight): on a link that loses nothing the
 *   predicted hands are the server's on every tick, and every shot, reload, switch and throw the server makes was
 *   heard once, at once. Where a stream stalls, the server holds the last command and drops what came late: a few
 *   ticks disagree, the count corrects, and still nothing is heard twice. The reload's ring, as the HUD draws it,
 *   never goes back and never starts again — on any link.
 * - **A misprediction heals by the server's word**: a round the server never fired is back in the magazine when its
 *   state is shown, and its sound is not made again; a round the client never predicted (the server fired a held
 *   command) is heard from the server's word, and comes off the count.
 */
import { describe, expect, test } from "bun:test";
import { PREDICTED } from "../src/client/replica-driver";
import { DUST_YARD } from "../src/maps/dust-yard";
import type { ClientMessage } from "../src/net/protocol";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import type { Soldier } from "../src/sim/state";
import { reloadProgress } from "../src/ui/format";
import { playHands, type HandsResult } from "./hands-fixtures";
import { NetWorld } from "./lag-fixtures";

const KINDS = ["shot", "reload", "switch", "throw"] as const;

/** Everything the server made of the player's own was heard once, as the prediction said it. */
function expectHeardAtOnce(r: HandsResult): void {
  for (const kind of KINDS) {
    const h = r.heard[kind]!;
    expect({ kind, ...h }).toEqual({ kind, made: h.made, atOnce: h.made, late: 0, twice: 0, never: 0 });
  }
  expect(r.heard.shot!.made).toBeGreaterThan(40);
  expect(r.heard.reload!.made).toBeGreaterThan(10);
  expect(r.heard.switch!.made).toBeGreaterThan(5);
  expect(r.heard.throw!.made).toBeGreaterThan(1);
}

describe("the player's own hands, predicted, against the server's", () => {
  for (const [name, lag] of [
    ["ping 50", { ping: 50 }],
    ["ping 100 ± 10", { ping: 100, jitter: 10 }],
    ["ping 150", { ping: 150 }],
  ] as const) {
    test(`${name}: the item, its rounds and its reload are the server's on every tick; every shot, reload, switch and throw is heard once, at once`, () => {
      const r = playHands(lag, 40);
      expect(r.ticks).toBeGreaterThan(2000);
      expect([r.item, r.rounds, r.reload]).toEqual([r.ticks, r.ticks, r.ticks]);
      expect(r.worst).toBe(0);
      expect(r.held).toBe(0);
      // The reload's ring only ever fills.
      expect([r.ringBack, r.ringRestarts]).toEqual([0, 0]);
      expectHeardAtOnce(r);
    }, 60_000);
  }

  test("a client sent only its own share (a dedicated server's): the same — its hands are its own to know", () => {
    const r = playHands({ ping: 100, jitter: 10 }, 40, { guest: true });
    expect([r.item, r.rounds, r.reload]).toEqual([r.ticks, r.ticks, r.ticks]);
    expect(r.worst).toBe(0);
    expectHeardAtOnce(r);
  }, 60_000);

  test("ping 100 ± 10 with 2 % loss, as datagrams: the repeats make up for every lost command, and the hands agree as with none lost", () => {
    const r = playHands({ ping: 100, jitter: 10, loss: 0.02, lanes: "datagram" }, 40);
    expect(r.rounds / r.ticks).toBeGreaterThan(0.995);
    expect(r.worst).toBeLessThanOrEqual(1);
    for (const kind of KINDS) expect({ kind, twice: r.heard[kind]!.twice, late: r.heard[kind]!.late }).toEqual({ kind, twice: 0, late: 0 });
  }, 60_000);

  test("ping 100 ± 10 with 2 % loss, on one stream: the server holds the last command through each stall — a few ticks disagree, the count corrects, and nothing is heard twice", () => {
    const r = playHands({ ping: 100, jitter: 10, loss: 0.02 }, 40);
    expect(r.held / r.ticks).toBeGreaterThan(0.05);
    expect(r.rounds / r.ticks).toBeGreaterThan(0.95);
    expect(r.reload / r.ticks).toBeGreaterThan(0.97);
    // The shown count was never more than a round or two off the server's.
    expect(r.worst).toBeLessThanOrEqual(2);
    // And no reload the player watched started again: the ring went back by a tick's worth at most, never to its start.
    expect(r.ringRestarts).toBe(0);
    expect(r.ringBack).toBeLessThan(0.05);
    // No reload is begun twice in the player's ears, no shot doubled: the server's copies are answered, a tick late or not.
    for (const kind of KINDS) expect({ kind, twice: r.heard[kind]!.twice }).toEqual({ kind, twice: 0 });
    // What a stall cost: a press the server never took (its command came too late) was heard, and is taken back.
    const never = KINDS.reduce((n, kind) => n + r.heard[kind]!.never, 0);
    expect(never).toBeLessThan(12);
  }, 60_000);
});

describe("a misprediction heals by the server's word", () => {
  const RANGE: MatchRecipe = { mode: "sandbox", map: DUST_YARD, bots: [0, 0], seed: 8, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false, spawnProtection: 0 } } };
  const mag = (s: Readonly<Soldier>): number => s.items.find((it) => it.uid === s.hand)!.mag;

  /** A player on a link of ping 100 with a carbine in hand; `fire(tick)`: is its trigger down on that tick? `reload(tick)`: its reload key? */
  function world(fire: (tick: number) => boolean, tamper?: (m: ClientMessage) => ClientMessage, reload: (tick: number) => boolean = () => false) {
    const w = new NetWorld(RANGE);
    const sim = w.server.sim;
    const id = w.server.players[0]!;
    sim.dispatch({ type: "give", id, item: "carbine" });
    const client = w.join({ lag: { ping: 100, seed: 3 }, ...(tamper ? { tamper } : {}), play: (tick): Command => ({ ...idleCommand(0), aimDist: 8, buttons: (fire(tick) ? BUTTON.Fire : 0) | (reload(tick) ? BUTTON.Reload : 0) }) });
    /** Its own shots, as the client's listeners hear them: the sim's tick of each, and who said it. */
    const heard: { tick: number; predicted: boolean; at: number }[] = [];
    client.replica.events.on("shot", (e, at) => {
      if (e.soldierId === id) heard.push({ tick: at.tick, predicted: at.seq === PREDICTED, at: w.ms });
    });
    const made: { tick: number; at: number }[] = [];
    sim.events.on("shot", (e, at) => {
      if (e.soldierId === id) made.push({ tick: at.tick, at: w.ms });
    });
    return { w, sim, id, client, heard, made, me: () => sim.soldier(id)!, mine: () => client.replica.soldier(id)! };
  }

  test("a round the server never fired: heard at the click, back in the magazine when the server's state is shown, and not heard again", () => {
    // One press, on tick 200.
    const t = world((tick) => tick === 200);
    t.w.run(2000);
    const full = mag(t.me());
    expect(mag(t.mine())).toBe(full);
    // The server's gun is not ready on that tick (held back by hand: the client cannot know).
    const step = t.sim.step.bind(t.sim);
    t.sim.step = (commands, actions) => {
      if (t.w.server.steps + 1 === 200) t.me().fireCooldown = 0.2;
      step(commands, actions);
    };
    const counts: number[] = [];
    t.w.run(2000, () => void counts.push(mag(t.mine())));
    // The player heard its shot, once, as it pulled the trigger — and the server made none.
    expect(t.heard).toEqual([{ tick: 200, predicted: true, at: t.heard[0]!.at }]);
    expect(t.made).toEqual([]);
    // The count the HUD shows: a round gone at the click, back with the server's word — a count that corrects.
    expect(counts.filter((n, i) => i > 0 && n !== counts[i - 1])).toEqual([full - 1, full]);
    const gone = counts.filter((n) => n === full - 1).length;
    // (For the lead and the play-out: nine or ten frames at ping 100.)
    expect(gone).toBeGreaterThanOrEqual(6);
    expect(gone).toBeLessThanOrEqual(14);
    expect([mag(t.mine()), mag(t.me())]).toEqual([full, full]);
    t.w.close();
  }, 60_000);

  test("a round the client never predicted: the server fired a held command — it is heard from the server's word, once, and comes off the count", () => {
    // The trigger is down from tick 200 and let go on tick 210 — but the commands of ticks 210 to 222 never arrive
    // (and no repeat makes up for them): the server holds the last one, trigger down, and fires on.
    const lost = (tick: number): boolean => tick >= 210 && tick <= 222;
    const t = world(
      (tick) => tick >= 200 && tick < 210,
      (m) => (m.t !== "cmd" ? m : lost(m.tick) ? { t: "cmd", tick: 1, commands: [] } : { t: "cmd", tick: m.tick, commands: m.commands, ...(m.seen !== undefined ? { seen: m.seen } : {}) }),
    );
    t.w.run(2000);
    const full = mag(t.me());
    t.w.run(3000);
    // The client predicted the rounds of its ten ticks; the server made those and more, on the command it held.
    const predicted = t.heard.filter((e) => e.predicted);
    const late = t.heard.filter((e) => !e.predicted);
    expect(predicted.length).toBeGreaterThanOrEqual(2);
    expect(t.made.length).toBeGreaterThan(predicted.length);
    expect(late.length).toBe(t.made.length - predicted.length);
    // Every round the server made was heard exactly once: its own at once, the others from the server's word.
    expect(t.heard.map((e) => e.tick).sort((a, b) => a - b)).toEqual(t.made.map((e) => e.tick));
    for (const e of late) expect(e.tick).toBeGreaterThanOrEqual(210);
    // And the count is the server's.
    expect([mag(t.mine()), mag(t.me())]).toEqual([full - t.made.length, full - t.made.length]);
    t.w.close();
  }, 60_000);

  test("a reload the server began eight ticks late: the ring waits for it near its start and fills on — it never goes back to its start, and the reload is heard once", () => {
    // A few rounds, then the reload key from tick 200 for twelve ticks — but the commands of ticks 200 to 207 never
    // arrive (and no repeat makes up for them): the server sees the key go down on tick 208.
    const lost = (tick: number): boolean => tick >= 200 && tick <= 207;
    const t = world(
      (tick) => tick >= 150 && tick < 165,
      (m) => (m.t !== "cmd" ? m : lost(m.tick) ? { t: "cmd", tick: 1, commands: [] } : { t: "cmd", tick: m.tick, commands: m.commands, ...(m.seen !== undefined ? { seen: m.seen } : {}) }),
      (tick) => tick >= 200 && tick < 212,
    );
    const stages: string[] = [];
    t.client.replica.events.on("reload", (e, at) => {
      if (e.soldierId === t.id) stages.push(`${e.stage} ${at.seq === PREDICTED ? "predicted" : "server"}`);
    });
    let began = -1;
    t.sim.events.on("reload", (e, at) => {
      if (e.soldierId === t.id && e.stage === "start") began = at.tick;
    });
    t.w.run(2500);
    const short = mag(t.me());
    // The ring, frame by frame, as the HUD draws it.
    const ring: number[] = [];
    t.w.run(4500, () => void ring.push(reloadProgress(t.mine())));
    // The server took the key eight ticks after the player pressed it.
    expect(began).toBe(t.sim.state.tick - (t.w.server.steps - 208));
    const shown = ring.filter((p) => p >= 0);
    expect(shown.length).toBeGreaterThan(60);
    // One ring: it came once, was there every frame until it was full, and is gone.
    const first = ring.findIndex((p) => p >= 0);
    const last = ring.findLastIndex((p) => p >= 0);
    expect(ring.slice(first, last + 1).every((p) => p >= 0)).toBe(true);
    expect(ring.at(-1)).toBe(-1);
    // It never went back by more than a tick's worth of it, and what it lost to the server's lateness it lost near
    // its start: it stood under a tenth for the frames the server was late, then filled.
    let back = 0;
    for (let i = first + 1; i <= last; i++) back = Math.max(back, ring[i - 1]! - ring[i]!);
    expect(back).toBeLessThan(0.02);
    expect(Math.max(...shown.slice(0, 14))).toBeLessThan(0.1);
    expect(shown.at(-1)).toBeGreaterThan(0.95);
    // Its stages were heard once each — the prediction's — and the magazine is full by the server's word.
    expect(stages.filter((s2) => s2.startsWith("start"))).toEqual(["start predicted"]);
    expect(stages.some((s2) => s2.endsWith("server"))).toBe(false);
    expect(mag(t.mine())).toBeGreaterThan(short);
    expect(mag(t.mine())).toBe(mag(t.me()));
    t.w.close();
  }, 60_000);
});
