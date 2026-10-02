/**
 * A player's ear (sim/interest/ear.ts; docs/plan principle 6 "audible events arrive within hearing range", M7): a
 * sound is in earshot where the audio would play it — within its reach, walls or not (the audio muffles through a
 * wall; it loses no sound to one), and by the way through a linked pair of portals. What sounds all along on a body
 * says so in its definition.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO } from "../src/audio/cues";
import { statusLookOf } from "../src/client/looks/status-looks";
import { areaVoice } from "../src/audio/fire-loops";
import { AREAS, STATUSES } from "../src/sim/content";
import { bodyHum, earOf, hums, inEarshot } from "../src/sim/interest";
import { hearsAt } from "../src/sim/perception/hearing";
import { playerView } from "../src/sim/perception/player";
import { Sim } from "../src/sim/sim";
import { VIEW_YARD } from "./interest-fixtures";
import { openPortal, PORTAL_YARD } from "./portal-fixtures";
import { addAt } from "./sim-fixtures";

describe("earshot", () => {
  test("within a sound's reach it is heard, a wall between or not; past it, not", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    // Either side of the tall wall down x 24, ten metres apart.
    const ear = { x: 19.5, y: 16.5 };
    expect(inEarshot(sim, ear, 29.5, 16.5, 1, 12)).toBe(true);
    expect(inEarshot(sim, ear, 29.5, 16.5, 1, 10)).toBe(true);
    expect(inEarshot(sim, ear, 29.5, 16.5, 1, 9.9)).toBe(false);
    expect(inEarshot(sim, ear, 29.5, 16.5, 1, 0)).toBe(false);
    // (The hearing rule the bots and the HUD's rings ask cuts that reach at the wall: the filter does not.)
    expect(hearsAt(sim, ear.x, ear.y, { x: 29.5, y: 16.5, reach: 12 })).toBe(0);
    expect(hums(ear, 29.5, 16.5, 12)).toBe(true);
    expect(hums(ear, 29.5, 16.5, 9)).toBe(false);
  });

  test("a sound near one end of a pair of portals is in earshot at the other, by the way through", () => {
    const sim = new Sim(PORTAL_YARD, { seed: 3, rules: { botsAi: false } });
    // An ear north of the long wall; a sound by the east wall, 16.6 m off as the crow flies.
    const ear = { x: 8, y: 2 };
    expect(inEarshot(sim, ear, 22, 11, 1, 12)).toBe(false);
    openPortal(sim, 1, 0, 8, 4, 0, -1, 4, 12);
    openPortal(sim, 1, 1, 24, 11, -1, 0, 8, 15);
    // Two metres out from the far end is two metres behind the near one: 4 m from the ear.
    expect(inEarshot(sim, ear, 22, 11, 1, 12)).toBe(true);
    expect(inEarshot(sim, ear, 22, 11, 1, 3.9)).toBe(false);
    // Behind the far end, nothing comes through.
    expect(inEarshot(sim, ear, 26, 11, 1, 12)).toBe(false);
    // (What sounds all along is heard straight: the audio plays no loop through a portal.)
    expect(hums(ear, 22, 11, 12)).toBe(false);
  });

  test("the ear is the player's soldier — where it stands, or where it fell; a spectator has none", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, 12.5, 9.5, { team: 0 });
    expect(earOf(sim, playerView(sim, me.id))).toEqual({ x: 12.5, y: 9.5 });
    me.alive = false;
    expect(earOf(sim, playerView(sim, me.id))).toEqual({ x: 12.5, y: 9.5 });
    expect(earOf(sim, playerView(sim, -1))).toBeNull();
  });
});

describe("what sounds on a body all along", () => {
  test("a status says how far its bearer is heard (`heard`): exactly those whose look sounds on the body, as far as the audio plays them", () => {
    // (The heart is the local player's own, in its head: nobody else hears it.)
    const sounding = STATUSES.all.filter((d) => {
      const sound = statusLookOf(d.id)?.sound;
      return sound !== undefined && sound !== "heartbeat";
    });
    expect(sounding.map((d) => d.id).sort()).toEqual(["burning", "frozen", "gassed", "stunned"]);
    expect(STATUSES.all.filter((d) => d.heard !== undefined).map((d) => d.id).sort()).toEqual(sounding.map((d) => d.id).sort());
    // 28 m is the audio's earshot for them (audio/status-sounds.ts EARSHOT), within every such cue's reach but the creak's.
    for (const d of sounding) expect({ id: d.id, heard: d.heard }).toEqual({ id: d.id, heard: 28 });
    expect(CUE_INFO.cough.reach.max).toBeLessThanOrEqual(28);
  });

  test("an area says how far it is heard (`heard`): exactly those the audio keeps a loop for, as far as that carries", () => {
    const sounding = AREAS.all.filter((d) => areaVoice(d.id) !== undefined).map((d) => d.id);
    expect(sounding.length).toBeGreaterThan(2);
    expect(AREAS.all.filter((d) => d.heard !== undefined).map((d) => d.id)).toEqual(sounding);
    // 45 m is the audio's reach for a burning area's roar (audio/fire-loops.ts AREA_REACH).
    for (const d of AREAS.all) if (d.heard !== undefined) expect({ id: d.id, heard: d.heard }).toEqual({ id: d.id, heard: 45 });
  });

  test("a body with a silent status makes no sound; one that burns is heard", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const s = addAt(sim, 12.5, 9.5, { team: 0 });
    const dose = (id: string): void => void s.status.push({ id, amount: 1, hold: 2, source: "test", by: -1, pulse: 0, carry: 0 });
    expect(bodyHum(s)).toBe(0);
    dose("spotted");
    dose("dazed");
    expect(bodyHum(s)).toBe(0);
    dose("burning");
    expect(bodyHum(s)).toBe(28);
    s.alive = false;
    expect(bodyHum(s)).toBe(0);
  });
});
