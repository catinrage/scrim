/**
 * The laser's colours (playtest: "laser right click change its color, there should be 6 laser colors"): right click
 * turns it to the next of six modes (sim/content/laser.ts LASER_MODES), named by the HUD; the beam's events say the
 * mode, and the look draws each in its own colour (client/looks/laser/looks.ts LASER_BEAMS) — emerald as before.
 * Nothing the beam does changes.
 */
import { describe, expect, test } from "bun:test";
import { BeamViews } from "../src/client/beam-view";
import { lookOf } from "../src/client/looks";
import { LASER_BEAM, LASER_BEAMS } from "../src/client/looks/laser/looks";
import { BUTTON } from "../src/sim/command";
import { LASER_RIFLE } from "../src/sim/content/laser";
import { fireOf } from "../src/sim/items/modes";
import { held } from "../src/sim/items/inventory";
import { modeCalloutOf } from "../src/ui/mode-callout";
import { modeLabel } from "../src/ui/format";
import { addAt, arm, cmd, of, rangeSim, runTicks } from "./sim-fixtures";

const COLOURS = ["Emerald", "Crimson", "Cobalt", "Violet", "Amber", "White-cyan"];

describe("the laser's six colours", () => {
  test("right click turns it to the next colour at once, round to emerald; the HUD names it; the beam says it", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const it = arm(sim, s, LASER_RIFLE.id);
    s.drawTimer = 0;
    const named: string[] = [];
    for (let i = 0; i < 6; i++) {
      named.push(modeLabel(s));
      const log = runTicks(sim, 2, (k) => new Map([[s.id, cmd({ buttons: k === 0 ? BUTTON.Alt : 0 })]]));
      expect(of(log, "toggle").map((e) => e.mode)).toEqual([(i + 1) % 6]);
      // The callout names it, its icon tinted in the beam's colour.
      expect(modeCalloutOf(of(log, "toggle")[0]!, s.id)).toMatchObject({ label: COLOURS[(i + 1) % 6], icon: "laser-rifle", tint: expect.stringMatching(/^rgb\(/) });
    }
    expect(named).toEqual(COLOURS);
    // In amber: the beam's events carry its mode; what it fires is the same in every colour.
    it.mode = 4;
    const log = runTicks(sim, 4, () => new Map([[s.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(of(log, "beam").length).toBeGreaterThan(0);
    expect(of(log, "beam").every((e) => e.mode === 4)).toBe(true);
    expect(fireOf(LASER_RIFLE, held(s))).toBe(LASER_RIFLE.fire);
  });

  test("each colour its own beam look, emerald today's; the beam shown follows the mode it fired in", () => {
    const looks = LASER_RIFLE.modes!.map((_, i) => lookOf(LASER_RIFLE.id, i)!.beam!);
    expect(looks[0]).toBe(LASER_BEAM);
    expect(looks).toEqual(LASER_RIFLE.modes!.map((m) => LASER_BEAMS[m.id]!));
    // Six different glows, lights and white heats; the same widths, reach and burns.
    for (const k of ["color", "core", "light", "splash", "molten"] as const) expect(new Set(looks.map((b) => String(b[k]))).size).toBe(6);
    for (const b of looks) expect([b.width, b.glow, b.reach, b.spot, b.sparks]).toEqual([LASER_BEAM.width, LASER_BEAM.glow, LASER_BEAM.reach, LASER_BEAM.spot, LASER_BEAM.sparks]);
    const views = new BeamViews();
    const e = { soldierId: 1, item: LASER_RIFLE.id, x0: 0, y0: 0, z0: 1, x1: 5, y1: 0, z1: 1, hop: 0, end: "wall", targetId: -1, nx: -1, ny: 0, nz: 0, surface: "stone", pulse: false, burning: false } as const;
    views.onBeam({ ...e, mode: 2 }, 10);
    expect(views.of(1)!.look).toBe(LASER_BEAMS.cobalt!);
    views.onBeam({ ...e, mode: 5 }, 11);
    expect(views.of(1)!.look).toBe(LASER_BEAMS["white-cyan"]!);
  });
});
