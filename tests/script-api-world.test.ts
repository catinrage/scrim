/**
 * The API's world (M10 SC3, layer 3: src/script/guest/world.ts over src/script/host/natives/world.ts): the map, its
 * things by number, lines of sight, weapons, vehicles and placements put down, and zones of the script's own that
 * the zone hooks hear.
 */
import { describe, expect, test } from "bun:test";
import { hostedMatch, run, source } from "./script-host-fixtures";

const RECIPE = { mode: "tdm", map: "dust-yard", bots: [1, 1], seed: 0x77, options: { rules: { botsAi: false } } } as const;

async function probe(body: string, ticks = 3): Promise<{ out: Record<string, unknown>; sim: import("../src/sim/sim").Sim }> {
  const code = `import * as s from "scrim"; const { players, world, store, hook } = s; const out = {};
    ${body}; store.set("out", out);`;
  const h = await hostedMatch(RECIPE, [source("probe", code)]);
  run(h.sim, ticks);
  const errors = h.lines().filter((l) => l.includes(" error: "));
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return { out: h.sim.state.scripts!.bags.probe!.data.out as Record<string, unknown>, sim: h.sim };
}

describe("the world", () => {
  test("the map: its id, size, spawns by team, the zones of its regions", async () => {
    const { out, sim } = await probe(`const m = world.map(); Object.assign(out, { id: m.id, width: m.width, height: m.height, teams: m.spawns.length, first: m.spawns[0][0] });`);
    const m = sim.map.data;
    expect(out).toEqual({ id: "dust-yard", width: m.w, height: m.h, teams: 2, first: { x: m.spawns.find((s) => s.team === 0)!.x, y: m.spawns.find((s) => s.team === 0)!.y } });
  });

  test("authored region geometry is available to a script as data", async () => {
    const h = await hostedMatch({ ...RECIPE, map: "doghouse" }, [source("regions", `import { world, store } from "scrim"; store.set("entries", world.map().regions.filter((r) => r.name.startsWith("Doghouse entry")));`)]);
    try {
      expect(h.sim.state.scripts!.bags.regions!.data.entries).toEqual([
        { kind: "callout", name: "Doghouse entry 0", team: 0, x: 10, y: 46, angle: 0, w: 8, h: 26, radius: 0 },
        { kind: "callout", name: "Doghouse entry 1", team: 1, x: 74, y: 46, angle: 0, w: 8, h: 26, radius: 0 },
      ]);
    } finally { h.host.close(); }
  });

  test("things: put down, found by kind and by place, moved, taken away; what cannot lie loose is refused", async () => {
    const { out, sim } = await probe(`
      const id = world.spawnItem("ak47", 10.5, 8.5); const e = world.entity(id);
      Object.assign(out, { kind: e.kind, def: e.def, at: [e.x, e.y], owner: e.owner, listed: world.entities("pickup").some((x) => x.id === id), near: world.near(10.5, 8.5, 0.5, "pickup").map((x) => x.id)[0] === id });
      out.moved = e.moveTo(12.5, 8.5); out.after = [e.x, e.y];
      out.claws = world.spawnItem("hollow-claws", 10, 8); out.nothing = world.spawnItem("no-such-thing", 10, 8);
      out.vehicle = world.entity(world.spawnVehicle("pickup", 30.5, 20.5, 0))?.kind;
      out.placed = world.place("mg", 20.5, 12.5, 0);
      out.removed = e.remove(); out.gone = e.exists;`);
    expect(out).toEqual({ kind: "pickup", def: "ak47", at: [10.5, 8.5], owner: -1, listed: true, near: true, moved: true, after: [12.5, 8.5], claws: -1, nothing: -1, vehicle: "vehicle", placed: true, removed: true, gone: false });
    expect(sim.state.entities.some((e) => e.kind === "vehicle")).toBe(true);
  });

  test("lines of sight: across open ground, and not through the map's walls", async () => {
    const { out } = await probe(`out.open = world.lineOfSight(4.5, 39.5, 9.5, 37.5); out.wall = world.lineOfSight(5, 5, -5, 5);`);
    expect(out).toEqual({ open: true, wall: false });
  });

  test("a zone of the script's own: a player put onto it enters it, as the zone hooks hear (\"script:<id>\"); taken away, it is gone", async () => {
    const code = `
      world.zone("pad", { x: 10.5, y: 8.5, r: 1.5 });
      const crossed = [];
      hook("zoneEnter", (z) => { if (z.zone.startsWith("script:")) { crossed.push(z.zone); store.set("crossed", crossed); } });
      s.after(2 / 64, () => players.all()[0].teleport(10.5, 8.5));
      s.after(5 / 64, () => { out.unzoned = world.unzone("pad"); store.set("out", out); });`;
    const { sim } = await probe(code, 8);
    const bag = sim.state.scripts!.bags.probe!.data;
    expect(bag.crossed).toEqual(["script:pad"]);
    expect((bag.out as Record<string, unknown>).unzoned).toBe(true);
    expect(sim.state.scripts!.zones).toEqual([]);
  });
});
