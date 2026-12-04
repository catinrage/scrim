/**
 * Friend or foe is the relations' (foundation P6a; sim/teams/teams.ts): no
 * code compares two sides' teams (`a.team === b.team`) — a free-for-all, allies
 * across teams and neutral sides would all break it. Asking whether a soldier
 * is on a given team (`s.team === team`: a roster, a scoreboard's section) is
 * membership, not a relation, and stays.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";

const ROOT = `${import.meta.dir}/..`;

/** Two sides' teams compared: `x.team === y.team`, `a.b.team !== c.team` … */
const SIDES_COMPARED = /\b[\w$]+(?:\.[\w$]+)*\.team\s*[!=]==?\s*[\w$]+(?:\.[\w$]+)*\.team\b/;

/** Where the rule itself lives. */
const ALLOWED = new Set(["src/sim/teams/teams.ts"]);

describe("friend or foe goes through the relations", () => {
  test("the pattern finds two sides' teams compared, and only that", () => {
    for (const bad of ["a.team === b.team", "killer.team !== victim.team", "me.team===s.team", "ctx.me.team == o.team"]) expect({ bad, found: SIDES_COMPARED.test(bad) }).toEqual({ bad, found: true });
    for (const ok of ["s.team === team", "t.team === 0", "teamOf(a) === teamOf(b)", "a.teams === b.teams"]) expect({ ok, found: SIDES_COMPARED.test(ok) }).toEqual({ ok, found: false });
  });

  test("no module of the game — the sim, the client, the ui, the renderer, the audio — compares two sides' teams", async () => {
    for await (const raw of new Glob("src/**/*.ts").scan({ cwd: ROOT })) {
      const path = raw.replaceAll("\\", "/");
      if (ALLOWED.has(path)) continue;
      const code = (await Bun.file(`${ROOT}/${path}`).text()).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      const line = code.split("\n").find((l) => SIDES_COMPARED.test(l));
      expect({ path, line }).toEqual({ path, line: undefined });
    }
  });
});
