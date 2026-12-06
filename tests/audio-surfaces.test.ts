import { describe, expect, test } from "bun:test";
import { bounceGain, bounceSound, casingSound, impactSound, stepSound } from "../src/audio/surfaces";
import { FLOOR_SURFACE, WALL_SURFACE, type Surface } from "../src/sim/map-types";

const ALL: Surface[] = ["sand", "earth", "stone", "wood", "metal", "cloth", "flesh"];

describe("surface selection", () => {
  test("footsteps: sand, stone and wood (the plan's three) plus earth and metal", () => {
    expect(stepSound("sand")).toBe("sand");
    expect(stepSound("stone")).toBe("stone");
    expect(stepSound("wood")).toBe("wood");
    expect(stepSound("earth")).toBe("earth");
    expect(stepSound("metal")).toBe("metal");
    expect(stepSound("cloth")).toBe("sand");
  });

  test("every floor material of the map vocabulary has a footstep sound", () => {
    for (const surface of Object.values(FLOOR_SURFACE)) expect(["sand", "earth", "stone", "wood", "metal", "water"]).toContain(stepSound(surface));
  });

  test("casings tinkle on stone and metal, tick on wood, thud in sand", () => {
    expect(casingSound("stone")).toBe("tinkle");
    expect(casingSound("metal")).toBe("tinkle");
    expect(casingSound("wood")).toBe("tick");
    expect(casingSound("sand")).toBe("thud");
    expect(casingSound("earth")).toBe("thud");
  });

  test("grenades clack on stone, knock on wood, clang on metal, thud on soft ground", () => {
    expect(bounceSound("stone")).toBe("clack");
    expect(bounceSound("wood")).toBe("knock");
    expect(bounceSound("metal")).toBe("clang");
    for (const s of ["sand", "earth", "cloth"] as const) expect(bounceSound(s)).toBe("thud");
  });

  test("bullets crack stone, thock wood, ping metal and puff into sand and sandbags", () => {
    expect(impactSound("stone")).toBe("crack");
    expect(impactSound("wood")).toBe("thock");
    expect(impactSound("metal")).toBe("ping");
    expect(impactSound("sand")).toBe("puff");
    expect(impactSound("cloth")).toBe("puff");
    for (const surface of Object.values(WALL_SURFACE)) expect(["crack", "thock", "ping", "puff"]).toContain(impactSound(surface));
  });

  test("every surface maps somewhere in every family", () => {
    for (const s of ALL) {
      expect(stepSound(s)).toBeTruthy();
      expect(casingSound(s)).toBeTruthy();
      expect(bounceSound(s)).toBeTruthy();
      expect(impactSound(s)).toBeTruthy();
    }
  });

  test("bounce loudness grows with impact speed, within 0..1", () => {
    expect(bounceGain(0.4)).toBeGreaterThan(0);
    expect(bounceGain(2)).toBeLessThan(bounceGain(6));
    expect(bounceGain(60)).toBe(1);
  });
});
