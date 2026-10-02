/**
 * The scoreboard (Tab, held): kills, assists and deaths (K · A · D; assists:
 * sim/assists.ts) per team, a section per team in play side by side in its
 * colour (two, three … or one for a free-for-all), each with its members'
 * kill total, the local player's row lit. Rows are sorted by kills, then
 * assists, then fewest deaths, then name (scoreRows, tested). (A game mode's
 * own team score, `TeamState.score`, is its HUD's: ui/mode-hud.ts.)
 */
import { teamCss } from "../client/looks/team-looks";
import { rosterOf } from "../sim/interest/roster";
import { teamDef } from "../sim/teams/teams";
import type { TeamId } from "../sim/types";
import { el, fromHtml, part, show, Writer } from "./dom";
import type { KnownState } from "../sim/known";

export interface ScoreRow {
  id: number;
  name: string;
  kills: number;
  assists: number;
  deaths: number;
  bot: boolean;
  alive: boolean;
  local: boolean;
}

export interface TeamScore {
  team: TeamId;
  name: string;
  /** Its members' kills and deaths, added up. */
  kills: number;
  deaths: number;
  rows: ScoreRow[];
}

/**
 * What the scoreboard reads: everyone's row and the teams in play. The rows are the state's roster
 * (sim/interest/roster.ts): what a server sent with it — everyone in the match, whether or not the state holds
 * their body — or, in a match that is stepped where it is shown, its soldiers'.
 */
export type ScoreView = Readonly<Pick<KnownState, "soldiers" | "teams" | "relations" | "roster">>;

/** Every team's rows and totals, best first, in team order. */
export function scoreRows(state: ScoreView, localId: number): TeamScore[] {
  const roster = rosterOf(state);
  return state.teams.map((_, team) => {
    // (The players — the roster: something a soldier summoned has no row, sim/summons/summon.ts.)
    const rows = roster
      .filter((s) => s.team === team)
      .map((s) => ({ id: s.id, name: s.name, kills: s.kills, assists: s.assists, deaths: s.deaths, bot: s.isBot, alive: s.alive, local: s.id === localId }))
      .sort((a, b) => b.kills - a.kills || b.assists - a.assists || a.deaths - b.deaths || a.name.localeCompare(b.name));
    return {
      team,
      name: teamDef(state, team).name,
      kills: rows.reduce((n, r) => n + r.kills, 0),
      deaths: rows.reduce((n, r) => n + r.deaths, 0),
      rows,
    };
  });
}

/** The foot line in the sandbox (a game mode's is its name and goal). */
export const SANDBOX_FOOT = "Sandbox · kills, assists and deaths since the yard was opened";

export class Scoreboard {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly teamsBox: HTMLElement;
  private readonly footLine: HTMLElement;
  private bodies: HTMLElement[] = [];
  private totals: HTMLElement[] = [];
  /** The teams the sections were built for (their definitions, in order). */
  private built = "";
  private lastKey = "";

  constructor(mount: HTMLElement, mapName: string) {
    this.root = fromHtml(`
      <section class="scoreboard" data-ui="scoreboard" aria-label="Scoreboard" hidden>
        <header class="score-head">
          <p class="eyebrow">Scoreboard</p>
          <h2 class="score-title" data-ui="score-map"></h2>
        </header>
        <div class="score-teams" data-ui="score-teams"></div>
        <p class="score-foot" data-ui="score-foot">${SANDBOX_FOOT}</p>
      </section>`);
    part(this.root, "score-map").textContent = mapName;
    this.teamsBox = part(this.root, "score-teams");
    this.footLine = part(this.root, "score-foot");
    mount.append(this.root);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(on: boolean): void {
    show(this.root, on);
  }

  /** `foot`: the line under the tables — a game mode's name and goal (null: the sandbox's). */
  render(state: ScoreView, localId: number, foot: string | null = null): void {
    if (this.root.hidden) return;
    this.w.text(this.footLine, foot ?? SANDBOX_FOOT);
    this.build(state);
    const teams = scoreRows(state, localId);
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
          tr.append(name, el("td", "c-num", String(r.kills)), el("td", "c-num c-assists", String(r.assists)), el("td", "c-num", String(r.deaths)));
          return tr;
        }),
      );
    });
  }

  /** A section per team in play, in its name and colour (built once per set of teams). */
  private build(state: ScoreView): void {
    const key = state.teams.map((t) => t.def).join(",");
    if (key === this.built) return;
    this.built = key;
    this.lastKey = "";
    this.bodies = [];
    this.totals = [];
    this.teamsBox.replaceChildren();
    this.teamsBox.style.setProperty("--team-count", String(Math.max(1, state.teams.length)));
    state.teams.forEach((_, team) => {
      const box = el("div", "score-team");
      const color = teamCss(state, team);
      if (color) box.style.setProperty("--team", color);
      const head = el("div", "score-team-head");
      head.append(el("span", "score-team-name", teamDef(state, team).name));
      const total = el("span", "score-team-total");
      head.append(total);
      const table = fromHtml(`<table class="score-table"><thead><tr><th class="c-name">Name</th><th title="Kills">K</th><th title="Assists">A</th><th title="Deaths">D</th></tr></thead><tbody></tbody></table>`);
      const body = table.querySelector("tbody")!;
      box.append(head, table);
      this.teamsBox.append(box);
      this.bodies.push(body);
      this.totals.push(total);
    });
  }
}
