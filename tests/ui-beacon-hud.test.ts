/**
 * Beacon's HUD (client/looks/mode-hud-beacon.ts, ui/beacon-model.ts, client/beacon/marks.ts): what the bar, the
 * light's instruments, the callouts and the markers say of a match, read off the sim as a client knows it — and the
 * menu's entry and setup (its forms, its own dusk, the address Start opens).
 */
import { describe, expect, test } from "bun:test";
import { beaconMarks } from "../src/client/beacon/marks";
import { beaconHud, BEACON_HUD, lightLine } from "../src/client/looks/mode-hud-beacon";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { BEACON_MODE } from "../src/sim/beacon/types";
import { BEACON_QUICK } from "../src/sim/content/beacon";
import { beaconCallout, beaconPanel } from "../src/ui/beacon-model";
import { menuGames } from "../src/ui/shell/games";
import { defaultSetup, matchUrl, setupPlan, setupRows } from "../src/ui/shell/setup";
import { beacon, beaconSim, kill, litSpot, play, put, sides, untilLit } from "./beacon-fixtures";

describe("the bar", () => {
  test("the title, what wins, a tile a team with its score, the clock; the holder's tile says it is in the light", () => {
    const sim = beaconSim();
    const [[a]] = sides(sim, 1);
    untilLit(sim);
    put(a!, litSpot(sim).x, litSpot(sim).y);
    play(sim, 2.1);
    const m = beaconHud(sim.state, a!.id)!;
    expect([m.title, m.goal]).toEqual(["Beacon", "First to 200"]);
    expect(m.scores.map((s) => [s.label, s.value, s.mine, s.note ?? ""])).toEqual([
      ["Raiders", 2, true, "In the light"],
      ["Task Force", 0, false, ""],
    ]);
    expect(m.clock!.seconds).toBeCloseTo(600 - sim.state.time, 5);
    expect(m.banner).toBeNull();
    expect(lightLine(sim.map.data, beacon(sim), sim.state.time)).toMatch(/^[A-Za-z -]+ · moves in 0:5\d$/);
  });

  test("the end: who won and how, the time each side held the light, the podium", () => {
    const sim = beaconSim({ scoreLimit: 3 });
    const [[a], [b]] = sides(sim, 1);
    untilLit(sim);
    put(a!, litSpot(sim).x, litSpot(sim).y);
    kill(sim, b!, a!);
    play(sim, 3.1);
    const banner = beaconHud(sim.state, a!.id)!.banner!;
    expect([banner.title, banner.outcome, banner.detail, banner.look]).toEqual(["Raiders win", "win", "3 – 0 · first to 3", "kit"]);
    expect(banner.facts!.map((f) => f.label)).toEqual(["Raiders in the light", "Task Force in the light"]);
    expect(banner.facts![0]!.value).toBe("0:04");
    expect(banner.podium[0]!.label).toBe("You");
  });

  test("sudden death says so, and shows no clock", () => {
    const sim = beaconSim({ timeLimit: 5 });
    sides(sim, 1);
    play(sim, 5.2);
    const m = beaconHud(sim.state, sim.state.soldiers[0]!.id)!;
    expect([m.goal, m.clock]).toEqual(["Sudden death · the next point wins", null]);
  });
});

describe("the light's instruments", () => {
  test("the bars fill toward the limit; the chip reads the ring for the player's side; the move line; in the light", () => {
    const sim = beaconSim({ scoreLimit: 10 });
    const [[a], [b]] = sides(sim, 1);
    // Before the first light: moving, and where it rises.
    let p = beaconPanel(sim.state, a!.id, sim.map.data)!;
    expect([p.ring.tone, p.ring.text, p.inLight]).toEqual(["moving", "Moving", false]);
    expect(p.move).toMatch(/^Rises at .+ in 0:0\d$/);
    untilLit(sim);
    put(a!, litSpot(sim).x, litSpot(sim).y);
    play(sim, 2.1);
    p = beaconPanel(sim.state, a!.id, sim.map.data)!;
    expect(p.bars.map((x) => [x.fill, x.mine])).toEqual([
      [0.2, true],
      [0, false],
    ]);
    expect([p.ring.tone, p.inLight, p.urgent]).toEqual(["yours", true, false]);
    expect(p.move).toMatch(/^Moves in 0:5\d$/);
    // The other side reads the same ring as theirs; both in it: contested for both.
    expect(beaconPanel(sim.state, b!.id, sim.map.data)!.ring.tone).toBe("theirs");
    put(b!, litSpot(sim).x + 1, litSpot(sim).y);
    play(sim, 0.1);
    expect(beaconPanel(sim.state, b!.id, sim.map.data)!.ring.text).toBe("Contested");
    // The last seconds before the move are urgent, and name where it goes.
    play(sim, beacon(sim).movesAt - sim.state.time - 4);
    p = beaconPanel(sim.state, a!.id, sim.map.data)!;
    expect(p.urgent).toBe(true);
    expect(p.move).toMatch(/^To .+ in 0:0[34]$/);
  });

  test("the callouts, as each side reads the news", () => {
    const map = beaconSim().map.data;
    const e = (what: string, team = -1, spot = 0, next = 2) => ({ what, match: 1, spot, next, team, value: 0, x: 0, y: 0 });
    expect(beaconCallout(e("warn", -1, -1), 0, -1, map)).toEqual({ title: "The beacon rises", line: "at Middle", tone: "move" });
    expect(beaconCallout(e("warn"), 0, -1, map)).toEqual({ title: "The beacon moves", line: "to Middle", tone: "move" });
    expect(beaconCallout(e("taken", 0), 0, -1, map)?.title).toBe("Beacon taken");
    expect(beaconCallout(e("taken", 1), 0, 0, map)?.title).toBe("Beacon lost");
    expect(beaconCallout(e("taken", 1), 0, -1, map)?.title).toBe("They hold the beacon");
    expect(beaconCallout(e("taken", 1), -1, 0, map)?.title).toBe("Beacon taken");
    expect(beaconCallout(e("contested"), 1, 0, map)?.tone).toBe("contested");
    expect(beaconCallout(e("empty"), 0, 0, map)).toBeNull();
  });

  test("the markers: the light's from afar only, the next spot's once told; nothing pulses round them", () => {
    const sim = beaconSim();
    untilLit(sim);
    const at = litSpot(sim);
    expect(beaconMarks(sim, { x: at.x + 2, y: at.y }, sim.state.time)).toEqual([]);
    const far = beaconMarks(sim, { x: at.x + 20, y: at.y }, sim.state.time);
    expect(far.map((m) => [m.kind, m.pulse])).toEqual([["beacon", false]]);
    play(sim, beacon(sim).movesAt - sim.state.time - 5);
    const told = beaconMarks(sim, { x: at.x + 20, y: at.y }, sim.state.time);
    expect(told.map((m) => m.kind)).toEqual(["beacon", "beacon-next"]);
  });
});

describe("the menu", () => {
  test("Beacon is a game of the list, at its own dusk, its forms in the setup; the address and the plan agree", () => {
    const game = menuGames().find((g) => g.id === BEACON_MODE)!;
    expect(MODE_HUDS[BEACON_MODE]).toBe(BEACON_HUD);
    expect([game.title, game.hour, game.link, game.variants?.map((v) => v.id)]).toEqual(["Beacon", 20, true, ["standard", "quick", "long"]]);
    const setup = { ...defaultSetup(game), variant: "quick" };
    expect(setupRows(setup, game)[0]).toMatchObject({ field: "variant", value: "Quick · 100, 5 min" });
    const url = new URL(matchUrl("http://x/?menu=1", setup, game));
    expect([url.searchParams.get("mode"), url.searchParams.get("limit"), url.searchParams.get("minutes"), url.searchParams.has("time")]).toEqual(["beacon", "100", "5", false]);
    expect(setupPlan(setup, game).modeOptions).toEqual({ ...BEACON_QUICK });
  });
});
