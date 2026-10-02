/**
 * The server's path changes nothing (docs/plan principle 1; M7's acceptance):
 * a match driven through a `MatchServer` and a loopback link that puts every
 * message through a JSON round trip — the commands up, the states and events
 * down — reaches the state hashes the same commands reach on a plain `Sim`.
 * Every golden script, and a bot match on Dust Valley; and on the way:
 *
 * - the client's replica is the server's state after every tick (the same
 *   canonical hash), though it was never stepped;
 * - every event is heard on the replica once, in order, with the stamp the
 *   server's sim gave it — the events a plain sim's listeners hear.
 *
 * The golden master itself (tests/golden) is untouched: it is the server's.
 */
import { describe, expect, test } from "bun:test";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { hashValue } from "../src/sim/hash";
import { createMatch } from "../src/sim/recipe";
import { Sim, type CommandSet } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { SCRIPTS } from "./golden";
import type { Scene, Script } from "./golden/recorder";
import { hear, serve, type Heard } from "./server-fixtures";

/** The longest script is a minute and a half of bots fighting. */
const TIMEOUT_MS = 120_000;

function sceneOf(script: Script): Scene {
  let made: Sim | null = null;
  const scene = script.build((map, opts) => (made = new Sim(map, opts)));
  if (scene.sim !== made) throw new Error(`${script.name}: build() must return the sim start() made`);
  return scene;
}

interface Step {
  readonly hash: number;
  /** Every event handed out since the step before: a script's sandbox actions', then the tick's. */
  readonly events: readonly Heard[];
}

/** The script on a plain sim: the state's hash after every step, and what its listeners heard on the way to it. */
function plain(script: Script): Step[] {
  const scene = sceneOf(script);
  const steps: Step[] = [];
  let events: Heard[] = [];
  hear(scene.sim, () => events);
  for (let t = 1; t <= script.ticks; t++) {
    scene.sim.step(scene.commands(t));
    steps.push({ hash: scene.sim.stateHash(), events });
    events = [];
  }
  return steps;
}

const same = (a: Heard, b: Heard): boolean => a.type === b.type && a.tick === b.tick && a.seq === b.seq && hashValue(a.payload) === hashValue(b.payload);

/**
 * The script through a server, its one client's driver and a loopback that copies every message (`copy`): where it
 * first parts from the plain run, or null. The script's own sandbox actions are a host's: taken on the server's sim
 * as each tick's commands are asked for.
 */
function throughServer(script: Script, want: readonly Step[], copy: "json" | "clone", states: "delta" | "full"): string | null {
  const scene = sceneOf(script);
  const { server, driver, replica, link } = serve({ sim: scene.sim, players: [] }, { link: { copy }, states, seat: { operator: true } });
  let events: Heard[] = [];
  hear(replica, () => events);
  if (replica.stateHash() !== scene.sim.stateHash()) return "the replica differs from the server before the first tick";
  for (let t = 1; t <= script.ticks; t++) {
    const step = want[t - 1]!;
    let asked = 0;
    const made = driver.advance(TICK_DT, (): CommandSet => {
      asked++;
      return scene.commands(t);
    });
    if (made !== 1 || asked !== 1) return `tick ${t}: ${made} ticks made, the commands asked for ${asked} times`;
    if (server.sim.stateHash() !== step.hash) return `the server's state differs from the plain sim's after tick ${t}`;
    if (replica.stateHash() !== step.hash) return `the replica differs from the server after tick ${t}`;
    if (replica.state.tick !== scene.sim.state.tick) return `the replica is at tick ${replica.state.tick} after tick ${t}`;
    if (events.length !== step.events.length) return `tick ${t}: ${events.length} events heard on the replica, ${step.events.length} on the plain sim`;
    for (let i = 0; i < events.length; i++) {
      if (!same(events[i]!, step.events[i]!)) return `tick ${t}, event ${i}: ${JSON.stringify(events[i])} heard on the replica, ${JSON.stringify(step.events[i])} on the plain sim`;
    }
    events = [];
  }
  // A message a tick each way, at least (the commands up, the state down), and every one went through the copy.
  if (link.stats.up < script.ticks || link.stats.down < script.ticks) return `only ${link.stats.up} messages up and ${link.stats.down} down`;
  if (replica.world.verify().length > 0) return `the replica's world is not sound: ${replica.world.verify().join("; ")}`;
  driver.close();
  return null;
}

describe("every golden script through the server and a loopback that round-trips every message", () => {
  for (const script of SCRIPTS) {
    test(
      `${script.name}: the plain sim's hash after every tick, on the server and on the replica; every event once, in order, stamped`,
      () => {
        const want = plain(script);
        expect(want).toHaveLength(script.ticks);
        expect(throughServer(script, want, "json", "delta")).toBeNull();
      },
      TIMEOUT_MS,
    );
  }

  test(
    "as whole states, and through a structured clone: the same (the three shortest scripts and a fight)",
    () => {
      const short = [...SCRIPTS].sort((a, b) => a.ticks - b.ticks).slice(0, 3);
      for (const script of [...short, SCRIPTS.find((s) => s.name === "flash-bots")!]) {
        const want = plain(script);
        expect({ script: script.name, parted: throughServer(script, want, "json", "full") }).toEqual({ script: script.name, parted: null });
        expect({ script: script.name, parted: throughServer(script, want, "clone", "delta") }).toEqual({ script: script.name, parted: null });
      }
    },
    TIMEOUT_MS,
  );
});

describe("a bot match on Dust Valley through the server", () => {
  test(
    "eight against eight for forty seconds, at night in the rain: the plain sim's hash after every tick, the replica the server's equal",
    () => {
      const recipe = { mode: "tdm", map: DUST_VALLEY, bots: [8, 8], seed: 0xb07, options: { hour: 21, moonlight: 0.4, weather: { weather: "rain" as const } } };
      const TICKS = 64 * 40;
      const none: CommandSet = new Map();
      const alone = createMatch(recipe).sim;
      const hashes: number[] = [];
      let fought = 0;
      alone.events.on("shot", () => fought++);
      for (let t = 0; t < TICKS; t++) {
        alone.step(none);
        hashes.push(alone.stateHash());
      }
      expect(fought).toBeGreaterThan(50);
      const { server, driver, replica, link } = serve(recipe, { link: { copy: "json" } });
      let heard = 0;
      replica.events.on("shot", () => heard++);
      for (let t = 0; t < TICKS; t++) {
        driver.advance(TICK_DT, () => none);
        if (server.sim.stateHash() !== hashes[t]) throw new Error(`the server's state differs from the plain sim's after tick ${t + 1}`);
        if (replica.stateHash() !== hashes[t]) throw new Error(`the replica differs from the server after tick ${t + 1}`);
      }
      expect(heard).toBe(fought);
      // What went down the link: a small part of what whole states would have been.
      const whole = JSON.stringify(server.sim.state).length;
      expect(link.stats.downChars / TICKS).toBeLessThan(whole * 0.2);
      driver.close();
    },
    TIMEOUT_MS,
  );
});
