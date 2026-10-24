/**
 * Which game modes a map suits (`MapDef.modes`, src/maps/modes.ts): the Depot is a heist's and no other game's, the
 * yards are for a fight; a map that names none suits every mode. A hint for whoever offers a choice of maps (the
 * menu's setup, the sandbox panel: tests/shell-menu.test.ts, tests/ui-mode-hud.test.ts) — never a rule: an address
 * may still name any map for any mode.
 */
import { describe, expect, test } from "bun:test";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { optionsFromQuery } from "../src/client/url-options";
import { BEACON_MODES, CTF_MODES, DEFAULT_MAP_ID, FIGHT_MODES, mapById, mapForMode, MAPS, mapSuits, NIGHT_MODES, STRIKE_MODES, TUTORIAL_MODES } from "../src/maps";
import { DEPOT } from "../src/maps/depot";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { TEST_YARD } from "../src/maps/test-yard";
import { DEFAULT_MODE, modes } from "../src/sim/teams/modes";

describe("the modes a map suits", () => {
  test("a map that names none suits every mode; one that names some, those and no other", () => {
    expect(mapSuits({}, "heist")).toBe(true);
    expect(mapSuits({ modes: ["tdm", "dm"] }, "tdm")).toBe(true);
    expect(mapSuits({ modes: ["tdm", "dm"] }, "heist")).toBe(false);
    expect(mapSuits({ modes: [] }, "tdm")).toBe(false);
    expect(mapSuits({ modes: [] }, "tdm", true)).toBe(true);
    expect(mapSuits({ modes: ["heist"] }, "tdm", true)).toBe(false);
  });

  test("the Depot is a heist's and the night's; the yards are for the sandbox, the deathmatches and the night; a test's map names none", () => {
    expect(DEPOT.modes).toEqual(["heist", ...NIGHT_MODES]);
    // (The yard is Strike's stand-in too, until its own map lands: it marks out what a round needs.)
    // (And Beacon's, Nightfall's and Capture the Flag's: each marks out what its game asks of a map.)
    // (And the Tutorial's: its course is laid out on the yard.)
    expect(DUST_YARD.modes).toEqual([...FIGHT_MODES, ...STRIKE_MODES, ...BEACON_MODES, ...NIGHT_MODES, ...CTF_MODES, ...TUTORIAL_MODES]);
    // (Written by the map builder: its meta's modes are the def's.)
    expect(DUST_VALLEY.modes).toEqual([...FIGHT_MODES, ...BEACON_MODES, ...NIGHT_MODES, ...CTF_MODES]);
    expect(FIGHT_MODES).not.toContain("heist");
    expect(TEST_YARD.modes).toBeUndefined();
    for (const mode of FIGHT_MODES) expect([mapSuits(DEPOT, mode), mapSuits(DUST_YARD, mode), mapSuits(DUST_VALLEY, mode)]).toEqual([false, true, true]);
    expect([mapSuits(DEPOT, "heist"), mapSuits(DUST_YARD, "heist"), mapSuits(DUST_VALLEY, "heist")]).toEqual([true, false, false]);
  });

  test("every mode a map names is a mode of the game, and every mode opens on a map that suits it", () => {
    const known = modes();
    for (const map of MAPS) for (const mode of map.modes ?? []) expect({ map: map.id, mode, known: known[mode] !== undefined }).toEqual({ map: map.id, mode, known: true });
    for (const id of Object.keys(known)) {
      if (id.startsWith("test-")) continue;
      expect({ mode: id, suits: mapSuits(mapForMode(id), id) }).toEqual({ mode: id, suits: true });
      // The page's own choice for it (client/looks/mode-huds.ts) too.
      const hud = MODE_HUDS[id];
      if (hud) expect({ mode: id, suits: mapSuits(mapById(hud.map ?? DEFAULT_MAP_ID), id) }).toEqual({ mode: id, suits: true });
    }
    expect(mapSuits(mapById(DEFAULT_MAP_ID), DEFAULT_MODE)).toBe(true);
  });

  test("a hint, not a rule: an address still opens any mode on any map it names", () => {
    expect(optionsFromQuery(new URLSearchParams("mode=tdm&map=depot")).map?.id).toBe("depot");
    expect(optionsFromQuery(new URLSearchParams("mode=heist&map=dust-yard")).map?.id).toBe("dust-yard");
  });
});
