/**
 * Team skins on the client: the kits (client/rig/skins.ts) each team look
 * wears (client/looks/team-looks.ts), the palette the soldier shader's tables
 * are generated from (render/glsl/entity-soldier-skins.ts: every look's kits
 * in registry order) and the settings menu shows.
 */
import { describe, expect, test } from "bun:test";
import { paletteRows, skinIndex, skinOf, TEAM_LOOKS } from "../src/client/looks/team-looks";
import { INFECTED } from "../src/sim/content/deadwatch-roster";
import { HOLLOW_SKINS } from "../src/client/looks/nightfall/sides";
import { CAMO, HEAD, INFECTION, PACK, RAIDERS, TASK_FORCE, TORSO } from "../src/client/rig/skins";
import { skinGlsl } from "../src/render/glsl/entity-soldier-skins";
import { TEAMS } from "../src/sim/content";

const inRange = (ids: Readonly<Record<string, number>>, v: number) => Object.values(ids).includes(v);
const SANDBOX = [...RAIDERS, ...TASK_FORCE];

describe("the skin table (client/rig/skins.ts)", () => {
  test("four looks a team, each named, with a unique id and valid parts; the classic looks first", () => {
    const raiders = TEAM_LOOKS.get("raiders");
    const force = TEAM_LOOKS.get("taskforce");
    expect(raiders.skins).toHaveLength(TEAMS.get("raiders").skins);
    expect(force.skins).toHaveLength(TEAMS.get("taskforce").skins);
    expect(new Set(paletteRows().map((r) => r.skin.id)).size).toBe(paletteRows().length);
    expect(raiders.skins.map((s) => s.name)).toEqual(["Desert Raiders", "Street Crew", "Guerrilla", "Mercenary"]);
    expect(force.skins.map((s) => s.name)).toEqual(["Task Force", "Urban SWAT", "Arctic", "Recon"]);
    for (const { skin: s } of paletteRows()) {
      expect(s.note.length).toBeGreaterThan(10);
      expect(inRange(HEAD, s.head) && inRange(TORSO, s.torso) && inRange(PACK, s.pack)).toBe(true);
      expect(inRange(CAMO, s.camo) && inRange(CAMO, s.legCamo)).toBe(true);
      for (const c of [s.cloth, s.pants, s.vest, s.strap, s.boot, s.glove, s.packColor, s.face, s.gear, s.neck, s.torsoSize]) {
        for (const v of c) expect(v >= 0 && v <= 1 && Number.isFinite(v)).toBe(true);
      }
    }
  });

  test("every sandbox look has its own headgear and its own kit on the torso: different shapes from above, not only colours", () => {
    expect(new Set(SANDBOX.map((s) => s.head)).size).toBe(8);
    expect(new Set(SANDBOX.map((s) => `${s.torso}/${s.pack}`)).size).toBe(8);
  });

  test("field equipment follows the kit, including in free-for-all, and leaves infected actors alone", () => {
    expect(SANDBOX.every((s) => s.fieldKit)).toBe(true);
    expect(TEAM_LOOKS.get("everyone").skins.every((s) => s.fieldKit)).toBe(true);
    const rows = paletteRows();
    const infected = rows.filter(({ skin }) => skin.id.startsWith("infected-"));
    expect(infected.length).toBeGreaterThan(0);
    expect(infected.every(({ skin }) => !skin.fieldKit)).toBe(true);
    expect(skinGlsl()).toContain(`bool[${rows.length}](${rows.map(({ skin }) => !!skin.fieldKit).join(", ")})`);
  });

  test("every strain and both Hollow kits use the infected anatomy, isolated from other skins", () => {
    const ids = new Set([...INFECTED, ...HOLLOW_SKINS].map(({ id }) => id));
    const rows = paletteRows().map(({ skin }) => skin);
    const infected = rows.filter((s) => s.infection);
    expect(new Set(infected.map((s) => s.id))).toEqual(ids);
    for (const skin of infected) {
      expect(inRange(INFECTION, skin.infection!)).toBe(true);
      expect(!!skin.bones).toBe(false);
    }
    expect(skinGlsl()).toContain(`SK_ROT[${rows.length}] = int[${rows.length}](${rows.map((s) => s.infection ?? 0).join(", ")})`);
  });

  test("looks by index and by settings id; an unknown one is the team's classic look", () => {
    const raiders = TEAM_LOOKS.get("raiders");
    const force = TEAM_LOOKS.get("taskforce");
    expect(skinOf(raiders, 2).id).toBe("guerrilla");
    expect(skinOf(force, 3).id).toBe("recon");
    expect(skinOf(force, 9).id).toBe("taskforce");
    expect(skinIndex(raiders, "mercenary")).toBe(3);
    expect(skinIndex(force, "mercenary")).toBe(-1);
    expect(force.skins.map((s) => s.id)).toEqual(["taskforce", "swat", "arctic", "recon"]);
  });

  test("the shader's tables are the palette: every look's kits in registry order, the sandbox's two first", () => {
    const skinShader = skinGlsl();
    const rows = paletteRows().map((r) => r.skin);
    expect(rows.slice(0, 8)).toEqual(SANDBOX);
    const n = rows.length;
    const styles = [...skinShader.matchAll(/ivec4\((\d+), (\d+), (\d+), (\d+)\)/g)].map((m) => m.slice(1, 5).map(Number));
    expect(styles.slice(0, n)).toEqual(rows.map((s) => [s.head, s.torso, s.pack, s.camo]));
    expect(styles.slice(n, 2 * n)).toEqual(rows.map((s) => [s.legCamo, s.rolled ? 1 : 0, s.knees ? 1 : 0, s.soft ? 1 : 0]));
    const cloth = skinShader.match(new RegExp(`const vec3 SK_CLOTH\\[${n}\\] = vec3\\[${n}\\]\\((.*)\\);`))![1]!;
    const values = [...cloth.matchAll(/vec3\(([^)]*)\)/g)].map((m) => m[1]!.split(",").map(Number));
    expect(values).toEqual(rows.map((s) => [...s.cloth]));
    // The team colours stay where they were (the classic looks keep their identity).
    expect([TEAM_LOOKS.get("raiders").color, TEAM_LOOKS.get("taskforce").color]).toEqual([
      [0.62, 0.03, 0.07],
      [0.05, 0.19, 0.78],
    ]);
  });
});
