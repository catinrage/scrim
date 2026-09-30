/**
 * What the soldiers wear, as drawn (client/kit-worn.ts): a mask pulled on and
 * off over its toggle, night vision tipped down with its lenses lit once the
 * flip is done, a bandage's wrap winding on with its channel and staying till
 * the soldier respawns — and the two floats the soldier shader unpacks them
 * from (render/glsl/entity-soldier-worn.ts wornOf, mirrored here).
 */
import { describe, expect, test } from "bun:test";
import { KitWorn, packKit, wornKit } from "../src/client/kit-worn";
import { BUTTON } from "../src/sim/command";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, hold, rangeSim, runTicks } from "./sim-fixtures";

/** wornOf, as the shader does it (thermal goggles' glow comes back + 2). */
function kitOf(z: number, w: number): [number, number, number, number] {
  const gz = Math.floor(z / 256 + 1e-4);
  const gw = Math.floor(w / 256 + 1e-4);
  const th = gw >= 255.5 ? 1 : 0;
  return [(z - gz * 256) / 255, gz > 0.5 ? 1 + (gz - 1) / 254 : 0, (gw - 256 * th) / 255 + 2 * th, (w - gw * 256) / 255];
}

const ticks = (s: number): number => Math.round(s / TICK_DT);

describe("the worn kit as drawn", () => {
  test("packs into two floats and back, to a 255th", () => {
    for (const kit of [
      [0, 0, 0, 0],
      [1, 2, 1, 1],
      [0.5, 1, 0, 0.25],
      [0.2, 1.7, 0.6, 0.9],
      [1, 2, 1, 1, 1],
      [0.3, 1.4, 0.7, 0, 1],
    ]) {
      const p = packKit(kit, [0, 0, 0, 0]);
      expect(p.slice(0, 2)).toEqual([0, 0]);
      const back = kitOf(p[2]!, p[3]!);
      // Thermal goggles (kit[4]): their glow comes back over 2 (the shader's dark lens).
      const want = [kit[0]!, kit[1]!, kit[2]! + 2 * (kit[4] ?? 0), kit[3]!];
      for (let i = 0; i < 4; i++) expect(Math.abs(back[i]! - want[i]!)).toBeLessThan(1 / 250);
    }
  });

  test("a mask comes up over the face as it is pulled on; goggles tip down, and light only once they are down", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, "gas-mask");
    sim.give(s.id, "night-vision");
    const kit = [0, 0, 0, 0, 0];
    expect(wornKit(s, kit)).toEqual([0, 1, 0, 0, 0]);
    runTicks(sim, ticks(0.45), (i) => new Map([[s.id, cmd(i === 0 ? { equip: 0 } : {})]]));
    const half = wornKit(s, kit)[0]!;
    expect(half).toBeGreaterThan(0.1);
    expect(half).toBeLessThan(0.9);
    runTicks(sim, ticks(0.6));
    expect(wornKit(s, kit)[0]).toBe(1);
    runTicks(sim, ticks(0.3), (i) => new Map([[s.id, cmd(i === 0 ? { equip: 1 } : {})]]));
    expect(wornKit(s, kit)[1]).toBeGreaterThan(1.2);
    expect(kit[2]).toBe(0);
    runTicks(sim, ticks(0.3));
    expect(wornKit(s, kit).slice(1, 3)).toEqual([2, 1]);
    // Thermal goggles in their place: drawn the same, their lens the thermal one.
    sim.give(s.id, "thermal");
    expect(wornKit(s, kit)).toEqual([1, 1, 0, 0, 1]);
  });

  test("a bandage winds its wrap on as it is used, and it stays till the soldier respawns", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    const worn = new KitWorn();
    const off = worn.follow((type, fn) => sim.events.on(type, fn));
    sim.give(s.id, "bandage");
    s.drawTimer = 0;
    const kit = [0, 0, 0, 0];
    hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 1);
    expect(worn.pack(s, kit)[3]).toBeCloseTo(0.5, 1);
    hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 1.1);
    expect(worn.pack(s, kit)[3]).toBe(1);
    expect(worn.count).toBe(1);
    // Back from the dead: its spawn.
    sim.events.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: 0 });
    expect(worn.pack(s, kit)[3]).toBe(0);
    off();
  });
});
