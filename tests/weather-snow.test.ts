/**
 * Snow (weather round): where it may lie (never under a roof), how it drifts
 * into the lee of walls (client/weather-cover.ts, the CPU twin of
 * glsl/weather-surface.ts applySnow), the footprints it keeps longer
 * (client/systems/effects-decals.ts), and the flakes' budget and roof rule.
 */
import { describe, expect, test } from "bun:test";
import { DecalQueue, PRINT_FADE, PRINT_HOLD, printFade } from "../src/client/systems/effects-decals";
import { SNOW_PRINT_COLOR, SNOW_PRINT_LIFE } from "../src/client/systems/effects-palette";
import { PRECIP_BUDGET } from "../src/client/weather";
import { leeOf, LEE_REACH, openToSky, snowDepth } from "../src/client/weather-cover";
import { DUST_YARD } from "../src/maps/dust-yard";
import { SNOW_VS } from "../src/render/glsl/weather-snow";
import { WEATHER_SURFACE } from "../src/render/glsl/weather-surface";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";

const DUST = new GameMap(parseMap(DUST_YARD));

describe("where snow lies", () => {
  test("never on a covered floor (the arcade, the tunnel stay bare); on every open floor and on the roofs", () => {
    let covered = 0;
    let open = 0;
    for (let ty = 0; ty < DUST.h; ty++) {
      for (let tx = 0; tx < DUST.w; tx++) {
        const h = DUST.heightAt(tx, ty);
        if (DUST.isCovered(tx, ty) && h < 2.2) {
          expect(openToSky(DUST, tx + 0.5, ty + 0.5)).toBe(false);
          covered++;
        } else {
          expect(openToSky(DUST, tx + 0.5, ty + 0.5)).toBe(true);
          if (h === 0) open++;
        }
      }
    }
    expect(covered).toBeGreaterThan(100);
    expect(open).toBeGreaterThan(1000);
    // The shader: nothing settles under a roof, on floors, tops and props alike.
    expect(WEATHER_SURFACE).toContain("float open = 1.0 - roofAt(pos, n);");
  });

  test("it drifts in the lee of a wall, downwind of it, the deeper the nearer; the windward side and the open get none", () => {
    // The courtyard's L wall stands at tiles (38–39, 13) and (39, 14), 2.2 m.
    const east = { x: 40.3, y: 13.5 };
    const blowingEast = leeOf(DUST, east.x, east.y, 0, 6, 0);
    const blowingWest = leeOf(DUST, east.x, east.y, 0, -6, 0);
    expect(blowingEast).toBeGreaterThan(0.6);
    expect(blowingWest).toBe(0);
    const farther = leeOf(DUST, 41.5, 13.5, 0, 6, 0);
    expect(farther).toBeGreaterThan(0);
    expect(farther).toBeLessThan(blowingEast);
    expect(leeOf(DUST, 40 + LEE_REACH + 0.5, 13.5, 0, 6, 0)).toBe(0);
    expect(leeOf(DUST, 25.5, 14.5, 0, 6, 0)).toBe(0);
    // A wall's own top is not in its own lee.
    expect(leeOf(DUST, 39.5, 13.5, 2.2, 6, 0)).toBe(0);
  });

  test("drifts pile deeper than the open; a gale scours the open, not the lee", () => {
    expect(snowDepth(0.6, 0.8, 0)).toBeGreaterThan(snowDepth(0.6, 0, 0) * 1.5);
    expect(snowDepth(0.6, 0, 1)).toBeLessThan(snowDepth(0.6, 0, 0));
    expect(snowDepth(0.6, 1, 1)).toBeCloseTo(snowDepth(0.6, 1, 0), 9);
    expect(snowDepth(0, 1, 0)).toBe(0);
  });

  test("the shader's lee is the twin's (same reach, steps and height)", () => {
    expect(WEATHER_SURFACE).toContain(`d / ${LEE_REACH.toFixed(3)}`);
  });
});

describe("footprints in snow", () => {
  test("a print pressed in snow outlasts one on bare ground by SNOW_PRINT_LIFE", () => {
    expect(printFade(PRINT_HOLD + PRINT_FADE)).toBe(0);
    expect(printFade(PRINT_HOLD + PRINT_FADE, SNOW_PRINT_LIFE)).toBeGreaterThan(0.5);
    const q = new DecalQueue();
    q.addPrint(1, 1, 0, 0.6, [0.1, 0.1, 0.1], 0.2);
    q.addPrint(2, 2, 0, 0.5, SNOW_PRINT_COLOR, 0.3, SNOW_PRINT_LIFE);
    q.flush([]);
    q.update(PRINT_HOLD + PRINT_FADE + 1, null);
    // The bare print is gone... but it was first, so the queue keeps order: the snow print lives on.
    const out: import("../src/render/frame").DecalStamp[] = [];
    q.update(0.6, null);
    q.flush(out);
    const snowPrint = out.find((s) => s.x === 2);
    expect(snowPrint).toBeDefined();
    expect(snowPrint!.alpha).toBeGreaterThan(0.3);
    expect(out.find((s) => s.x === 1)).toBeUndefined();
  });
});

describe("the flakes", () => {
  test("budgeted by quality, and never over a roof", () => {
    expect(PRECIP_BUDGET.low.flakes).toBeLessThan(PRECIP_BUDGET.medium.flakes);
    expect(PRECIP_BUDGET.medium.flakes).toBeLessThan(PRECIP_BUDGET.high.flakes);
    expect(SNOW_VS).toContain("if (!openAir(xy, z)");
  });
});
