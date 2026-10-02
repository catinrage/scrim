/**
 * The scoreboard's PING column (ui/scoreboard.ts): every player's round trip as the match's server measured it
 * (server/latency.ts), beside its row — whole milliseconds, amber and red from the bounds the corner readout has
 * (ui/net-info.ts); a bot reads BOT; a player whose link is down and whose seat is held reads "…"; alone, with no
 * link to time, a human reads "–". The column is always there.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { LATENCY_AWAY } from "../src/net/protocol";
import { netInfo, PING_BAD, PING_POOR, pingTone } from "../src/ui/net-info";
import { pingCell, Scoreboard, SCORE_COLUMNS, scoreRows, type ScoreRow } from "../src/ui/scoreboard";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { addAt, rangeSim } from "./sim-fixtures";

let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

function match() {
  const sim = rangeSim({ rules: { botsAi: false } });
  const ada = addAt(sim, 5.5, 3.5, { name: "Ada" });
  const bo = addAt(sim, 6.5, 3.5, { name: "Bo" });
  const hawk = addAt(sim, 7.5, 3.5, { name: "Hawk", isBot: true });
  const cy = addAt(sim, 20.5, 3.5, { team: 1, name: "Cy" });
  const viper = addAt(sim, 22.5, 3.5, { team: 1, name: "Viper", isBot: true });
  return { sim, ada, bo, hawk, cy, viper };
}

/** Each row's name and what its PING cell reads, team by team. */
const cells = (rows: readonly { readonly rows: readonly ScoreRow[] }[]): string[] => rows.flatMap((t) => t.rows.map((r) => `${r.name} ${r.ping.text} ${r.ping.tone}`)).sort();

describe("the scoreboard's PING column", () => {
  test("is the last column, and is always there", () => {
    expect(SCORE_COLUMNS.at(-1)).toEqual({ key: "ping", head: "Ping", title: "Round trip to the server, ms" });
    expect(SCORE_COLUMNS.map((c) => c.head)).toEqual(["Name", "K", "A", "D", "Ping"]);
  });

  test("on a server: a human's round trip in whole milliseconds, its own row too; a bot reads BOT; a dropped player reads …", () => {
    const { sim, ada, bo, cy } = match();
    const latency = new Map([
      [ada.id, 42],
      [bo.id, LATENCY_AWAY],
      [cy.id, 131],
    ]);
    const rows = scoreRows(sim.state, ada.id, latency);
    expect(cells(rows)).toEqual(["Ada 42 ok", "Bo … none", "Cy 131 warn", "Hawk BOT bot", "Viper BOT bot"]);
    // The player's own row is lit, and reads its own figure.
    expect(rows[0]!.rows.find((r) => r.local)).toMatchObject({ name: "Ada", ping: { text: "42", tone: "ok" } });
  });

  test("alone — a match stepped in the page, no link — humans read – and bots BOT", () => {
    const { sim, ada } = match();
    for (const none of [undefined, null, new Map<number, number>()]) {
      expect(cells(scoreRows(sim.state, ada.id, none))).toEqual(["Ada – none", "Bo – none", "Cy – none", "Hawk BOT bot", "Viper BOT bot"]);
    }
  });

  test("a human the server has no figure for yet reads –, beside those it has", () => {
    const { sim, ada, cy } = match();
    expect(cells(scoreRows(sim.state, ada.id, new Map([[cy.id, 7]])))).toEqual(["Ada – none", "Bo – none", "Cy 7 ok", "Hawk BOT bot", "Viper BOT bot"]);
  });

  test("amber from 120 and red from 200: the corner readout's own bounds", () => {
    expect([PING_POOR, PING_BAD]).toEqual([120, 200]);
    const tones = [0, 119, 120, 199, 200, 999].map((ms) => pingCell(false, ms).tone);
    expect(tones).toEqual(["ok", "ok", "warn", "warn", "bad", "bad"]);
    // The same figure reads the same tone in the corner (ui/net-info.ts) as on the board.
    for (const ms of [0, 119, 120, 199, 200, 999]) {
      const corner = netInfo(60, { ping: ms, jitter: 0, states: 64, behind: 0, room: 0, waiting: 0, rate: 1, lead: 0, correction: 0, exact: 1, replayed: 0, held: 0, lane: "stream", lossIn: Number.NaN, lossOut: Number.NaN, stood: 0 }, 1)[0].values[1].tone;
      expect([ms, pingCell(false, ms).tone]).toEqual([ms, corner]);
      expect(pingTone(ms)).toBe(corner);
    }
    // A bot is a bot whatever is said of it; what is no figure reads as none.
    expect(pingCell(true, 12)).toEqual({ text: "BOT", tone: "bot" });
    expect(pingCell(false, Number.NaN)).toEqual({ text: "–", tone: "none" });
    expect(pingCell(false, 41.6)).toEqual({ text: "42", tone: "ok" });
  });

  test("a figure that changes re-prints the board: the rows carry it", () => {
    const { sim, ada } = match();
    const before = JSON.stringify(scoreRows(sim.state, ada.id, new Map([[ada.id, 42]])));
    const after = JSON.stringify(scoreRows(sim.state, ada.id, new Map([[ada.id, 43]])));
    expect(after).not.toBe(before);
  });

  test("as the page prints it: a PING head at the right of each team's table, and a cell a row with what it reads and how", () => {
    const d = (dom = installFakeDom());
    const { sim, ada, bo, cy } = match();
    const mount = d.document.querySelector<FakeElement>("#ui")!;
    const board = new Scoreboard(mount as unknown as HTMLElement, "Dust Yard");
    board.show(true);
    board.render(sim.state, ada.id, null, new Map([[ada.id, 42], [bo.id, LATENCY_AWAY], [cy.id, 213]]));
    const heads = d.document.querySelectorAll<FakeElement>(".score-table th").map((th) => `${th.className}:${th.textContent}`);
    // (Two teams, a table each.)
    expect(heads).toEqual([...Array(2)].flatMap(() => ["c-name:Name", "c-kills:K", "c-assists:A", "c-deaths:D", "c-ping:Ping"]));
    const read = (): string[] => d.document.querySelectorAll<FakeElement>(".score-row").map((tr) => {
      const name = tr.querySelector<FakeElement>(".score-name")!.textContent;
      const ping = tr.querySelector<FakeElement>(".c-ping")!;
      return `${name} ${ping.textContent} ${ping.dataset.tone}`;
    });
    expect(read().sort()).toEqual(["Ada 42 ok", "Bo … none", "Cy 213 bad", "Hawk BOT bot", "Viper BOT bot"]);
    // The last cell of every row is its PING.
    for (const tr of d.document.querySelectorAll<FakeElement>(".score-row")) expect(tr.children.at(-1)!.className).toBe("c-num c-ping");
    // A figure changed: the board is printed again; alone, the column stays, and says there is nothing to say.
    board.render(sim.state, ada.id, null, new Map([[ada.id, 58], [bo.id, 30], [cy.id, 119]]));
    expect(read().sort()).toEqual(["Ada 58 ok", "Bo 30 ok", "Cy 119 ok", "Hawk BOT bot", "Viper BOT bot"]);
    board.render(sim.state, ada.id, null, null);
    expect(read().sort()).toEqual(["Ada – none", "Bo – none", "Cy – none", "Hawk BOT bot", "Viper BOT bot"]);
  });
});
