/**
 * Teams on the client (foundation P6a.2): every team is dressed by its look
 * (client/looks/team-looks.ts TEAM_LOOKS — HUD colour, body colour, ring
 * paint, sleeves, its kits as the soldier palette's rows), so a third team
 * draws in its own colour through the real Game, the roster deals each
 * team's bots, the scoreboard has a section per team, the kill feed and the
 * radar colour by team, and the fog of war asks the relations: a free-for-all
 * hides a "teammate" behind a wall as it hides any enemy.
 */
import { describe, expect, test } from "bun:test";
import { ACTOR_LOOKS } from "../src/client/looks/actor-looks";
import { SUITS } from "../src/client/looks/armour/suits";
import { actorRow, bodyRow, paletteBase, paletteRow, paletteRows, pickedSkin, teamCss, teamLook, TEAM_LOOKS } from "../src/client/looks/team-looks";
import { skinGlsl } from "../src/render/glsl/entity-soldier-skins";
import { TEAMS } from "../src/sim/content";
import { TEAM_DEFS, TEST_TEAM_DEFS } from "../src/sim/content/teams";
import { Sim } from "../src/sim/sim";
import { createState } from "../src/sim/state";
import { friendly, teamStates, versus } from "../src/sim/teams/teams";
import { NO_TEAM } from "../src/sim/types";
import { RadarContacts } from "../src/ui/radar-contacts";
import { scoreRows } from "../src/ui/scoreboard";
import { headlessGame } from "./game-fixtures";
import { addAt, RANGE, RANGE_DEF } from "./sim-fixtures";
import { PHYS_DEF } from "./sim-yards";
import { shipped, withTestDefs } from "./test-defs";

// The third team is test-only: in TEAMS for this file alone (its look ships: four of the soldier palette's rows).
withTestDefs(TEAMS, ...TEST_TEAM_DEFS);
const THREE = ["raiders", "taskforce", "test-militia"] as const;
const threeState = () => createState(1, undefined, { teams: teamStates(THREE), relations: versus(3) });

describe("the team looks (client/looks/team-looks.ts)", () => {
  test("every team shipped has a look with a kit for each of its skins, and every look a team", () => {
    for (const def of [...TEAM_DEFS, ...TEST_TEAM_DEFS]) {
      const look = TEAM_LOOKS.get(def.id);
      expect({ id: def.id, kits: look.skins.length }).toEqual({ id: def.id, kits: def.skins });
    }
    for (const look of shipped(TEAM_LOOKS.all)) expect({ look: look.id, team: TEAMS.has(look.id) }).toEqual({ look: look.id, team: true });
    // Their colours tell them apart: HUD, bodies and rings.
    const looks = TEAM_LOOKS.all;
    for (const key of ["css", "color", "ring"] as const) expect(new Set(looks.map((l) => JSON.stringify(l[key]))).size).toBe(looks.length);
  });

  test("the palette: every look's kits in order — raiders 0–3, task force 4–7, the militia 8–11, the deathmatch's everyone 12–19, the heist's thieves 20–21 and guards 22–23, then the actors' own looks, then the armours' suits — a soldier's row is its look's first + its skin", () => {
    expect(paletteRows().map((r) => r.look.id)).toEqual([...Array(4).fill("raiders"), ...Array(4).fill("taskforce"), ...Array(4).fill("test-militia"), ...Array(8).fill("everyone"), ...Array(2).fill("thieves"), ...Array(2).fill("guards"), ...Array(4).fill("survivors"), ...Array(2).fill("hollow"), ...ACTOR_LOOKS.all.map((a) => a.id), ...SUITS.all.map((a) => a.id)]);
    // An actor with a look of its own is drawn in its row whatever its side; anyone else in its team's.
    for (const a of ACTOR_LOOKS.all) expect(bodyRow(threeState(), { team: 1, skin: 2, actor: a.id })).toBe(actorRow(a.id));
    expect(actorRow("soldier")).toBe(-1);
    expect(bodyRow(threeState(), { team: 1, skin: 2, actor: "soldier" })).toBe(6);
    expect(THREE.map((id) => paletteBase(TEAM_LOOKS.get(id)))).toEqual([0, 4, 8]);
    const st = threeState();
    expect([paletteRow(st, 0, 2), paletteRow(st, 1, 3), paletteRow(st, 2, 1)]).toEqual([2, 7, 9]);
    // An unknown skin is the classic look; no team (or one not in play) the first row.
    expect([paletteRow(st, 2, 9), paletteRow(st, NO_TEAM, 1), paletteRow(st, 5, 1)]).toEqual([8, 0, 0]);
    expect([teamCss(st, 0), teamCss(st, 2), teamCss(st, NO_TEAM)]).toEqual(["#ff7556", TEAM_LOOKS.get("test-militia").css, null]);
    expect(teamLook(st, 1)?.id).toBe("taskforce");
  });

  test("the soldier shader's palette has the militia's rows in its own colour (not the raiders' or the task force's)", () => {
    const skinShader = skinGlsl();
    const rows = Number(skinShader.match(/#define PALETTE_ROWS (\d+)/)![1]);
    expect(rows).toBe(paletteRows().length);
    const team = skinShader.match(/const vec3 SK_TEAM\[\d+\] = vec3\[\d+\]\((.*)\);/)![1]!;
    const colours = [...team.matchAll(/vec3\(([^)]*)\)/g)].map((m) => m[1]!.split(",").map(Number));
    expect(colours).toEqual(paletteRows().map((r) => [...r.look.color]));
    expect(colours[8]).toEqual([...TEAM_LOOKS.get("test-militia").color]);
    expect(skinShader).not.toContain("RAIDER");
  });

  test("the player picks a kit only on the sandbox's teams (a team without a pick wears its classic look)", () => {
    const picks = { skinRaiders: "street", skinTaskForce: "arctic" };
    expect(THREE.map((id) => pickedSkin(picks, TEAM_LOOKS.get(id)))).toEqual([1, 2, 0]);
  });
});

describe("three teams through the real Game", () => {
  const DT = 1 / 60;

  test("the roster deals each team's bots (the other teams' first each round, Viper right after the player)", () => {
    const { game } = headlessGame({ map: RANGE_DEF, teams: THREE, bots: [1, 2, 2], settings: { botsAi: false } });
    expect(game.sim.state.soldiers.map((s) => [s.name, s.team])).toEqual([
      ["Player", 0],
      ["Viper", 1],
      ["Boar", 2],
      ["Hawk", 0],
      ["Cobra", 1],
      ["Lynx", 2],
    ]);
  });

  test("each soldier is drawn in its team look's palette row and ring: the militia in its own", () => {
    const { game, renderer } = headlessGame({ map: RANGE_DEF, teams: THREE, bots: [0, 1, 1], settings: { botsAi: false, fogOfWar: false } });
    const [me, viper, boar] = game.sim.state.soldiers;
    game.teleport(10.5, 4.5);
    game.teleport(12.5, 3.5, viper!.id);
    game.teleport(12.5, 5.5, boar!.id);
    game.sim.setSkin(boar!.id, 3);
    for (let i = 0; i < 6; i++) game.advance(DT);
    const view = renderer.frames.at(-1)!;
    const bodies = view.entities.filter((e) => e.shader === "soldier");
    const rings = view.entities.filter((e) => e.shader === "soldier-shadow");
    expect(bodies.map((e) => e.params[2]).sort((a, b) => a! - b!)).toEqual([paletteRow(game.sim.state, 0, me!.skin), paletteRow(game.sim.state, 1, viper!.skin), 11]);
    const paints = rings.map((e) => [...e.params.slice(8, 11)].map((v) => Math.round(v * 100) / 100));
    for (const id of THREE) expect(paints).toContainEqual([...TEAM_LOOKS.get(id).ring]);
  });

  test("the scoreboard: a section per team in play, in order, each with its name and kill total", () => {
    const sim = new Sim(RANGE, { seed: 3, teams: THREE });
    const me = addAt(sim, 3, 3, { name: "Player" });
    addAt(sim, 30, 3, { team: 1, name: "Viper" });
    addAt(sim, 31, 3, { team: 2, name: "Boar" }).kills = 5;
    const board = scoreRows(sim.state, me.id);
    expect(board.map((t) => [t.name, t.kills, t.rows.map((r) => r.name)])).toEqual([
      ["Raiders", 0, ["Player"]],
      ["Task Force", 0, ["Viper"]],
      ["Militia", 5, ["Boar"]],
    ]);
  });

  test("the radar shows friends always and the other two teams only when seen", () => {
    const sim = new Sim(RANGE, { seed: 3, teams: THREE });
    const me = addAt(sim, 3, 3, { name: "Player" });
    const mate = addAt(sim, 5, 3, { name: "Hawk" });
    addAt(sim, 30, 3, { team: 1, name: "Viper" });
    const boar = addAt(sim, 40, 3, { team: 2, name: "Boar" });
    const c = new RadarContacts().update({
      soldiers: sim.state.soldiers,
      localId: me.id,
      friendly: (s) => friendly(sim.state, me, s),
      now: 0,
      sighting: () => undefined,
      mine: (s) => s.id === boar.id,
    });
    expect(c.friends.map((b) => [b.x, b.team])).toEqual([[mate.x, 0]]);
    expect(c.enemies.map((b) => [b.x, b.team])).toEqual([[boar.x, 2]]);
  });
});

describe("the fog of war shows a teammate as it shows an enemy", () => {
  test("a teammate behind a wall is hidden like any enemy (the owner, 2026-10-06: the fog shows no ally out of sight), in a free-for-all or not; in sight it is drawn", () => {
    const drawn = (freeForAll: boolean, x: number): number => {
      const { game, renderer } = headlessGame({ map: PHYS_DEF, teams: ["raiders", "taskforce"], freeForAll, bots: [1, 0], settings: { botsAi: false, fogOfWar: true } });
      const mate = game.sim.state.soldiers.find((s) => s.isBot)!;
      // The tall wall at x 16 (y 4–9) between them at x 19.5; none at x 14.5.
      game.teleport(13.5, 6.5);
      game.teleport(x, 6.5, mate.id);
      for (let i = 0; i < 40; i++) game.advance(1 / 60);
      return renderer.frames.at(-1)!.entities.filter((e) => e.shader === "soldier" && e.params[3] !== 1).length;
    };
    expect([drawn(false, 19.5), drawn(true, 19.5)]).toEqual([0, 0]);
    expect([drawn(false, 15.2), drawn(true, 15.2)]).toEqual([1, 1]);
  });
});
