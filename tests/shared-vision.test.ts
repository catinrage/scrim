/**
 * Dota 2-style shared ally vision (`rules.sharedVision`):
 * - Living non-blinded allies lift fog of war and share live line of sight;
 * - Server interest (`stateFor` / `bodyGroups`) sends enemies seen by an ally with full presence;
 * - Client `Visibility` (`canSee`, `canSeeSoldier`) and GPU `FogView.sharedEyes` / `packFrame`
 *   expose living allies' eyes while leaving personal fog (`sharedVision: false`) unchanged;
 * - Flashed allies, dead allies, and hostiles in free-for-all do not share vision.
 */
import { describe, expect, test } from "bun:test";
import { MAX_SHARED_EYES, packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import { OCC_TEX_ROWS, SHARED_EYE_ROW0 } from "../src/render/occlusion-layout";
import { LIGHTING } from "../src/render/glsl/lighting";
import { OCCLUSION_FS } from "../src/render/glsl/occlusion";
import { bodyGroups, UNSEEN } from "../src/sim/interest/bodies";
import { earOf } from "../src/sim/interest/ear";
import { createKnowledge } from "../src/sim/interest/knowledge";
import { stateFor } from "../src/sim/interest/state-for";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { playerView, viewSeesBody, viewSeesPoint, WHITEOUT } from "../src/sim/perception/player";
import { Sim } from "../src/sim/sim";
import { freeForAll, versus } from "../src/sim/teams/teams";
import { headlessGame } from "./game-fixtures";
import { setRules } from "./sim-fixtures";

const DT = 1 / 60;

/** 16×10 walled room split down the middle (x = 8) by a solid wall separating left from right. */
const WALL_DEF: MapDef = {
  id: "test-shared-vision-wall",
  name: "Shared Vision Wall",
  map: [
    "HHHHHHHHHHHHHHHH",
    "H.......H......H",
    "H.......H......H",
    "H.......H......H",
    "H..A....H...B..H",
    "H.......H......H",
    "H.......H......H",
    "H.......H......H",
    "H.......H......H",
    "HHHHHHHHHHHHHHHH",
  ],
};
const WALL_MAP = parseMap(WALL_DEF);

describe("shared ally vision (Dota 2 style)", () => {
  test("sim perception and server interest share living allies' eyes only when sharedVision is enabled", () => {
    const sim = new Sim(WALL_MAP, { seed: 7, teams: ["raiders", "taskforce"], relations: versus(2) });
    const me = sim.addSoldier({ name: "Me", team: 0, x: 4.5, y: 4.5 });
    const ally = sim.addSoldier({ name: "Ally", team: 0, x: 11.5, y: 4.5 });
    const foe = sim.addSoldier({ name: "Foe", team: 1, x: 13.5, y: 4.5 });

    // Default (personal fog): wall blocks me from seeing both ally and foe.
    expect(sim.rules.sharedVision).toBe(false);
    const vOff = playerView(sim, me.id);
    expect(vOff.count).toBe(1);
    expect(viewSeesPoint(sim, vOff, foe.x, foe.y, 1.2)).toBe(false);
    expect(viewSeesBody(sim, vOff, foe.x, foe.y)).toBe(false);
    const gOff = bodyGroups(sim, vOff, earOf(sim, vOff), foe);
    expect(gOff === 0 || (gOff & UNSEEN) !== 0).toBe(true);

    // Enable shared ally vision: ally's eye is added, so foe behind the wall is seen live with full presence.
    setRules(sim, { sharedVision: true });
    const vOn = playerView(sim, me.id);
    expect(vOn.count).toBe(2);
    expect(viewSeesPoint(sim, vOn, foe.x, foe.y, 1.2)).toBe(true);
    expect(viewSeesBody(sim, vOn, foe.x, foe.y)).toBe(true);
    const gOn = bodyGroups(sim, vOn, earOf(sim, vOn), foe);
    expect(gOn).toBeGreaterThan(0);
    expect(gOn & UNSEEN).toBe(0);

    const k = createKnowledge(sim);
    const sent = stateFor(sim, vOn, k);
    expect(sent.state.soldiers.some((s) => s.id === foe.id)).toBe(true);
    expect(sent.looking.eyes.has(foe.id)).toBe(true);

    // A completely flashbanged ally does not share vision while blinded.
    ally.status.push({ id: "blinded", amount: WHITEOUT, hold: 1, source: "flashbang", by: foe.id, pulse: 0, carry: 0 });
    const vFlashed = playerView(sim, me.id);
    expect(vFlashed.count).toBe(1);
    expect(viewSeesBody(sim, vFlashed, foe.x, foe.y)).toBe(false);
    ally.status.length = 0;

    // A dead ally does not share vision.
    ally.alive = false;
    const vDeadAlly = playerView(sim, me.id);
    expect(vDeadAlly.count).toBe(1);
    expect(viewSeesBody(sim, vDeadAlly, foe.x, foe.y)).toBe(false);

    // While me is dead and ally is alive, me still sees through the living ally.
    ally.alive = true;
    me.alive = false;
    const vMeDead = playerView(sim, me.id);
    expect(vMeDead.count).toBe(2);
    expect(viewSeesBody(sim, vMeDead, foe.x, foe.y)).toBe(true);
  });

  test("free-for-all modes never share vision between hostile players", () => {
    const sim = new Sim(WALL_MAP, { seed: 8, teams: ["raiders"], relations: freeForAll(1) });
    setRules(sim, { sharedVision: true });
    const a = sim.addSoldier({ name: "A", team: 0, x: 4.5, y: 4.5 });
    const b = sim.addSoldier({ name: "B", team: 0, x: 11.5, y: 4.5 });
    const c = sim.addSoldier({ name: "C", team: 0, x: 13.5, y: 4.5 });
    const v = playerView(sim, a.id);
    expect(v.count).toBe(1);
    expect(viewSeesBody(sim, v, b.x, b.y)).toBe(false);
    expect(viewSeesBody(sim, v, c.x, c.y)).toBe(false);
  });

  test("client visibility, GPU fog sharedEyes, and UBO packing agree in a running Game", () => {
    const { game, renderer } = headlessGame({
      map: WALL_DEF,
      bots: [1, 1],
      settings: { botsAi: false, fogOfWar: true, sharedVision: true },
    });
    const [, foe, ally] = game.sim.state.soldiers;
    game.teleport(4.5, 4.5);
    game.teleport(11.5, 4.5, ally!.id);
    game.teleport(13.5, 4.5, foe!.id);
    for (let i = 0; i < 6; i++) game.advance(DT);

    // Both ally and enemy behind the wall are visible through shared ally vision.
    expect(game.visibility.canSeeSoldier(ally!.x, ally!.y, 1.6, ally!.id)).toBe(true);
    expect(game.visibility.canSeeSoldier(foe!.x, foe!.y, 1.6, foe!.id)).toBe(true);

    const frame = renderer.frames.at(-1)!;
    expect(frame.fog.enabled).toBe(1);
    expect(frame.fog.sharedEyes).toHaveLength(1);
    expect(frame.fog.sharedEyes![0]!.x).toBeCloseTo(11.5, 1);
    expect(frame.fog.sharedEyes![0]!.y).toBeCloseTo(4.5, 1);

    // UBO packing writes count into uFog2.w and ally position into uSharedEye[0].
    const ubo = new Float32Array(UBO_FLOATS);
    packFrame(frame, ubo, { width: 1280, height: 720, mapW: 16, mapH: 10 });
    expect(ubo[UBO_OFFSET.uFog2 + 3]).toBe(1);
    expect(ubo[UBO_OFFSET.uSharedEye]).toBeCloseTo(11.5, 1);
    expect(ubo[UBO_OFFSET.uSharedEye + 1]).toBeCloseTo(4.5, 1);
    expect(ubo[UBO_OFFSET.uSharedEye + 3]).toBe(1);

    // Shaders carry the shared-eye row layout and multi-eye fog lookup.
    expect(OCCLUSION_FS).toContain(`#define SHARED_EYE_ROW0 ${SHARED_EYE_ROW0}`);
    expect(LIGHTING).toContain(`#define SHARED_EYE_ROW0 ${SHARED_EYE_ROW0.toFixed(1)}`);
    expect(LIGHTING).toContain(`#define OCC_TEX_ROWS ${OCC_TEX_ROWS.toFixed(1)}`);
    expect(MAX_SHARED_EYES).toBe(8);
  });
});
