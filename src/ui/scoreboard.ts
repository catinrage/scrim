/**
 * The scoreboard (Tab, held): kills and deaths per team in the sandbox, the
 * two teams side by side in their colours, the local player's row lit.
 * Rows are sorted by kills, then fewest deaths, then name (scoreRows, tested).
 */
import type { Soldier } from "../sim/state";
import { TEAMS, type Team } from "../sim/types";
import { el, fromHtml, part, show, Writer } from "./dom";
import { TEAM_CSS, TEAM_NAME } from "./format";

export interface ScoreRow {
  id: number;
  name: string;
  kills: number;
  deaths: number;
  bot: boolean;
  alive: boolean;
  local: boolean;
}

export interface TeamScore {
  team: Team;
  name: string;
  kills: number;
  deaths: number;
  rows: ScoreRow[];
}

/** Both teams' rows and totals, best first. */
export function scoreRows(soldiers: readonly Soldier[], localId: number): TeamScore[] {
  return TEAMS.map((team) => {
    const rows = soldiers
      .filter((s) => s.team === team)
      .map((s) => ({ id: s.id, name: s.name, kills: s.kills, deaths: s.deaths, bot: s.isBot, alive: s.alive, local: s.id === localId }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
    return {
      team,
      name: TEAM_NAME[team],
      kills: rows.reduce((n, r) => n + r.kills, 0),
      deaths: rows.reduce((n, r) => n + r.deaths, 0),
      rows,
    };
  });
}

export class Scoreboard {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly bodies: HTMLElement[] = [];
  private readonly totals: HTMLElement[] = [];
  private lastKey = "";

  constructor(mount: HTMLElement, mapName: string) {
    this.root = fromHtml(`
      <section class="scoreboard" data-ui="scoreboard" aria-label="Scoreboard" hidden>
        <header class="score-head">
          <p class="eyebrow">Scoreboard</p>
          <h2 class="score-title" data-ui="score-map"></h2>
        </header>
        <div class="score-teams" data-ui="score-teams"></div>
        <p class="score-foot">Sandbox · kills and deaths since the yard was opened</p>
      </section>`);
    part(this.root, "score-map").textContent = mapName;
    const teams = part(this.root, "score-teams");
    for (const team of TEAMS) {
      const box = el("div", "score-team");
      box.style.setProperty("--team", TEAM_CSS[team]);
      const head = el("div", "score-team-head");
      head.append(el("span", "score-team-name", TEAM_NAME[team]));
      const total = el("span", "score-team-total");
      head.append(total);
      const table = fromHtml(`<table class="score-table"><thead><tr><th class="c-name">Name</th><th>K</th><th>D</th></tr></thead><tbody></tbody></table>`);
      const body = table.querySelector("tbody")!;
      box.append(head, table);
      teams.append(box);
      this.bodies.push(body);
      this.totals.push(total);
    }
    mount.append(this.root);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(on: boolean): void {
    show(this.root, on);
  }

  render(soldiers: readonly Soldier[], localId: number): void {
    if (this.root.hidden) return;
    const teams = scoreRows(soldiers, localId);
    const key = JSON.stringify(teams);
    if (key === this.lastKey) return;
    this.lastKey = key;
    teams.forEach((t, i) => {
      this.w.text(this.totals[i]!, String(t.kills));
      this.bodies[i]!.replaceChildren(
        ...t.rows.map((r) => {
          const tr = el("tr", `score-row${r.local ? " is-local" : ""}${r.alive ? "" : " is-dead"}`);
          const name = el("td", "c-name");
          name.append(el("span", "score-name", r.name));
          if (r.bot) name.append(el("span", "score-tag", "bot"));
          if (!r.alive) name.append(el("span", "score-tag score-tag--dead", "down"));
          tr.append(name, el("td", "c-num", String(r.kills)), el("td", "c-num", String(r.deaths)));
          return tr;
        }),
      );
    });
  }
}
