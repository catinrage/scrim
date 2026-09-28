/**
 * Team skins on the client: the one table (client/rig/skins.ts) the soldier
 * shader's tables are generated from (render/glsl/entity-soldier-skins.ts)
 * and the settings menu shows.
 */
import { describe, expect, test } from "bun:test";
import { ALL_SKINS, CAMO, HEAD, PACK, SKINS, skinIds, skinIndex, skinLook, TEAM_COLOR, TORSO } from "../src/client/rig/skins";
import { SKIN_GLSL } from "../src/render/glsl/entity-soldier-skins";
import { SKINS_PER_TEAM } from "../src/sim/skins";

const inRange = (ids: Readonly<Record<string, number>>, v: number) => Object.values(ids).includes(v);

describe("the skin table (client/rig/skins.ts)", () => {
  test("four looks a team, each named, with a unique id and valid parts; the classic looks first", () => {
    expect(SKINS[0]).toHaveLength(SKINS_PER_TEAM);
    expect(SKINS[1]).toHaveLength(SKINS_PER_TEAM);
    expect(new Set(ALL_SKINS.map((s) => s.id)).size).toBe(8);
    expect(SKINS[0].map((s) => s.name)).toEqual(["Desert Raiders", "Street Crew", "Guerrilla", "Mercenary"]);
    expect(SKINS[1].map((s) => s.name)).toEqual(["Task Force", "Urban SWAT", "Arctic", "Recon"]);
    for (const s of ALL_SKINS) {
      expect(s.note.length).toBeGreaterThan(10);
      expect(inRange(HEAD, s.head) && inRange(TORSO, s.torso) && inRange(PACK, s.pack)).toBe(true);
      expect(inRange(CAMO, s.camo) && inRange(CAMO, s.legCamo)).toBe(true);
      for (const c of [s.cloth, s.pants, s.vest, s.strap, s.boot, s.glove, s.packColor, s.face, s.gear, s.neck, s.torsoSize]) {
        for (const v of c) expect(v >= 0 && v <= 1 && Number.isFinite(v)).toBe(true);
      }
    }
  });

  test("every look has its own headgear and its own kit on the torso: different shapes from above, not only colours", () => {
    expect(new Set(ALL_SKINS.map((s) => s.head)).size).toBe(8);
    expect(new Set(ALL_SKINS.map((s) => `${s.torso}/${s.pack}`)).size).toBe(8);
  });

  test("looks by index and by settings id; an unknown one is the team's classic look", () => {
    expect(skinLook(0, 2).id).toBe("guerrilla");
    expect(skinLook(1, 3).id).toBe("recon");
    expect(skinLook(1, 9).id).toBe("taskforce");
    expect(skinIndex(0, "mercenary")).toBe(3);
    expect(skinIndex(1, "mercenary")).toBe(-1);
    expect(skinIds(1)).toEqual(["taskforce", "swat", "arctic", "recon"]);
  });

  test("the shader's tables are this table, in the sim's order (team × 4 + skin)", () => {
    const styles = [...SKIN_GLSL.matchAll(/ivec4\((\d+), (\d+), (\d+), (\d+)\)/g)].map((m) => m.slice(1, 5).map(Number));
    expect(styles.slice(0, 8)).toEqual(ALL_SKINS.map((s) => [s.head, s.torso, s.pack, s.camo]));
    expect(styles.slice(8, 16)).toEqual(ALL_SKINS.map((s) => [s.legCamo, s.rolled ? 1 : 0, s.knees ? 1 : 0, 0]));
    const cloth = SKIN_GLSL.match(/const vec3 SK_CLOTH\[8\] = vec3\[8\]\((.*)\);/)![1]!;
    const values = [...cloth.matchAll(/vec3\(([^)]*)\)/g)].map((m) => m[1]!.split(",").map(Number));
    expect(values).toEqual(ALL_SKINS.map((s) => [...s.cloth]));
    // The team colours stay where they were (the classic looks keep their identity).
    expect(TEAM_COLOR).toEqual([
      [0.62, 0.03, 0.07],
      [0.05, 0.19, 0.78],
    ]);
  });
});
