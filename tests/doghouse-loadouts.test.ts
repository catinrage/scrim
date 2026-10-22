/** Doghouse's starting kit and deployment preserve exactly the items the player chose. */
import { expect, test } from "bun:test";
import { DOGHOUSE } from "../src/maps/doghouse";
import { BUTTON } from "../src/sim/command";
import { createMatch } from "../src/sim/recipe";
import { example, hostOn, run } from "./script-host-fixtures";

async function scene() {
  const { sim } = createMatch({ mode: "elimination", map: DOGHOUSE, bots: [1, 1], seed: 0xd096, options: { rules: { botsAi: false }, modeOptions: { scoreLimit: 0, rounds: 0, freezeTime: 0.5, roundTime: 0 } } });
  for (const s of sim.state.soldiers) s.isBot = false;
  const h = await hostOn(sim, [example("doghouse.ts")]);
  const bag = sim.state.scripts!.bags.doghouse!;
  const cells = bag.data.cells as unknown as { x: number; y: number; weapon: string; pickup: number }[];
  return { ...h, bag, cells };
}

test("each side starts with a knife and its sidearm", async () => {
  const h = await scene();
  try {
    for (const s of h.sim.state.soldiers) {
      expect(s.items.map((it) => it.def).sort()).toEqual(["knife", s.team === 0 ? "glock-18" : "usp-s"].sort());
    }
  } finally { h.host.close(); }
});

for (const choice of ["pad", "timeout"]) test(`${choice} deployment does not grant an uncollected item or a random weapon`, async () => {
  const h = await scene();
  try {
    const s = h.sim.state.soldiers[0]!;
    const cell = h.cells[h.bag.soldiers[String(s.id)]!.cell as number]!;
    const before = structuredClone(s.items);
    if (choice === "pad") h.sim.dispatch({ type: "teleport", id: s.id, x: cell.x + 2, y: cell.y });
    run(h.sim, choice === "pad" ? 1 : 64 * 13);
    expect(h.bag.soldiers[String(s.id)]!.stage).toBe("arena");
    expect(s.items).toEqual(before);
  } finally { h.host.close(); }
});

test("an equipment draw adds only the equipment, without a hidden gun", async () => {
  const h = await scene();
  try {
    const s = h.sim.state.soldiers[0]!;
    const index = h.cells.findIndex((c) => c.weapon === "juggernaut");
    expect(index).toBeGreaterThanOrEqual(0);
    const cell = h.cells[index]!;
    h.bag.soldiers[String(s.id)]!.cell = index;
    run(h.sim, 64);
    h.sim.dispatch({ type: "teleport", id: s.id, x: cell.x + 1, y: cell.y });
    h.sim.step(new Map([[s.id, { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 0, slot: -1, buttons: BUTTON.Use }]]));
    run(h.sim, 1);
    expect(s.items.map((it) => it.def).sort()).toEqual(["knife", s.team === 0 ? "glock-18" : "usp-s", "juggernaut"].sort());
  } finally { h.host.close(); }
});
