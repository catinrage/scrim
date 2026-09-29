/**
 * The world under every golden script (foundation §6: `verify()` of the hash
 * every tick in soaks): guns, the knife, dummies, switching with drops,
 * pickups and a rack refilling, respawns and a reset, the grenade yard, HE
 * pushes, smoke, flashbangs on bots and the 90 s fight — after each tick the
 * spatial hash must match a fresh build, and the store and roster stay in id
 * order with nothing dead between ticks.
 */
import { describe, expect, test } from "bun:test";
import { SCRIPTS } from "./golden";
import type { StartSim } from "./golden/recorder";
import { Sim } from "../src/sim/sim";

describe("the world through every golden script", () => {
  for (const script of SCRIPTS) {
    test(`${script.name}: the hash is sound after every tick`, () => {
      const start: StartSim = (map, opts) => new Sim(map, opts);
      const scene = script.build(start);
      let checked = 0;
      for (let t = 1; t <= script.ticks; t++) {
        scene.sim.step(scene.commands(t));
        const problems = scene.sim.world.verify();
        if (problems.length > 0) throw new Error(`${script.name}, tick ${t}: ${problems.slice(0, 5).join("; ")}`);
        if (scene.sim.state.entities.some((e) => e.dead)) throw new Error(`${script.name}, tick ${t}: a dead entity outlived its tick`);
        checked++;
      }
      expect(checked).toBe(script.ticks);
    });
  }
});
