/**
 * The scoreboard of a big match (ui/scoreboard.ts `scoreLayout`): 64 rows on one screen, never scrolled — two sides
 * of 32 in dense rows, a free-for-all's 64 in two columns of 32; a match of ten as it always was.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { createMatch } from "../src/sim/recipe";
import { Scoreboard, scoreColumns, scoreLayout, scoreRows } from "../src/ui/scoreboard";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

const YARD = mapById("dust-yard");
let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

describe("a scoreboard of 64", () => {
  test("the layout: roomy for ten, compact past a dozen a column, dense past twenty; a lone section past sixteen in two columns", () => {
    const rows = (n: number) => ({ rows: Array.from({ length: n }, (_, i) => i) });
    expect(scoreLayout([rows(5), rows(5)])).toEqual({ columns: [1, 1], density: "roomy" });
    expect(scoreLayout([rows(16), rows(16)])).toEqual({ columns: [1, 1], density: "compact" });
    expect(scoreLayout([rows(32), rows(32)])).toEqual({ columns: [1, 1], density: "dense" });
    expect(scoreLayout([rows(6)])).toEqual({ columns: [1], density: "roomy" });
    expect(scoreLayout([rows(20)])).toEqual({ columns: [2], density: "roomy" });
    expect(scoreLayout([rows(64)])).toEqual({ columns: [2], density: "dense" });
    expect(scoreLayout([rows(22), rows(21), rows(21)])).toEqual({ columns: [1, 1, 1], density: "dense" });
    expect(scoreColumns([1, 2, 3, 4, 5], 2)).toEqual([[1, 2, 3], [4, 5]]);
    expect(scoreColumns([], 2)).toEqual([[], []]);
  });

  test("32 v 32: a dense table a side, every one of the 64 in it, the player's row lit", () => {
    const { sim, players } = createMatch({ mode: "tdm", map: YARD, bots: [31, 32], options: { players: [{ name: "Ada", team: 0 }] } });
    const teams = scoreRows(sim.state, players[0]!);
    expect(teams.map((t) => t.rows.length)).toEqual([32, 32]);
    const d = (dom = installFakeDom());
    const board = new Scoreboard(d.document.querySelector<FakeElement>("#ui") as unknown as HTMLElement, "Dust Yard");
    board.show(true);
    board.render(sim.state, players[0]!, "Team Deathmatch · First to 25 kills");
    expect(board.root.dataset.density).toBe("dense");
    expect(d.document.querySelectorAll<FakeElement>("tbody").map((b) => b.children.length)).toEqual([32, 32]);
    expect(d.document.querySelectorAll<FakeElement>(".score-row.is-local").map((r) => r.querySelector<FakeElement>(".score-name")!.textContent)).toEqual(["Ada"]);
  });

  test("a free-for-all of 64: its one section in two columns of 32, best first down the first", () => {
    const { sim, players } = createMatch({ mode: "dm", map: YARD, bots: [63], options: { players: [{ name: "Ada", team: 0 }] } });
    sim.state.soldiers[5]!.kills = 9;
    const d = (dom = installFakeDom());
    const board = new Scoreboard(d.document.querySelector<FakeElement>("#ui") as unknown as HTMLElement, "Dust Yard");
    board.show(true);
    board.render(sim.state, players[0]!, "Deathmatch · First to 15 kills");
    const bodies = d.document.querySelectorAll<FakeElement>("tbody");
    expect([board.root.dataset.density, bodies.map((b) => b.children.length)]).toEqual(["dense", [32, 32]]);
    expect(bodies[0]!.children[0]!.querySelector<FakeElement>(".score-name")!.textContent).toBe(sim.state.soldiers[5]!.name);
    // Back to a small match: one table again, roomy.
    const small = createMatch({ mode: "dm", map: YARD, bots: [5], options: { players: [{ name: "Ada", team: 0 }] } });
    board.render(small.sim.state, small.players[0]!, null);
    expect([board.root.dataset.density, d.document.querySelectorAll<FakeElement>("tbody").map((b) => b.children.length)]).toEqual(["roomy", [6]]);
  });
});
