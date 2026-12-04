/**
 * The client's timing on links that take time (client/net/timeline.ts;
 * docs/plan M8a): the real server on its own clock, real drivers behind
 * loopback links with latency, jitter and loss (tests/lag-fixtures.ts), and
 * what a player would see measured against what the server did.
 *
 * - **The player's own soldier, now**: the body predicted for a tick against
 *   the server's body at that tick — the share that is exact, and the 99th
 *   percentile of the corrections — at ping 50, 100 ± 10 and 150, and at
 *   100 ± 10 with 2 % loss, on a stream and as datagrams.
 * - **The commands**: every tick is stepped with the commands stamped for it
 *   or with none; none twice, none out of order; and where the link loses
 *   datagrams, the repeats lose none.
 * - **The others, in the past**: a remote body is drawn on the path the
 *   server gave it, never faster than half as fast again as it moved; no
 *   event is heard before the state it belongs to, and each is heard once,
 *   in order.
 */
import { describe, expect, test } from "bun:test";
import { shares } from "../src/client/listen";
import type { LagOptions } from "../src/client/net/lag";
import { BODY_EVENTS } from "../src/client/net/prediction";
import { PLAY_FASTER, PLAY_KEEP, SNAP } from "../src/client/net/tuning";
import { PREDICTED } from "../src/client/replica-driver";
import { Rng } from "../src/core/rng";
import { applyDamage } from "../src/sim/damage/damage";
import { DUST_YARD } from "../src/maps/dust-yard";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";
import { blow } from "./damage-fixtures";
import { NetWorld, type NetClient } from "./lag-fixtures";
import type { Heard } from "./server-fixtures";

/** Team Deathmatch on Dust Yard: the player among bots that fight (nobody dies of it: what is measured is the player's own step; seed picked so bots seldom walk across the player's path after `linePosts` low-prop cover). */
const FIGHT: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [2, 3], seed: 11, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: true, godMode: true } } };
/** Two players and nobody else. */
const PAIR: MatchRecipe = { mode: "sandbox", map: DUST_YARD, bots: [0, 0], seed: 8, options: { players: [{ name: "A", team: 0 }, { name: "B", team: 1 }], rules: { botsAi: false, godMode: true } } };

/** The mark a tick's command carries (its aim's reach, 4..8 m): what a tick was stepped with says which tick it was sampled for. */
const markOf = (tick: number): number => 4 + (tick % 256) / 64;

/** A twitchy player: another way to run, or a stop, every eighth to two thirds of a second; it turns all the while, crouches now and then, and fires in bursts. */
function twitchy(seed: number, fire = true): (tick: number) => Command {
  const rng = new Rng(seed);
  let until = 0;
  let moveX = 0;
  let moveY = 0;
  return (tick) => {
    if (tick >= until) {
      until = tick + rng.int(8, 40);
      const stop = rng.chance(0.15);
      const way = rng.range(0, Math.PI * 2);
      moveX = stop ? 0 : Math.cos(way);
      moveY = stop ? 0 : Math.sin(way);
    }
    return { ...idleCommand(), moveX, moveY, aimAngle: tick * 0.05, aimDist: markOf(tick), buttons: (fire && tick % 40 < 15 ? BUTTON.Fire : 0) | (tick % 300 < 60 ? BUTTON.Crouch : 0) };
  };
}

interface Played {
  /** Ticks the prediction was held to the server's body, and those it had exactly. */
  readonly predicted: number;
  readonly exact: number;
  /** Corrections, smallest first (m): one for each state the prediction was put right against. */
  readonly corrections: number[];
  /** The server's ticks, and of them those made with none of the player's commands after the first two seconds (the link settling). */
  readonly ticks: number;
  readonly held: number;
  /** Ticks stepped with commands sampled for another tick (there must be none), and the marks in the order they were stepped. */
  readonly misplaced: number;
  readonly marks: number[];
  readonly net: ReturnType<NetClient["driver"]["net"]>;
  readonly lost: number;
  readonly resent: number;
}

/** A twitchy player's `seconds` on a link: its own soldier predicted, against the server's. `filtered`: it is sent only what its player may know (a guest's share: nothing of the server's own). */
function play(lag: LagOptions, seconds: number, fps = 60, filtered = false): Played {
  const world = new NetWorld(FIGHT, filtered ? shares(true) : {});
  const sim = world.server.sim;
  const truth = new Map<number, { x: number; y: number }>();
  const marks: number[] = [];
  let me = -1;
  let misplaced = 0;
  let heldEarly = 0;
  let client: NetClient | null = null;
  const step = sim.step.bind(sim);
  sim.step = (commands: CommandSet, actions) => {
    const tick = world.server.steps + 1;
    // Of the player's ticks, those this one runs (server/command-buffer.ts: its own on time; late ones as they come,
    // a few a tick, after waiting for them): each with the mark of the tick it was sampled for.
    const pending = client ? world.server.commandsOf(client.seat)!.pending : 0;
    const given = commands.get(me);
    const ran = given?.steps ?? (given ? [given] : []);
    ran.forEach((c, i) => {
      if (!c) return;
      const of = tick - pending - (ran.length - 1 - i);
      marks.push(of);
      if (c.aimDist !== markOf(of)) misplaced++;
    });
    step(commands, actions);
    // The server's body after the last of the player's ticks it has run.
    const s = sim.soldier(me)!;
    truth.set(tick - pending, { x: s.x, y: s.y });
  };
  const script = twitchy(5);
  client = world.join({ lag, fps, play: (tick) => script(tick) });
  me = client.you;
  const prediction = client.driver.timing!.prediction!;
  const corrections: number[] = [];
  prediction.onCorrection = (metres) => corrections.push(metres);
  const predicted = new Map<number, { x: number; y: number }>();
  world.run(2000);
  heldEarly = world.server.commandsOf(client.seat)!.held;
  world.run(seconds * 1000 - 2000, (c) => {
    if (prediction.body) predicted.set(prediction.tick, { x: prediction.body.x, y: prediction.body.y });
    // (What a correction leaves to be eased in is never a body's width.)
    expect(Math.hypot(c.driver.own?.ox ?? 0, c.driver.own?.oy ?? 0)).toBeLessThan(SNAP);
  });
  let n = 0;
  let exact = 0;
  for (const [tick, p] of predicted) {
    const t = truth.get(tick);
    if (!t) continue;
    n++;
    if (p.x === t.x && p.y === t.y) exact++;
  }
  const out: Played = {
    predicted: n,
    exact,
    corrections: corrections.sort((a, b) => a - b),
    ticks: world.server.steps,
    held: world.server.commandsOf(client.seat)!.held - heldEarly,
    misplaced,
    marks,
    net: client.driver.net(),
    lost: client.link.stats.lost,
    resent: client.link.stats.resent,
  };
  world.close();
  return out;
}

const p99 = (sorted: readonly number[]): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] ?? 0;

/** What every link must show: each tick stepped with its own commands or none, none twice, in order. */
function expectOnceInOrder(p: Played): void {
  expect(p.misplaced).toBe(0);
  expect(p.marks.every((t, i) => i === 0 || t > p.marks[i - 1]!)).toBe(true);
}

describe("the player's own soldier, predicted, against the server's", () => {
  const SECONDS = 40;

  for (const [name, lag] of [
    ["ping 50", { ping: 50 }],
    ["ping 100 ± 10", { ping: 100, jitter: 10 }],
    ["ping 150", { ping: 150 }],
  ] as const) {
    test(`${name}: exact but where another body was bumped; no command late, lost or doubled`, () => {
      const p = play(lag, SECONDS);
      expectOnceInOrder(p);
      expect(p.predicted).toBeGreaterThan(SECONDS * 50);
      // (The network spike had 98–100 % and corrections of up to 54 mm at ping 100: its commands carried no tick.)
      expect(p.exact / p.predicted).toBeGreaterThan(0.99);
      expect(p99(p.corrections)).toBeLessThan(0.001);
      expect(p.held).toBe(0);
      expect(p.net!.ping).toBeGreaterThan(lag.ping - 12);
      expect(p.net!.ping).toBeLessThan(lag.ping + 5);
    }, 60_000);
  }

  test("ping 100 ± 10 with 2 % loss, as datagrams: the repeats make up for every lost command, and the body is as exact as with none lost", () => {
    const p = play({ ping: 100, jitter: 10, loss: 0.02, lanes: "datagram" }, SECONDS);
    expectOnceInOrder(p);
    expect(p.lost).toBeGreaterThan(SECONDS);
    expect(p.exact / p.predicted).toBeGreaterThan(0.99);
    expect(p99(p.corrections)).toBeLessThan(0.001);
    // No command lost: all but a handful of ticks took their own (three messages lost in a row would be one).
    expect(p.held).toBeLessThanOrEqual(3);
  }, 60_000);

  test("ping 100 ± 10 with 2 % loss, on one stream: a lost message stalls the commands behind it — the server waits for them and runs them as they come, and the prediction stays exact", () => {
    const p = play({ ping: 100, jitter: 10, loss: 0.02 }, SECONDS);
    expectOnceInOrder(p);
    expect(p.resent).toBeGreaterThan(SECONDS);
    // A sixth of the ticks were made on a held command here once (the spike: 15 %), every late command dropped: now
    // none is, and the player's ticks are the server's, one for one, as on a clean link.
    expect(p.held).toBe(0);
    expect(p.exact / p.predicted).toBeGreaterThan(0.95);
    // The spike's corrections were 0.6 m at the 99th percentile here, and 120 mm while late commands were dropped.
    expect(p99(p.corrections)).toBeLessThan(0.02);
  }, 60_000);

  test("a guest, sent only what its player may know: as exact — the command the server holds for it is the one it sent last", () => {
    // (A guest's state has no `lastCommand`: the server's own. On a link that loses datagrams some ticks are held all the same.)
    const lag = { ping: 100, jitter: 10, loss: 0.05, lanes: "datagram" } as const;
    const whole = play(lag, 30);
    const guest = play(lag, 30, 60, true);
    expectOnceInOrder(guest);
    expect(guest.held).toBeGreaterThan(0);
    expect(guest.exact / guest.predicted).toBeGreaterThan(0.97);
    expect(guest.exact / guest.predicted).toBeGreaterThan(whole.exact / whole.predicted - 0.02);
    expect(p99(guest.corrections)).toBeLessThan(0.02);
  }, 60_000);

  test("the server's host freezes a second (its dropped ticks are gone for good): the commands' clock stands until the server's has caught up, and the player's keys answer again about as much later", () => {
    const world = new NetWorld(FIGHT);
    const script = twitchy(5);
    const client = world.join({ lag: { ping: 100, jitter: 10 }, play: (tick) => script(tick) });
    const timing = client.driver.timing!;
    const commands = (): { held: number; late: number; refused: number; ack: number } => world.server.commandsOf(client.seat)!;
    world.run(4000);
    const ahead = (): number => timing.commands.time - timing.clock.time(world.ms);
    const usual = ahead();
    world.stalled = true;
    world.run(1000);
    world.stalled = false;
    // A second of the server's ticks is gone but for eight: the client is 56 ticks ahead of it now.
    world.run(400);
    expect(ahead()).toBeGreaterThan(usual + 20);
    // It stood: within a second and a half it is where it should be again (ten times that, were it only slowed) …
    world.run(1200);
    expect(ahead()).toBeLessThan(usual + 5);
    // … and from then on every tick takes its own commands again.
    const before = commands();
    const [held, ack] = [before.held, before.ack];
    world.run(3000);
    expect(commands().held - held).toBeLessThanOrEqual(2);
    expect(commands().ack - ack).toBeGreaterThan(180);
    expect(commands().late).toBeLessThanOrEqual(2);
    expect(timing.prediction!.remembered).toBeLessThan(200);
    expect(ahead()).toBeLessThan(usual + 1.5);
    world.close();
  }, 60_000);

  test("down, nothing is predicted — and nothing piles up: the commands kept for a replay stay few", () => {
    const world = new NetWorld({ ...FIGHT, options: { ...FIGHT.options, rules: { botsAi: true, godMode: false, respawnDelay: 60 } } });
    const script = twitchy(5);
    const client = world.join({ lag: { ping: 100, jitter: 10 }, play: (tick) => script(tick) });
    const prediction = client.driver.timing!.prediction!;
    world.run(1000);
    applyDamage(world.server.sim, client.you, blow({ damage: 500 }));
    world.run(20_000);
    expect(client.replica.soldier(client.you)!.alive).toBe(false);
    expect(prediction.body).toBeNull();
    expect(prediction.remembered).toBeLessThan(200);
    world.close();
  }, 60_000);

  test("at 165 frames a second as at 60: the same exactness, with less lead (a command waits less for its frame)", () => {
    const slow = play({ ping: 100, jitter: 10 }, 20, 60);
    const fast = play({ ping: 100, jitter: 10 }, 20, 165);
    expectOnceInOrder(fast);
    expect(fast.exact / fast.predicted).toBeGreaterThan(0.99);
    expect(fast.held).toBe(0);
    expect(fast.net!.lead).toBeLessThan(slow.net!.lead - 5);
  }, 60_000);
});

/** Two players on links of their own: `a` watches `b`. What `a` draws of `b` each frame against the path the server gave `b`. */
function watch(lag: LagOptions, seconds: number, fps = 60) {
  const world = new NetWorld(PAIR);
  const sim = world.server.sim;
  const [pa, pb] = [twitchy(1, false), twitchy(2, false)];
  const a = world.join({ lag: { ...lag, seed: 11 }, fps, play: (tick) => pa(tick) });
  const b = world.join({ lag: { ...lag, seed: 12 }, fps: 60, phase: 7, play: (tick) => pb(tick) });
  /** Where the server had `b` after each of its ticks. */
  const path = new Map<number, { x: number; y: number }>();
  let top = 0;
  const step = sim.step.bind(sim);
  sim.step = (commands: CommandSet, actions) => {
    const before = sim.soldier(b.you)!;
    const x = before.x;
    const y = before.y;
    step(commands, actions);
    const s = sim.soldier(b.you)!;
    path.set(world.server.steps + 1, { x: s.x, y: s.y });
    top = Math.max(top, Math.hypot(s.x - x, s.y - y) * 64);
  };
  path.set(0, { x: sim.soldier(b.you)!.x, y: sim.soldier(b.you)!.y });
  /** What the server said, less what `a`'s own soldier said of its body (its steps, its stance, its torch: `a` hears those as it predicts them); and those. */
  const truth: Heard[] = [];
  const said: Heard[] = [];
  sim.events.onAny((type, payload, stamp) => {
    const own = BODY_EVENTS.has(type) && (payload as { soldierId: number }).soldierId === a.you;
    (own ? said : truth).push({ type, payload, tick: stamp.tick, seq: stamp.seq });
  });
  const heard: Heard[] = [];
  const mine: Heard[] = [];
  let early = 0;
  let behind = 0;
  a.replica.events.onAny((type, payload, stamp) => {
    if (stamp.seq === PREDICTED) {
      mine.push({ type, payload, tick: stamp.tick, seq: stamp.seq });
      // Its own body's: said ahead of the world's timeline, never behind it.
      if (stamp.tick <= a.replica.state.tick) behind++;
      return;
    }
    heard.push({ type, payload, tick: stamp.tick, seq: stamp.seq });
    // Heard before the state it belongs to was shown?
    if (stamp.tick > a.replica.state.tick) early++;
  });
  let last: { x: number; y: number } | null = null;
  let fastest = 0;
  let stood = 0;
  let frames = 0;
  let off = 0;
  let back = 0;
  let time = -1;
  world.run(2000);
  world.run(seconds * 1000 - 2000, (c) => {
    if (c !== a) return;
    frames++;
    const playout = a.driver.timing!.playout;
    const p = a.drawn(b.you)!;
    if (last) fastest = Math.max(fastest, Math.hypot(p.x - last.x, p.y - last.y) / (c.dt / 1000));
    last = { x: p.x, y: p.y };
    if (playout.room === 0) stood++;
    if (playout.time < time) back++;
    time = playout.time;
    // On the server's path: between where it had the body a tick before the state shown and at it.
    const from = path.get(playout.shown - 1);
    const to = path.get(playout.shown);
    if (from && to) {
      const alpha = a.driver.alpha;
      const x = from.x + (to.x - from.x) * alpha;
      const y = from.y + (to.y - from.y) * alpha;
      if (Math.hypot(p.x - x, p.y - y) > 1e-9) off++;
    }
  });
  /** What `a` heard from the server, less its own soldier's body (the few its server told before the prediction began, or while it was away). */
  const others = (): Heard[] => heard.filter((e) => !(BODY_EVENTS.has(e.type) && (e.payload as { soldierId: number }).soldierId === a.you));
  const out = { top, fastest, stood, frames, off, back, early, behind, heard, others, truth, mine, said, net: a.driver.net()!, world, a, b };
  return out;
}

describe("the others, in the past", () => {
  for (const [name, lag] of [
    ["ping 50", { ping: 50 }],
    ["ping 100 ± 10", { ping: 100, jitter: 10 }],
    ["ping 150", { ping: 150 }],
    ["ping 200 ± 40", { ping: 200, jitter: 40 }],
  ] as const) {
    test(`${name}: a remote body is drawn on the server's path at its own speed, and never stands`, () => {
      const w = watch(lag, 30);
      expect(w.frames).toBeGreaterThan(1500);
      expect(w.off).toBe(0);
      expect(w.back).toBe(0);
      expect(w.stood).toBe(0);
      expect(w.fastest).toBeLessThanOrEqual(w.top * 1.02);
      // About two states behind the newest, and what the jitter asks.
      expect(w.net.behind).toBeGreaterThanOrEqual(31.25);
      expect(w.net.behind).toBeLessThan(31.25 + (lag.jitter ?? 0) / 2 + 12);
      w.world.close();
    }, 60_000);
  }

  test("ping 100 ± 10 with 2 % loss on a stream: the picture stands while a lost state is sent again, then catches up — never past the newest state, never faster than half as fast again", () => {
    const w = watch({ ping: 100, jitter: 10, loss: 0.02 }, 40);
    expect(w.off).toBe(0);
    expect(w.back).toBe(0);
    expect(w.stood).toBeGreaterThan(w.frames * 0.05);
    expect(w.stood).toBeLessThan(w.frames * 0.3);
    expect(w.fastest).toBeGreaterThan(w.top * 1.2);
    expect(w.fastest).toBeLessThanOrEqual(w.top * (1 + PLAY_FASTER) + 1e-6);
    // The buffer is not sized for the stalls: still about two states behind.
    expect(w.net.behind).toBeLessThan(50);
    w.world.close();
  }, 60_000);

  test("the player's own footsteps are heard as its picture makes them: once each, ahead of the world's timeline, and they are the server's own", () => {
    const w = watch({ ping: 100, jitter: 10 }, 20);
    w.world.server.pace(0);
    w.world.run(1500);
    const steps = (list: readonly Heard[]): Heard[] => list.filter((e) => e.type === "step");
    const mine = steps(w.mine);
    const theirs = steps(w.said);
    expect(theirs.length).toBeGreaterThan(40);
    // Heard before the state of their tick was shown (a round trip and the buffer before the server's word)…
    expect(w.behind).toBe(0);
    // … each once: none of the server's own copies came through again (but those of the first ticks, before its first command was predicted).
    expect(w.heard.length - w.others().length).toBeLessThanOrEqual(2);
    expect(w.heard.filter((e) => !w.others().includes(e)).every((e) => e.tick < 20)).toBe(true);
    expect(new Set(mine.map((e) => e.tick)).size).toBe(mine.length);
    // And what was heard is what the server's soldier did, tick for tick and foot for foot (but the last, still ahead of it).
    const key = (e: Heard): string => `${e.tick} ${JSON.stringify(e.payload)}`;
    const made = new Set(theirs.map(key));
    const matched = mine.filter((e) => made.has(key(e))).length;
    expect(matched).toBeGreaterThan(mine.length - 3);
    expect(Math.abs(mine.length - theirs.length)).toBeLessThanOrEqual(2);
    // The other player's footsteps are the world's: heard with the state they belong to.
    expect(steps(w.heard).length).toBeGreaterThan(40);
    expect(w.early).toBe(0);
    w.world.close();
  }, 60_000);

  test("a body taken over: its footsteps are heard without a gap — the server's until the prediction is its own, then the prediction's", () => {
    const world = new NetWorld({ ...FIGHT, bots: [1, 0] });
    const script = twitchy(9, false);
    const me = world.server.players[0]!;
    const client = world.join({ lag: { ping: 100, jitter: 10 }, seat: { soldier: me, operator: true }, play: (tick) => ({ ...script(tick), moveX: 1, moveY: 0.2 }) });
    const mate = world.server.sim.state.soldiers.find((s) => s.isBot)!.id;
    /** The ticks the mate's foot fell on: as the server made them, and as the client heard them (whoever said them). */
    const made: number[] = [];
    const heard: number[] = [];
    world.server.sim.events.on("step", (e, at) => {
      if (e.soldierId === mate) made.push(at.tick);
    });
    client.replica.events.on("step", (e, at) => {
      if (e.soldierId === mate) heard.push(at.tick);
    });
    world.run(3000);
    client.driver.dispatch({ type: "takeControl", from: me, to: mate });
    world.run(6000);
    expect(client.you).toBe(mate);
    world.server.pace(0);
    world.run(1500);
    expect(made.length).toBeGreaterThan(20);
    // Every footfall heard once: none lost between the server's telling and the prediction's, none told twice.
    expect(new Set(heard).size).toBe(heard.length);
    const missing = made.filter((tick) => !heard.includes(tick));
    // (But the last, which the prediction is still ahead of the server with — or the server of it.)
    expect(missing.filter((tick) => tick < made.at(-1)! - 20)).toEqual([]);
    expect(heard.length).toBeGreaterThanOrEqual(made.length - 1);
    world.close();
  }, 60_000);

  test("a client whose frames stop (a hidden tab) still hears its server: no more than two seconds wait to be shown, and it is back in a moment", () => {
    const w = watch({ ping: 100, jitter: 10 }, 6);
    const playout = w.a.driver.timing!.playout;
    w.a.hidden = true;
    let most = 0;
    for (let i = 0; i < 100; i++) {
      w.world.run(100);
      most = Math.max(most, playout.waiting);
    }
    // Ten seconds on: what waited beyond two seconds' worth was shown as it came — in order, each event once.
    expect(most).toBe(PLAY_KEEP);
    expect(w.world.server.steps - playout.shown).toBeLessThan(PLAY_KEEP + 16);
    expect(w.early).toBe(0);
    w.a.hidden = false;
    w.world.run(1000);
    expect(playout.waiting).toBeLessThanOrEqual(4);
    expect(w.world.server.steps - playout.shown).toBeLessThan(12);
    w.world.server.pace(0);
    w.world.run(1500);
    // (While it was away its soldier ran on a held command a moment: those steps were the server's to tell, and it told them.)
    const others = w.others();
    expect(w.heard.length).toBeGreaterThan(others.length);
    expect(others.map((e) => `${e.tick}.${e.seq} ${e.type}`)).toEqual(w.truth.map((e) => `${e.tick}.${e.seq} ${e.type}`));
    // Its commands come for their ticks again (the server held its soldier's last, then let it stand, while it was away).
    expect(w.a.driver.net()!.held).toBe(0);
    w.world.close();
  }, 60_000);

  for (const [name, lag] of [
    ["ping 100 ± 10", { ping: 100, jitter: 10 }],
    ["ping 100 ± 10 with 2 % loss", { ping: 100, jitter: 10, loss: 0.02 }],
  ] as const) {
    test(`${name}: no event is heard before the state it belongs to, and each is heard once, in order, with the server's stamp`, () => {
      const w = watch(lag, 20);
      expect(w.early).toBe(0);
      // The match stands still, and everything on its way arrives and is shown: the client has heard all the server said.
      w.world.server.pace(0);
      w.world.run(1500);
      const stamps = (list: readonly Heard[]): string[] => list.map((e) => `${e.tick}.${e.seq} ${e.type}`);
      expect(w.heard.length).toBeGreaterThan(60);
      // (Its own soldier's footsteps it hears as it predicts them: the test above.)
      expect(stamps(w.others())).toEqual(stamps(w.truth));
      expect(w.early).toBe(0);
      expect(w.a.replica.state.tick).toBe(w.world.server.sim.state.tick);
      w.world.close();
    }, 60_000);
  }
});
