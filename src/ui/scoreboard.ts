/**
 * The scoreboard (Tab, held): kills, assists and deaths (K · A · D; assists:
 * sim/assists.ts) per team, a section per team in play side by side in its
 * colour (two, three … or one for a free-for-all), each with its members'
 * kill total, the local player's row lit. Rows are sorted by kills, then
 * assists, then fewest deaths, then name (scoreRows, tested). (A game mode's
 * own team score, `TeamState.score`, is its HUD's: ui/mode-hud.ts.)
 *
 * The last column is everyone's PING: the round trip the match's server
 * measured (server/latency.ts) in whole milliseconds, amber and red from the
 * corner readout's own bounds (ui/net-info.ts); a bot reads BOT; a player
 * whose link is down and whose seat is held, "…"; a human nobody has timed —
 * alone, a match stepped in the page has no link — "–". It is always there.
 *
 * A big match (64 soldiers: sim/recipe.ts MAX_PLAYERS) fits on one screen without scrolling — the board is held with
 * Tab and takes no pointer: its rows grow compact and then dense as its longest column grows, and a free-for-all's one
 * section splits its rows into two columns (`scoreLayout`, tested).
 */
import { teamCss } from "../client/looks/team-looks";
import { LATENCY_AWAY } from "../net/protocol";
import { rosterOf } from "../sim/interest/roster";
import { teamDef } from "../sim/teams/teams";
import type { TeamId } from "../sim/types";
import { el, fromHtml, part, safeCssColor, show, Writer } from "./dom";
import { pingTone, type NetInfoTone } from "./net-info";
import type { KnownState } from "../sim/known";

/** What a PING cell reads, and how: a figure by its tone, a bot's "BOT", or nothing to say. */
export interface PingCell {
  readonly text: string;
  readonly tone: NetInfoTone | "bot";
}

const PING_BOT: PingCell = { text: "BOT", tone: "bot" };
const PING_NONE: PingCell = { text: "–", tone: "none" };
const PING_AWAY: PingCell = { text: "…", tone: "none" };

/** The PING cell of a row: `bot`, or a human whose round trip the server said is `ms` (undefined, or no number: it said none). */
export function pingCell(bot: boolean, ms: number | undefined): PingCell {
  if (bot) return PING_BOT;
  if (ms === LATENCY_AWAY) return PING_AWAY;
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return PING_NONE;
  const whole = Math.round(ms);
  return { text: String(whole), tone: pingTone(whole) };
}

/** The board's columns, in order: what each is headed (the print is the board's: upper case), and what the head says when asked. */
export const SCORE_COLUMNS: readonly { readonly key: string; readonly head: string; readonly title?: string }[] = [
  { key: "name", head: "Name" },
  { key: "kills", head: "K", title: "Kills" },
  { key: "assists", head: "A", title: "Assists" },
  { key: "deaths", head: "D", title: "Deaths" },
  { key: "ping", head: "Ping", title: "Round trip to the server, ms" },
];

export interface ScoreRow {
  id: number;
  name: string;
  kills: number;
  assists: number;
  deaths: number;
  bot: boolean;
  alive: boolean;
  local: boolean;
  /** Its PING cell. */
  ping: PingCell;
}

/** Every player's round trip by soldier, as the match's server said it (`ClientContext.latency`); none: nobody timed anyone. */
export type Latency = ReadonlyMap<number, number> | null | undefined;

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

/** Every team's rows and totals, best first, in team order; `latency`: everyone's round trip, for the PING column. */
export function scoreRows(state: ScoreView, localId: number, latency?: Latency): TeamScore[] {
  const roster = rosterOf(state);
  return state.teams.map((_, team) => {
    // (The players — the roster: something a soldier summoned has no row, sim/summons/summon.ts.)
    const rows = roster
      .filter((s) => s.team === team)
      .map((s) => ({ id: s.id, name: s.name, kills: s.kills, assists: s.assists, deaths: s.deaths, bot: s.isBot, alive: s.alive, local: s.id === localId, ping: pingCell(s.isBot, latency?.get(s.id)) }))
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

/** How tall a board's rows are: roomy, as it always was; compact and dense for a big match's long columns. */
export type ScoreDensity = "roomy" | "compact" | "dense";

/** Rows a column holds before it grows compact, then dense; a lone section's rows before they split into two columns. */
export const SCORE_FIT = { roomy: 12, compact: 20, split: 16 } as const;

/** How the board lays out `teams`: how many columns each section's rows run in (in order), and how tall its rows are. */
export interface ScoreLayout {
  readonly columns: readonly number[];
  readonly density: ScoreDensity;
}

/** The layout for `teams` (see the header): a lone section of more than SCORE_FIT.split rows in two columns; rows as tall as the longest column leaves room for. */
export function scoreLayout(teams: readonly { readonly rows: readonly unknown[] }[]): ScoreLayout {
  const columns = teams.map((t) => (teams.length === 1 && t.rows.length > SCORE_FIT.split ? 2 : 1));
  const longest = Math.max(0, ...teams.map((t, i) => Math.ceil(t.rows.length / columns[i]!)));
  return { columns, density: longest <= SCORE_FIT.roomy ? "roomy" : longest <= SCORE_FIT.compact ? "compact" : "dense" };
}

/** `rows` cut into `n` columns, top to bottom then on to the next: the first columns one longer where they do not share evenly. */
export function scoreColumns<T>(rows: readonly T[], n: number): T[][] {
  const per = Math.ceil(rows.length / Math.max(1, n));
  return Array.from({ length: Math.max(1, n) }, (_, i) => rows.slice(i * per, (i + 1) * per));
}

/** The foot line in the sandbox (a game mode's is its name and goal). */
export const SANDBOX_FOOT = "Sandbox · kills, assists and deaths since the yard was opened";

/** Tactical skull glyph for down/dead players in the aligned scoreboard indicator column. */
const DEAD_ICON = `<svg class="score-mark-icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" fill-rule="evenodd"><path d="M12 2.5C7.3 2.5 4 5.9 4 10.4c0 2.5 1.1 4.4 2.8 5.6l.5.4V20.5h2.4v-2.2h1.3v2.2h2v-2.2h1.3v2.2h2.4v-4.1l.5-.4c1.7-1.2 2.8-3.1 2.8-5.6 0-4.5-3.3-7.9-8-7.9ZM8.9 9.2a2.1 2.1 0 1 0 0 4.2a2.1 2.1 0 1 0 0-4.2Zm6.2 0a2.1 2.1 0 1 0 0 4.2a2.1 2.1 0 1 0 0-4.2ZM12 13.5l1.2 2.2H10.8Z"/></svg>`;

/** Tactical robot-head glyph for bot players in the aligned scoreboard indicator column. */
const BOT_ICON = `<svg class="score-mark-icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2a1.4 1.4 0 1 1 0 2.8A1.4 1.4 0 0 1 12 2Zm-.9 2.5h1.8v2.2h-1.8ZM2.8 10.6h.8v5h-.8a.8.8 0 0 1-.8-.8v-3.4a.8.8 0 0 1 .8-.8Zm17.6 0h.8a.8.8 0 0 1 .8.8v3.4a.8.8 0 0 1-.8.8h-.8Z"/><path fill-rule="evenodd" d="M7.1 6.5h9.8a2.6 2.6 0 0 1 2.6 2.6v8.1a2.6 2.6 0 0 1-2.6 2.6H7.1a2.6 2.6 0 0 1-2.6-2.6V9.1a2.6 2.6 0 0 1 2.6-2.6Zm2.1 3.95a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Zm5.6 0a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Zm-5.5 5.35a.8.8 0 1 0 0 1.6h5.4a.8.8 0 1 0 0-1.6Z"/></svg>`;

interface RowNodes {
  readonly tr: HTMLElement;
  readonly nameText: HTMLElement;
  readonly botMark: HTMLElement;
  readonly deadMark: HTMLElement;
  readonly kills: HTMLElement;
  readonly assists: HTMLElement;
  readonly deaths: HTMLElement;
  readonly ping: HTMLElement;
  name: string;
  killsVal: number;
  assistsVal: number;
  deathsVal: number;
  bot: boolean;
  alive: boolean;
  local: boolean;
  pingText: string;
  pingTone: string;
}

export class Scoreboard {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly teamsBox: HTMLElement;
  private readonly footLine: HTMLElement;
  /** Each section's tables' bodies (two for a lone section split in columns). */
  private bodies: HTMLElement[][] = [];
  /** Reusable row DOM nodes per team & column so dynamic cell changes update in place. */
  private rowPools: RowNodes[][][] = [];
  private totals: HTMLElement[] = [];
  /** The teams the sections were built for (their definitions, in order) and their columns. */
  private built = "";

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

  /** `foot`: the line under the tables — a game mode's name and goal (null: the sandbox's); `latency`: everyone's round trip (none: nobody timed anyone). */
  render(state: ScoreView, localId: number, foot: string | null = null, latency?: Latency): void {
    if (this.root.hidden) return;
    this.w.text(this.footLine, foot ?? SANDBOX_FOOT);
    const teams = scoreRows(state, localId, latency);
    const layout = scoreLayout(teams);
    this.build(state, layout);
    for (let i = 0; i < teams.length; i++) {
      const t = teams[i]!;
      this.w.text(this.totals[i]!, String(t.kills));
      const bodies = this.bodies[i]!;
      const pools = this.rowPools[i]!;
      const cols = scoreColumns(t.rows, bodies.length);
      for (let c = 0; c < bodies.length; c++) this.syncColumn(bodies[c]!, pools[c]!, cols[c]!);
    }
  }

  /** Reconcile one column's rows in place: reuse existing `<tr>` nodes and touch only cells that changed. */
  private syncColumn(body: HTMLElement, pool: RowNodes[], rows: readonly ScoreRow[]): void {
    while (pool.length > rows.length) pool.pop()!.tr.remove();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      let node = pool[i];
      if (!node) {
        node = this.createRow(r);
        pool.push(node);
        body.append(node.tr);
        continue;
      }
      if (node.local !== r.local) {
        node.local = r.local;
        node.tr.classList.toggle("is-local", r.local);
      }
      if (node.alive !== r.alive) {
        node.alive = r.alive;
        node.tr.classList.toggle("is-dead", !r.alive);
        node.deadMark.classList.toggle("is-on", !r.alive);
        node.deadMark.setAttribute("aria-hidden", r.alive ? "true" : "false");
      }
      if (node.bot !== r.bot) {
        node.bot = r.bot;
        node.botMark.classList.toggle("is-on", r.bot);
        node.botMark.setAttribute("aria-hidden", r.bot ? "false" : "true");
      }
      if (node.name !== r.name) {
        node.name = r.name;
        node.nameText.textContent = r.name;
      }
      if (node.killsVal !== r.kills) {
        node.killsVal = r.kills;
        node.kills.textContent = String(r.kills);
      }
      if (node.assistsVal !== r.assists) {
        node.assistsVal = r.assists;
        node.assists.textContent = String(r.assists);
      }
      if (node.deathsVal !== r.deaths) {
        node.deathsVal = r.deaths;
        node.deaths.textContent = String(r.deaths);
      }
      if (node.pingText !== r.ping.text) {
        node.pingText = r.ping.text;
        node.ping.textContent = r.ping.text;
      }
      if (node.pingTone !== r.ping.tone) {
        node.pingTone = r.ping.tone;
        node.ping.dataset.tone = r.ping.tone;
      }
    }
  }

  /** A player's row: name (and its aligned dead/bot icon slots), K · A · D, PING. */
  private createRow(r: ScoreRow): RowNodes {
    const tr = el("tr", `score-row${r.local ? " is-local" : ""}${r.alive ? "" : " is-dead"}`);
    const nameTd = el("td", "c-name");
    const nameCell = el("span", "score-name-cell");
    const nameText = el("span", "score-name", r.name);
    const marks = el("span", "score-marks");
    const deadMark = fromHtml(`<span class="score-mark score-mark--dead${r.alive ? "" : " is-on"}" title="Down" aria-label="Down" aria-hidden="${r.alive ? "true" : "false"}">${DEAD_ICON}</span>`);
    const botMark = fromHtml(`<span class="score-mark score-mark--bot${r.bot ? " is-on" : ""}" title="Bot" aria-label="Bot" aria-hidden="${r.bot ? "false" : "true"}">${BOT_ICON}</span>`);
    marks.append(deadMark, botMark);
    nameCell.append(nameText, marks);
    nameTd.append(nameCell);
    const kills = el("td", "c-num", String(r.kills));
    const assists = el("td", "c-num c-assists", String(r.assists));
    const deaths = el("td", "c-num", String(r.deaths));
    const ping = el("td", "c-num c-ping", r.ping.text);
    ping.dataset.tone = r.ping.tone;
    tr.append(nameTd, kills, assists, deaths, ping);
    return { tr, nameText, botMark, deadMark, kills, assists, deaths, ping, name: r.name, killsVal: r.kills, assistsVal: r.assists, deathsVal: r.deaths, bot: r.bot, alive: r.alive, local: r.local, pingText: r.ping.text, pingTone: r.ping.tone };
  }

  /** A section per team in play, in its name and colour, its rows in `layout`'s columns (built again when either changes). */
  private build(state: ScoreView, layout: ScoreLayout): void {
    this.w.data(this.root, "density", layout.density);
    const key = `${state.teams.map((t) => t.def).join(",")}|${layout.columns.join(",")}`;
    if (key === this.built) return;
    this.built = key;
    this.bodies = [];
    this.rowPools = [];
    this.totals = [];
    this.teamsBox.replaceChildren();
    this.teamsBox.style.setProperty("--team-count", String(Math.max(1, state.teams.length)));
    state.teams.forEach((_, team) => {
      const box = el("div", "score-team");
      const color = safeCssColor(teamCss(state, team));
      if (color) box.style.setProperty("--team", color);
      const head = el("div", "score-team-head");
      head.append(el("span", "score-team-name", teamDef(state, team).name));
      const total = el("span", "score-team-total");
      head.append(total);
      const heads = SCORE_COLUMNS.map((c) => `<th class="c-${c.key}"${c.title ? ` title="${c.title}"` : ""}>${c.head}</th>`).join("");
      const columns = layout.columns[team] ?? 1;
      const tables = el("div", "score-tables");
      tables.style.setProperty("--score-columns", String(columns));
      const bodies: HTMLElement[] = [];
      const pools: RowNodes[][] = [];
      for (let c = 0; c < columns; c++) {
        const table = fromHtml(`<table class="score-table"><thead><tr>${heads}</tr></thead><tbody></tbody></table>`);
        bodies.push(table.querySelector("tbody")!);
        pools.push([]);
        tables.append(table);
      }
      box.append(head, tables);
      this.teamsBox.append(box);
      this.bodies.push(bodies);
      this.rowPools.push(pools);
      this.totals.push(total);
    });
  }
}
