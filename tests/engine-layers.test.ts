/**
 * Tests for the `src/engine` <- `src/kits` <- `src/games` 3-layer separation (`M4.4` / `D9` / `M5`).
 */
import { describe, expect, test } from "bun:test";
import { defaultContentSet, Sim } from "../src/engine";
import { buildExplorerContentSet, EXPLORER_MODE, EXPLORER_TEAM_DEF, SCRIM_CORE_PACKAGE, SCRIM_FIRST_PARTY_MODES } from "../src/games";
import { friendly, teamStates, versus } from "../src/kits";
import { TEAMS } from "../src/sim/content";
import { RANGE } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { withTestMode } from "./test-kinds";

describe("3-layer architecture (src/engine <- src/kits <- src/games)", () => {
  withTestDefs(TEAMS, EXPLORER_TEAM_DEF);
  withTestMode(EXPLORER_MODE);

  test("first-party Scrim games and kits expose valid packages and relations", () => {
    expect(SCRIM_CORE_PACKAGE.id).toBe("scrim-core");
    expect(Object.keys(SCRIM_FIRST_PARTY_MODES)).toContain("strike");
    expect(Object.keys(SCRIM_FIRST_PARTY_MODES)).toContain("heist");
    expect(Object.keys(SCRIM_FIRST_PARTY_MODES)).toContain("battle-royale");
    const rels = versus(2);
    const teams = teamStates(["raiders", "taskforce"]);
    expect(friendly({ teams, relations: rels }, { id: 1, team: 0 }, { id: 2, team: 0 })).toBe(true);
    expect(friendly({ teams, relations: rels }, { id: 1, team: 0 }, { id: 3, team: 1 })).toBe(false);
  });

  test("a standalone second game (Explorer Demo) built only on src/engine validates and steps cleanly", () => {
    const content = buildExplorerContentSet();
    expect(content.items.size).toBe(0);
    expect(content.vehicles.size).toBe(0);
    expect(content.buildings.size).toBe(0);
    expect(content.contentHash()).not.toBe(defaultContentSet().contentHash());

    const sim = new Sim(RANGE, { mode: EXPLORER_MODE.id, content });
    const scout = sim.addSoldier({ team: 0, name: "Pathfinder", isBot: false });
    const walkEast = new Map([[scout.id, { moveX: 1, moveY: 0, aimAngle: 0, aimDist: 4, buttons: 0, slot: -1, wheel: 0 }]]);
    for (let i = 0; i < 30; i++) sim.step(walkEast);

    const live = sim.state.soldiers.find((s) => s.id === scout.id)!;
    expect(live.alive).toBe(true);
    expect(live.items).toEqual([]);
    expect(live.x).toBeGreaterThan(5.0);
    expect(sim.state.mode.state).toEqual({ ticks: 30, discovered: 1 });
  });
});
