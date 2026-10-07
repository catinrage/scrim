/**
 * The weather and the drone's radio (the owner's ask, 2026-10-07: "in a storm or a blizzard, the drone's radio signal
 * is disrupted or its range is shorter"): the environment's mix takes its share off the link's reach (sim/weather-mix.ts
 * RADIO, read by sim/drone/link.ts — the one rule for every pilot), so the drone is lost nearer its pilot; the feed's
 * static and dropouts follow (client/systems/feed-dropout.ts).
 */
import { describe, expect, test } from "bun:test";
import { DROPOUT, FeedDropouts, weatherStatic } from "../src/client/systems/feed-dropout";
import { DRONES } from "../src/sim/content";
import { linkOf, linkView, radioReach } from "../src/sim/drone/link";
import type { EnvSetup } from "../src/sim/environment";
import { RADIO, radioReachOf, weatherSettings, weatherTarget, type WeatherKind } from "../src/sim/weather-mix";
import { TICK_DT } from "../src/sim/types";
import { droneSim, fly, flyFor, launchKit, pilotAt } from "./drone-fixtures";
import { of } from "./sim-fixtures";

const QUAD = DRONES.get("quad");
const share = (weather: WeatherKind, weatherIntensity = 0.8): number => radioReachOf(weatherTarget(weatherSettings({ weather, weatherIntensity })));

/** How far from its pilot (m) a drone flown straight out loses its link, in `env`'s weather. */
function lostAt(env: EnvSetup): number {
  const sim = droneSim({ env });
  const s = pilotAt(sim, 5.5, 12.5);
  const e = launchKit(sim, s);
  flyFor(sim, s, fly(s, 0, 0), 3);
  for (let t = 0; t < 14; t += TICK_DT) {
    const at = Math.hypot(e.x - s.x, e.y - s.y, e.z - 0.85);
    if (of(flyFor(sim, s, fly(s, 1, 0), TICK_DT), "drone").some((d) => d.what === "lost")) return at;
  }
  throw new Error("never lost");
}

describe("the weather's cut of a radio link", () => {
  test("clear air cuts nothing; a storm or a blizzard about half; heavy rain or snow a tenth; never more than RADIO.most", () => {
    expect(share("clear")).toBe(1);
    expect(share("mist")).toBe(1);
    expect(share("storm")).toBeCloseTo(0.5, 1);
    expect(share("blizzard")).toBeCloseTo(0.52, 1);
    expect(share("rain")).toBeCloseTo(0.92, 2);
    expect(share("snow")).toBeCloseTo(0.92, 2);
    expect(share("windy")).toBeGreaterThan(0.9);
    expect(share("storm", 0.5)).toBeGreaterThan(share("storm", 1));
    expect(radioReachOf({ rain: 1, snow: 1, mist: 1, storm: 1, overcast: 1, windX: 40, windY: 0 })).toBe(1 - RADIO.most);
    expect(radioReach(null)).toBe(1);
  });

  test("the link's reach is the range the weather leaves, walls taken off after", () => {
    const sim = droneSim();
    const view = linkOf(sim.map, QUAD, 20, 20, 0.85, 40, 20, 10, linkView(), 0.5);
    expect([view.reach, view.weather]).toEqual([QUAD.range * 0.5, 0.5]);
    // 31 m out: clear in clear air, gone in weather that leaves half the reach.
    expect(linkOf(sim.map, QUAD, 20, 20, 0.85, 50, 20, 10, linkView()).quality).toBe(1);
    expect(linkOf(sim.map, QUAD, 20, 20, 0.85, 50, 20, 10, linkView(), 0.5).quality).toBe(0);
  });

  test("in a storm the drone is lost about half as far out as in clear air", () => {
    const clear = lostAt({});
    const storm = lostAt({ weather: { weather: "storm" } });
    expect(clear).toBeGreaterThan(QUAD.range);
    expect(clear).toBeLessThan(QUAD.range + 8);
    expect(storm).toBeGreaterThan(QUAD.range * share("storm"));
    expect(storm).toBeLessThan(QUAD.range * share("storm") + 8);
  });
});

describe("the feed", () => {
  test("a clear link never drops out; a weak one does, more often the weaker; the weather grains it anywhere", () => {
    const count = (signal: number): number => {
      const d = new FeedDropouts(7);
      let out = 0;
      for (let i = 0; i < 60 * 20; i++) if (d.step(signal, 1 / 60)) out++;
      return out;
    };
    expect(count(1)).toBe(0);
    expect(count(DROPOUT.below)).toBe(0);
    expect(count(0.3)).toBeGreaterThan(0);
    expect(count(0.05)).toBeGreaterThan(count(0.3));
    expect(weatherStatic(1)).toBe(0);
    expect(weatherStatic(share("storm"))).toBeGreaterThan(0.25);
  });
});
