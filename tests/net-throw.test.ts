/**
 * A grenade thrown on a link that takes time (client/net/prediction-stand-ins.ts; docs/plan M8.6): it leaves the
 * hand on the frame of the throw — a stand-in on the arc the throw predicts — and the picture goes over to the
 * server's own grenade without a jump.
 *
 * - the throw is heard, and a grenade is in the picture, on the frame the prediction makes it; the server makes its
 *   own a way's time later, and it is shown a round trip and the buffer after the throw;
 * - from the throw until the server's grenade goes off the picture holds exactly one grenade of the player's — the
 *   stand-in, then the server's own drawn where the stand-in is, then the server's own as it is;
 * - its drawn path has no jump and never goes back: it flies a little slower than it truly does while it is ahead,
 *   and its pace comes back to the true one without a step;
 * - a throw the server never made is taken back: its stand-in is gone when no word of the server's comes.
 */
import { describe, expect, test } from "bun:test";
import { shares } from "../src/client/listen";
import { STAND_IN_IDS } from "../src/client/net/prediction-stand-ins";
import { STAND_IN_PACE, STAND_IN_WAIT } from "../src/client/net/tuning";
import { PREDICTED } from "../src/client/replica-driver";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import type { Soldier } from "../src/sim/state";
import { NetWorld, type NetClient } from "./lag-fixtures";
import { RANGE_DEF } from "./sim-fixtures";

const RECIPE: MatchRecipe = { mode: "sandbox", map: RANGE_DEF, bots: [0, 0], seed: 4, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false, spawnProtection: 0, infiniteAmmo: false } } };
/** The grenades' category (key 4). */
const GRENADES = 3;
/** The server ticks of the script: the belt is raised, the pin pulled and held, and let go. */
const [RAISE, PIN, THROW] = [150, 200, 232];

/** One frame of the picture: the player's grenades in it, and where the first is drawn. */
interface Frame {
  readonly ms: number;
  readonly ids: readonly number[];
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Something of the player's is drawn ahead of the world this frame. */
  readonly ahead: boolean;
}

interface Thrown {
  readonly world: NetWorld;
  readonly client: NetClient;
  readonly me: () => Soldier;
  readonly mine: () => Soldier;
  /** What the client's listeners heard, in order: `type who thing`. */
  readonly heard: string[];
  readonly at: Map<string, number>;
  readonly frames: Frame[];
  /** The server's own grenade's id, once it has thrown (-1: not). */
  real: number;
}

/**
 * A player on the range with its belt, who pulls a pin and throws nine metres east — on a link of ping 100 ± 10,
 * drawing `fps` frames a second. `guest`: it is sent what a dedicated server sends a client — its player's share
 * alone, the others' and the world's things at their precision.
 */
function thrower(fps = 60, guest = false): Thrown {
  const world = new NetWorld(RECIPE, guest ? { ...shares(true), known: true, precise: true } : {});
  const sim = world.server.sim;
  const id = world.server.players[0]!;
  sim.dispatch({ type: "teleport", id, x: 10.5, y: 4.5 });
  const play = (tick: number): Command => ({ ...idleCommand(0), aimDist: 9, slot: tick === RAISE ? GRENADES : -1, buttons: tick >= PIN && tick < THROW ? BUTTON.Fire : 0 });
  const client = world.join({ lag: { ping: 100, jitter: 10, seed: 7 }, fps, play });
  const t: Thrown = { world, client, me: () => sim.soldier(id)!, mine: () => client.replica.soldier(id)!, heard: [], at: new Map(), frames: [], real: -1 };
  sim.events.on("throw", (e) => {
    t.real = e.grenadeId;
    t.at.set("server throw", world.ms);
  });
  client.replica.events.onAny((type, payload, stamp) => {
    if (!["pin", "throw", "entity", "entityEnd"].includes(type)) return;
    const thing = (payload as { grenadeId?: number; entityId?: number }).grenadeId ?? (payload as { entityId?: number }).entityId;
    const key = `${type} ${stamp.seq === PREDICTED ? "predicted" : "server"}${thing === undefined ? "" : thing >= STAND_IN_IDS ? " stand-in" : " own"}`;
    t.heard.push(key);
    if (!t.at.has(key)) t.at.set(key, world.ms);
  });
  return t;
}

/** Run `ms`, noting each of the client's frames. */
function watch(t: Thrown, ms: number): void {
  const id = t.client.you;
  t.world.run(ms, (c) => {
    const mine = c.replica.state.entities.filter((e) => e.kind === "projectile" && e.owner === id);
    const e = mine[0];
    const p = e ? c.interp.pose(e.id, e.x, e.y, e.z, e.angle, c.driver.alpha, { x: 0, y: 0, z: 0, angle: 0 }) : { x: 0, y: 0, z: 0 };
    t.frames.push({ ms: t.world.ms, ids: mine.map((o) => o.id), x: p.x, y: p.y, z: p.z, ahead: c.driver.ahead !== null });
  });
}

const belt = (s: Readonly<Soldier>): number => s.items.find((it) => it.def === "he")?.count ?? 0;

describe("a grenade thrown at ping 100 ± 10", () => {
  for (const [fps, guest] of [
    [60, false],
    [165, false],
    [60, true],
  ] as const) {
    test(`at ${fps} frames a second${guest ? ", a dedicated server's guest" : ""}: it leaves the hand on the frame of the throw, and the picture goes over to the server's own with no jump`, () => {
      const t = thrower(fps, guest);
      t.world.run(3000);
      const had = belt(t.me());
      watch(t, 4000);
      const at = (key: string): number => t.at.get(key) ?? Number.NaN;
      // What was heard, in order: the pin and the throw at once, the stand-in come and gone, the server's own.
      expect(t.heard).toEqual(["pin predicted", "entity predicted stand-in", "throw predicted stand-in", "entity server own", "entityEnd predicted stand-in", "entityEnd server own"]);
      // The server made the throw a way's time and a little after the player saw it, and its grenade was shown a
      // round trip and the buffer after — which is how late the grenade would have left the hand.
      const thrown = at("throw predicted stand-in");
      expect(at("server throw") - thrown).toBeGreaterThan(40);
      expect(at("server throw") - thrown).toBeLessThan(110);
      expect(at("entity server own") - thrown).toBeGreaterThan(110);
      expect(at("entity server own") - thrown).toBeLessThan(200);
      // From the throw until the server's grenade is gone: one grenade of the player's in the picture, every frame.
      const gone = at("entityEnd server own");
      const flight = t.frames.filter((f) => f.ms >= thrown && f.ms < gone);
      expect(flight.length).toBeGreaterThan(fps);
      expect(flight.filter((f) => f.ids.length !== 1)).toEqual([]);
      // The stand-in until the server's own is shown; the server's own from then.
      const shown = flight.findIndex((f) => f.ids[0] === t.real);
      expect(shown).toBeGreaterThan(0);
      expect(flight.slice(0, shown).every((f) => f.ids[0]! >= STAND_IN_IDS)).toBe(true);
      expect(flight.slice(shown).every((f) => f.ids[0] === t.real)).toBe(true);
      // It left the hand at once: within its first frame it is by the thrower, a metre and a half up.
      expect(Math.hypot(flight[0]!.x - 10.5, flight[0]!.y - 4.5)).toBeLessThan(0.3);
      expect(flight[0]!.z).toBeGreaterThan(1);
      // Its path, frame to frame: never back, and never further than it flies in a frame — no jump as the server's
      // own takes the stand-in's place, none as the picture goes over to it.
      const dt = 1 / fps;
      const speeds: number[] = [];
      for (let i = 1; i < flight.length; i++) {
        const [a, b] = [flight[i - 1]!, flight[i]!];
        const step = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        speeds.push(step / dt);
        // (Back by a hair's breadth at most: the few millimetres left between the two as the picture goes over.)
        expect(b.x - a.x).toBeGreaterThan(-0.01);
        expect(step).toBeLessThan(10.5 * dt);
      }
      // While it is ahead of the world it flies slower than it truly does (the throw is 8.4 m/s), and its pace comes
      // back to the true one without a step: from frame to frame its speed changes by what gravity and the pace's
      // easing change it, a few per cent — until it lands (the first second of its flight).
      const over = flight.findIndex((f, i) => i > shown && !f.ahead);
      expect(over).toBeGreaterThan(shown);
      const first = speeds.slice(1, Math.round(fps * 0.9));
      for (let i = 1; i < first.length; i++) expect(Math.abs(first[i]! - first[i - 1]!) / first[i]!).toBeLessThan(0.08 * (60 / fps) + 0.02);
      const early = speeds.slice(1, shown - 1);
      for (const v of early) {
        expect(v).toBeGreaterThan(8.4 * STAND_IN_PACE * 0.9);
        expect(v).toBeLessThan(8.4 * STAND_IN_PACE * 1.1);
      }
      // The picture went over within a second and a half of the throw, and from then draws the server's own as it is.
      expect(flight[over]!.ms - thrown).toBeLessThan(1500);
      expect(flight.slice(over).every((f) => !f.ahead)).toBe(true);
      // The belt: one fewer on the frame of the throw, and the server's count is the same.
      expect([belt(t.mine()), belt(t.me())]).toEqual([had - 1, had - 1]);
      t.world.close();
    }, 60_000);
  }

  test("a throw the server never made is taken back: the stand-in is gone when no word of the server's comes, and the grenade is on the belt again", () => {
    const t = thrower();
    t.world.run(3000);
    const had = belt(t.me());
    // On the server the pin is back in as the hand lets go (set by hand: the client cannot know).
    const sim = t.world.server.sim;
    const step = sim.step.bind(sim);
    sim.step = (commands, actions) => {
      if (t.world.server.steps + 1 === THROW) t.me().grenadeHold = 0;
      step(commands, actions);
    };
    watch(t, 3000);
    expect(t.real).toBe(-1);
    expect(t.heard).toEqual(["pin predicted", "entity predicted stand-in", "throw predicted stand-in", "entityEnd predicted stand-in"]);
    const thrown = t.at.get("throw predicted stand-in")!;
    const taken = t.at.get("entityEnd predicted stand-in")!;
    // It flew for as long as a stand-in waits for the server's word, and no longer.
    expect(taken - thrown).toBeGreaterThan(STAND_IN_WAIT * 1000 - 20);
    expect(taken - thrown).toBeLessThan(STAND_IN_WAIT * 1000 + 60);
    expect(t.frames.filter((f) => f.ms >= thrown && f.ms < taken).every((f) => f.ids.length === 1 && f.ids[0]! >= STAND_IN_IDS)).toBe(true);
    expect(t.frames.filter((f) => f.ms > taken + 20).every((f) => f.ids.length === 0 && !f.ahead)).toBe(true);
    // The grenade is on the belt, by the server's word.
    expect([belt(t.mine()), belt(t.me())]).toEqual([had, had]);
    t.world.close();
  }, 60_000);
});
