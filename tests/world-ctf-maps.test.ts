/**
 * The maps Capture the Flag is played on (sim/ctf/map.ts `ctfMapProblems`; src/maps/modes.ts CTF_MODES): every map that
 * offers the mode marks out a base for either side — its stand on open floor clear of the props, the two apart and
 * joined by a way a bot can walk —, and a match made on it puts each team's flag on its own stand.
 */
import { describe, expect, test } from "bun:test";
import { CTF_MODES, MAPS, mapSuits } from "../src/maps";
import { flagOfTeam } from "../src/sim/ctf/flag";
import { basesOf, ctfMapProblems } from "../src/sim/ctf/map";
import { CTF_MODE, FLAG_STATE } from "../src/sim/ctf/types";
import { wayTo } from "../src/sim/ctf/ways";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";

const OFFERED = MAPS.filter((m) => !m.id.startsWith("test-") && mapSuits(m, CTF_MODE) && m.modes !== undefined);

describe("the maps of Capture the Flag", () => {
  test("Dust Yard, Dust Valley and Dust Strike offer it — and every map that offers it is sound for it", () => {
    expect(CTF_MODES).toEqual([CTF_MODE]);
    expect(OFFERED.map((m) => m.id).sort()).toEqual(["dust-strike", "dust-valley", "dust-yard", "frostpeak", "harbor"]);
    for (const def of OFFERED) expect({ map: def.id, problems: ctfMapProblems(parseMap(def)) }).toEqual({ map: def.id, problems: [] });
  });

  test("a match on each puts each team's flag home on its own base's stand, a long walk from the other's", () => {
    for (const def of OFFERED) {
      const sim = new Sim(parseMap(def), { seed: 1, mode: CTF_MODE });
      const bases = basesOf(sim.map.data);
      for (const team of [0, 1]) {
        const flag = flagOfTeam(sim, team)!;
        const base = bases.find((r) => r.group === sim.state.teams[team]!.spawns)!;
        expect({ map: def.id, team, flag: [flag.state, flag.x, flag.y] }).toEqual({ map: def.id, team, flag: [FLAG_STATE.Home, base.x, base.y] });
      }
      // Joined by a way a bot walks, both ways, and not next door.
      const away = wayTo(sim.map, 0, bases[1]!.x, bases[1]!.y);
      expect({ map: def.id, joined: Number.isFinite(away) && away > 40 }).toEqual({ map: def.id, joined: true });
      expect(wayTo(sim.map, 1, bases[0]!.x, bases[0]!.y)).toBeCloseTo(away, 6);
    }
  });

  test("what a map lacks is said: no bases, one of a group missing, a stand in a wall", () => {
    const bare = parseMap({ id: "test-ctf-bare", name: "bare", map: ["HHHHHHH", "HA...BH", "HHHHHHH"], legend: {} });
    expect(ctfMapProblems(bare, 1)).toEqual(["spawn group 0 has 0 flag bases: one is needed", "spawn group 1 has 0 flag bases: one is needed"]);
    const walled = parseMap({ id: "test-ctf-walled", name: "walled", map: ["HHHHHHH", "HA...BH", "HHHHHHH"], legend: {}, entities: [{ kind: "flag", x: 2.5, y: 1.5, angle: 0, params: { team: 0 } }, { kind: "flag", x: 6.5, y: 1.5, angle: 0, params: { team: 1 } }] });
    expect(ctfMapProblems(walled, 1)).toContain("group 1's flag stand at (6.5, 1.5) is not on open floor");
  });
});
