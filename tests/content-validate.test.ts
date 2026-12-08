/**
 * Tests for `validateSimContent`, `validateClientLooks`, `createContentSet`, and minimal non-shooter
 * `GamePackage` composition (`M4.1`, `M4.2`, `M4.3`).
 */
import { describe, expect, test } from "bun:test";
import { validateClientLooks } from "../src/client/looks/validate-looks";
import { idleCommand } from "../src/sim/command";
import { TEAMS } from "../src/sim/content";
import { createContentSet, defaultContentSet, resolvePackageOrder, type GamePackage } from "../src/sim/content-set";
import { validateSimContent } from "../src/sim/content-validate";
import { Sim } from "../src/sim/sim";
import type { GameModeDef } from "../src/sim/teams/modes";
import { RANGE } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { withTestMode } from "./test-kinds";

describe("validateContent on the built-in Scrim content set (M4.2)", () => {
  test("every built-in sim definition passes cross-reference, numeric, and core-ID validation", () => {
    new Sim(RANGE);
    const res = validateSimContent(defaultContentSet());
    expect(res.errors).toEqual([]);
    expect(res.ok).toBe(true);
  });

  test("every built-in content kind has presentation looks and packs into the model atlas cleanly", () => {
    const res = validateClientLooks(defaultContentSet());
    expect(res.errors).toEqual([]);
    expect(res.ok).toBe(true);
  });

  test("catches dangling cross-references, missing core IDs, and bad numeric values", () => {
    const brokenPkg: GamePackage = {
      id: "broken-pkg",
      name: "Broken",
      content: {
        categories: [{ id: "tools", index: 0, key: "1", capacity: 1, cycles: false, worn: false }],
        items: [
          {
            id: "bad-item",
            name: "Bad Item",
            category: "nonexistent-cat",
            tags: [],
            weight: -1,
            runSpeed: 0,
            drawTime: -0.5,
            stack: 0,
            droppable: true,
            aim: "hip",
            ammo: { types: ["ghost-ammo"], magazine: 10, reserve: 30, reload: { kind: "mag", time: 1 } },
            fire: { kind: "nonexistent-behaviour" as any },
            bot: { role: "rifle", minRange: 0, maxRange: 10 },
          } as any,
        ],
        actors: [
          {
            id: "bad-actor",
            name: "Bad Actor",
            radius: 0,
            crowdRadius: 0.3,
            hp: -10,
            profile: "missing-profile",
            speed: 0,
            stance: { walk: 0.5, crouch: 0.5 },
            carries: true,
            brain: "ghost-brain",
          } as any,
        ],
      },
    };
    const set = createContentSet([brokenPkg]);
    const res = validateSimContent(set);
    expect(res.ok).toBe(false);
    const msgs = res.errors.map((e) => `${e.scope}:${e.id}:${e.message}`).join("\n");
    expect(msgs).toContain('Missing required damage type "melee"');
    expect(msgs).toContain('Unknown category "nonexistent-cat"');
    expect(msgs).toContain('Unknown ammo "ghost-ammo"');
    expect(msgs).toContain("no registered behaviour");
    expect(msgs).toContain('Unknown resistance profile "missing-profile"');
    expect(msgs).toContain("hp must be > 0");
  });
});

describe("ContentSet & GamePackage composition — minimal non-shooter game proof (M4.1 / M4.3)", () => {
  const explorerTeam = {
    id: "test-explorers",
    name: "Explorers",
    skins: 1,
    spawns: 0,
    roster: { names: ["Scout"], primaries: [] },
    actor: "soldier",
  };
  const explorerMode: GameModeDef<{ steps: number }> = {
    id: "test-minimal-explore",
    name: "Minimal Explorer",
    teams: ["test-explorers"],
    setup: () => ({ steps: 0 }),
    loadout: () => [],
    spawnAt: () => ({ x: 4.5, y: 4.5, angle: 0, index: 0, spawn: { x: 4.5, y: 4.5, angle: 0, team: 0 } }),
    respawnDelay: () => 1,
    onKill: () => {},
    tick: (_ctx, st) => {
      st.steps++;
    },
  };
  withTestDefs(TEAMS, explorerTeam);
  withTestMode(explorerMode);

  test("resolves package dependencies topologically and rejects missing or circular dependencies", () => {
    const base: GamePackage = { id: "base", name: "Base" };
    const ext: GamePackage = { id: "ext", name: "Ext", requires: ["base"] };
    expect(resolvePackageOrder([ext, base]).map((p) => p.id)).toEqual(["base", "ext"]);

    expect(() => resolvePackageOrder([ext])).toThrow(/Missing required GamePackage "base"/);
    expect(() =>
      resolvePackageOrder([
        { id: "a", name: "A", requires: ["b"] },
        { id: "b", name: "B", requires: ["a"] },
      ]),
    ).toThrow(/Circular GamePackage dependency/);
  });

  test("builds and validates a minimal non-shooter package (no arsenal, no vehicles, unarmed actors) and boots a match", () => {
    const minimalPkg: GamePackage = {
      id: "minimal-explorer",
      name: "Minimal Explorer Game",
      content: {
        damageTypes: [
          { id: "melee", name: "Contact", armour: 0 },
          { id: "explosive", name: "Force", armour: 0 },
          { id: "fire", name: "Heat", armour: 0 },
        ] as any,
        profiles: [{ id: "explorer", scale: {} }],
        statuses: [
          { id: "dazed", name: "Dazed", duration: 1 },
          { id: "mending", name: "Mending", duration: 1 },
        ] as any,
        teams: [explorerTeam],
        actors: [
          {
            id: "explorer",
            name: "Explorer",
            radius: 0.35,
            crowdRadius: 0.35,
            hp: 100,
            profile: "explorer",
            speed: 4.5,
            stance: { walk: 0.5, crouch: 0.5 },
            carries: false,
            brain: "idle",
          } as any,
        ],
      },
      brains: [
        {
          id: "idle",
          think: () => idleCommand(),
          heard: () => {},
        },
      ],
      modes: [explorerMode],
    };

    const set = createContentSet([minimalPkg]);
    expect(set.items.size).toBe(0);
    expect(set.vehicles.size).toBe(0);
    expect(set.actors.size).toBe(1);
    expect(set.contentHash()).not.toBe(defaultContentSet().contentHash());
    expect(validateSimContent(set)).toEqual({ ok: true, errors: [] });

    // Also prove the unarmed minimal mode runs cleanly on the real Sim engine with its own ContentSet.
    const sim = new Sim(RANGE, { mode: "test-minimal-explore", content: set });
    expect(sim.content).toBe(set);
    const soldier = sim.addSoldier({ team: 0, name: "Ada", isBot: false });
    for (let i = 0; i < 10; i++) sim.step(new Map());
    const s = sim.state.soldiers.find((x) => x.id === soldier.id)!;
    expect(s.alive).toBe(true);
    expect(s.items).toEqual([]);
    expect((sim.state.mode.state as { steps: number }).steps).toBe(10);
  });
});
