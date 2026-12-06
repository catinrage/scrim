/**
 * The game mode on the client (P6b): the mode HUDs (client/looks/mode-huds.ts,
 * mode-hud-match.ts) fill the generic model from a real sim — Team
 * Deathmatch's tiles per team, Deathmatch's place and leaderboard, the clock,
 * the banner at a match's end with the podium and the countdown; the sandbox
 * shows nothing — the view's markup (ui/mode-hud.ts), the page's options
 * (`?mode=`, `?limit=`, `?minutes=`), the panel's mode links, and the Game
 * made in each mode with its roster.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { dmHud, goalText, ordinal, ranks, tdmHud } from "../src/client/looks/mode-hud-match";
import { MODE_HUDS, modeChoices, modeHudOf } from "../src/client/looks/mode-huds";
import { teamCss } from "../src/client/looks/team-looks";
import { optionsFromQuery } from "../src/client/url-options";
import { mapById, MAPS } from "../src/maps";
import { applyDamage } from "../src/sim/damage/damage";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { actionsHtml, barHtml, bannerHtml, clockText, dealHtml, dealNotesHtml, ModeHudView, pipsHtml } from "../src/ui/mode-hud";
import { mapChoices, mapUrl, modeUrl } from "../src/ui/mode-picker";
import { SANDBOX_FOOT } from "../src/ui/scoreboard";
import { blow } from "./damage-fixtures";
import { installFakeDom } from "./fake-dom";
import { gamesToEnd } from "./game-fixtures";
import { addAt, RANGE, RANGE_DEF, runTicks } from "./sim-fixtures";

/** The games a test makes end with it. */
const games = gamesToEnd();
afterEach(() => games.end());

const kill = (sim: Sim, victim: Soldier, by: Soldier) => applyDamage(sim, victim.id, blow({ damage: 500, attackerId: by.id }));

describe("the mode HUDs' model", () => {
  test("playable round ends announce the team for the four-second break without hiding the HUD", () => {
    const dom = installFakeDom();
    try {
      const root = dom.document.getElementById("ui") as unknown as HTMLElement;
      const view = new ModeHudView(root);
      const sim = new Sim(RANGE, { mode: "tdm", rules: { playAfterEnd: true }, modeOptions: { scoreLimit: 1, intermission: 4 } });
      const me = addAt(sim, 5.5, 3.5);
      const foe = addAt(sim, 20.5, 3.5, { team: 1 });
      kill(sim, foe, me);
      runTicks(sim, 1);
      const model = tdmHud(sim.state, me.id)!;
      expect(model.banner).toMatchObject({ title: "Raiders win", look: "announcement", podium: [], next: null, detail: "Next round in 4 s · Swap weapons now" });
      view.render(model);
      expect(view.banner.hidden).toBe(false);
      expect(view.bannerShown).toBe(false);
      expect(view.bar.hasAttribute("data-look")).toBe(false);
      expect(root.classList.contains("has-mode-banner")).toBe(false);
      runTicks(sim, 65);
      expect(tdmHud(sim.state, me.id)!.banner!.detail).toBe("Next round in 3 s · Swap weapons now");
      runTicks(sim, 64 * 3);
      expect(tdmHud(sim.state, me.id)!.banner).toBeNull();
    } finally { dom.restore(); }
  });

  test("the sandbox shows nothing; every mode the sim knows has a HUD and a name for the picker", () => {
    const sim = new Sim(RANGE);
    const me = addAt(sim, 5.5, 3.5);
    expect(modeHudOf("sandbox").model(sim.state, me.id)).toBeNull();
    expect(modeHudOf("test-unknown").model(sim.state, me.id)).toBeNull();
    expect(modeChoices()).toEqual([
      { id: "sandbox", name: "Sandbox" },
      { id: "tdm", name: "Team Deathmatch" },
      { id: "dm", name: "Deathmatch" },
      { id: "elimination", name: "Elimination" },
      { id: "heist", name: "Heist" },
      { id: "strike", name: "Strike" },
      { id: "strike-practice", name: "Strike: Practice" },
      { id: "beacon", name: "Beacon" },
      { id: "nightfall", name: "Nightfall" },
      { id: "ctf", name: "Capture the Flag" },
      { id: "deadwatch", name: "Deadwatch" },
      { id: "wildcard", name: "Wildcard" },
      { id: "shardfall", name: "Shardfall" },
      { id: "shardfall-demo", name: "Shardfall: Demo" },
      { id: "tutorial", name: "Tutorial" },
      { id: "basewar", name: "Base War" },
      { id: "battle-royale", name: "Battle Royale" },
    ]);
    expect(MODE_HUDS.tdm!.bots).toEqual([2, 3]);
    expect(MODE_HUDS.dm!.bots).toEqual([5]);
  });

  test("Team Deathmatch: a tile per team in its colour, the player's lit, the leader's; the clock; the goal", () => {
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 3, timeLimit: 120 } });
    const [me, hawk] = [addAt(sim, 5.5, 3.5, { name: "Player" }), addAt(sim, 6.5, 3.5, { name: "Hawk" })];
    const viper = addAt(sim, 20.5, 3.5, { team: 1, name: "Viper" });
    kill(sim, viper, hawk);
    runTicks(sim, Math.round(30.2 / TICK_DT));
    const m = tdmHud(sim.state, me.id)!;
    expect(m.title).toBe("Team Deathmatch");
    expect(m.goal).toBe("First to 3 kills");
    expect(m.scores).toEqual([
      { label: "Raiders", value: 1, color: teamCss(sim.state, 0), mine: true, lead: true, rank: 1 },
      { label: "Task Force", value: 0, color: teamCss(sim.state, 1), mine: false, lead: false, rank: 2 },
    ]);
    expect(m.clock!.seconds).toBeCloseTo(120 - 30.2, 1);
    expect(m.clock!.urgent).toBe(false);
    expect(m.banner).toBeNull();
    runTicks(sim, Math.round(62 / TICK_DT));
    expect(tdmHud(sim.state, me.id)!.clock!.urgent).toBe(true);
  });

  test("its banner: the winning team in its colour, the score line, the podium, the countdown — a loss for the other side", () => {
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 2, intermission: 8 } });
    const [me, hawk] = [addAt(sim, 5.5, 3.5, { name: "Player" }), addAt(sim, 6.5, 3.5, { name: "Hawk" })];
    const [viper, cobra] = [addAt(sim, 20.5, 3.5, { team: 1, name: "Viper" }), addAt(sim, 22.5, 3.5, { team: 1, name: "Cobra" })];
    kill(sim, viper, me);
    kill(sim, cobra, hawk);
    runTicks(sim, 1 + Math.round(3 / TICK_DT));
    const win = tdmHud(sim.state, me.id)!.banner!;
    expect(win).toMatchObject({ eyebrow: "Match over", title: "Raiders win", color: teamCss(sim.state, 0), outcome: "win", detail: "2 – 0 · the score limit" });
    expect(win.next).toBeCloseTo(5, 1);
    expect(win.podium.map((p) => [p.label, p.value, p.rank])).toEqual([
      ["You", 1, 1],
      ["Hawk", 1, 1],
      ["Viper", 0, 3],
    ]);
    expect(tdmHud(sim.state, viper.id)!.banner!.outcome).toBe("loss");
  });

  test("Deathmatch: the player's kills and place beside the leader's, the top three and the player below them", () => {
    const sim = new Sim(RANGE, { mode: "dm" });
    const names = ["Player", "Viper", "Hawk", "Cobra", "Falcon"];
    const [me, viper, hawk, cobra, falcon] = names.map((name, i) => addAt(sim, 5.5 + i * 3, 3.5, { name }));
    for (const [by, n] of [
      [viper!, 3],
      [hawk!, 2],
      [cobra!, 2],
      [falcon!, 1],
    ] as const) by.kills = n;
    const m = dmHud(sim.state, me!.id)!;
    expect(m.goal).toBe("First to 15 kills");
    expect(m.scores.map((s) => [s.label, s.note ?? "", s.value, s.rank])).toEqual([
      ["You", "5th", 0, 5],
      ["Viper", "", 3, 1],
    ]);
    expect(m.board.map((s) => [s.label, s.rank])).toEqual([
      ["Viper", 1],
      ["Hawk", 2],
      ["Cobra", 2],
      ["You", 5],
    ]);
  });

  test("its banner names the winner (You win for the player), a draw has no colour", () => {
    const sim = new Sim(RANGE, { mode: "dm", modeOptions: { scoreLimit: 1 } });
    const [me, viper] = [addAt(sim, 5.5, 3.5, { name: "Player" }), addAt(sim, 12.5, 3.5, { name: "Viper" })];
    kill(sim, viper, me);
    runTicks(sim, 1);
    expect(dmHud(sim.state, me.id)!.banner).toMatchObject({ title: "You win", outcome: "win", detail: "1 kill · the score limit" });
    expect(dmHud(sim.state, viper.id)!.banner).toMatchObject({ title: "Player wins", outcome: "loss" });
    const draw = new Sim(RANGE, { mode: "dm", modeOptions: { timeLimit: 0.5 } });
    const p = addAt(draw, 5.5, 3.5, { name: "Player" });
    addAt(draw, 12.5, 3.5, { name: "Viper" });
    runTicks(draw, 40);
    expect(dmHud(draw.state, p.id)!.banner).toMatchObject({ title: "Draw", color: null, outcome: "draw" });
  });

  test("helpers: places share ties, ordinals, the goal with and without limits", () => {
    expect(ranks([5, 7, 5, 1])).toEqual([2, 1, 2, 4]);
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st"]);
    const st = { phase: "play", match: 1, startedAt: 0, endedAt: -1, scoreLimit: 0, timeLimit: 60, intermission: 5, winner: -1, endedBy: "" };
    expect(goalText(st)).toBe("Most kills when time runs out");
    expect(goalText({ ...st, timeLimit: 0 })).toBe("No limit");
  });
});

describe("the view's markup", () => {
  test("the clock counts whole seconds up; the bar puts it between the tiles; the banner its parts in order", () => {
    expect([clockText(600), clockText(59.01), clockText(0.2), clockText(0), clockText(-3)]).toEqual(["10:00", "1:00", "0:01", "0:00", "0:00"]);
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 1 } });
    const me = addAt(sim, 5.5, 3.5, { name: "Player" });
    const viper = addAt(sim, 20.5, 3.5, { team: 1, name: "Viper" });
    const html = barHtml(tdmHud(sim.state, me.id)!);
    expect(html.indexOf("Raiders")).toBeLessThan(html.indexOf("mode-clock"));
    expect(html.indexOf("mode-clock")).toBeLessThan(html.indexOf("Task Force"));
    expect(html).toContain("is-mine");
    expect(html).toContain("First to 1 kill<");
    kill(sim, viper, me);
    runTicks(sim, 1);
    const banner = bannerHtml(tdmHud(sim.state, me.id)!.banner!);
    for (const [a, b] of [
      ["Match over", "Raiders win"],
      ["Raiders win", "1 – 0"],
      ["1 – 0", "mode-podium"],
      ["mode-podium", "Next match in"],
    ]) expect(banner.indexOf(a!)).toBeLessThan(banner.indexOf(b!));
    expect(banner).not.toContain("<script");
  });

  test("names are escaped", () => {
    const sim = new Sim(RANGE, { mode: "dm" });
    const me = addAt(sim, 5.5, 3.5, { name: "<b>me</b>" });
    addAt(sim, 9.5, 3.5, { name: "<i>x</i>" });
    const html = barHtml(dmHud(sim.state, me.id)!);
    expect(html).not.toContain("<i>");
    expect(html).toContain("&lt;i&gt;x&lt;/i&gt;");
    expect(SANDBOX_FOOT).toContain("assists");
  });
});

describe("the page and the Game in a mode", () => {
  test("?mode= (known modes only), ?limit=, ?minutes=", () => {
    expect(optionsFromQuery(new URLSearchParams("mode=tdm")).mode).toBe("tdm");
    expect(optionsFromQuery(new URLSearchParams("mode=nope")).mode).toBeUndefined();
    expect(optionsFromQuery(new URLSearchParams("mode=dm&limit=5&minutes=1.5")).modeOptions).toEqual({ scoreLimit: 5, timeLimit: 90 });
    expect(optionsFromQuery(new URLSearchParams("mode=dm&limit=x&minutes=-1")).modeOptions).toBeUndefined();
    expect(optionsFromQuery(new URLSearchParams("")).mode).toBeUndefined();
  });

  test("the panel's link: the mode set (the sandbox: none), the old roster's options dropped, the rest kept", () => {
    expect(modeUrl("http://x/?map=dust-yard&bots=2v3&ffa&teams=raiders", "dm")).toBe("http://x/?map=dust-yard&mode=dm");
    expect(modeUrl("http://x/?mode=dm&limit=5&manual", "sandbox")).toBe("http://x/?manual=");
    expect(modeUrl("http://x/?mode=dm", "tdm")).toBe("http://x/?mode=tdm");
    // A map the mode is not played on goes too (MapDef.modes): the mode's own opens instead.
    expect(modeUrl("http://x/?map=dust-yard&manual", "heist")).toBe("http://x/?manual=&mode=heist");
    expect(modeUrl("http://x/?mode=heist&map=depot", "tdm")).toBe("http://x/?mode=tdm");
    expect(modeUrl("http://x/?mode=heist&map=depot", "heist")).toBe("http://x/?mode=heist&map=depot");
    expect(modeUrl("http://x/?map=test-yard", "heist")).toBe("http://x/?map=test-yard&mode=heist");
  });

  test("the panel's maps: the game's own in the registry's order, none of a test's; a page without a session reopens at the map's address", () => {
    expect(mapChoices().map((m) => m.id)).toEqual(MAPS.filter((m) => !m.id.startsWith("test-")).map((m) => m.id));
    expect(mapChoices().find((m) => m.id === "dust-yard")?.name).toBe("Dust Yard");
    // In a mode: the maps that suit it — the yards for a fight, the Depot for a heist.
    expect(mapChoices("tdm").map((m) => m.id)).toEqual(["dust-yard", "dust-valley", "dust-strike", "old-town", "harbor", "frostpeak", "harbor-strike"]);
    expect(mapChoices("sandbox").map((m) => m.id)).toEqual(["dust-yard", "dust-valley", "old-town", "harbor", "frostpeak", "harbor-strike"]);
    expect(mapChoices("heist").map((m) => m.id)).toEqual(["depot"]);
    expect(mapUrl("http://x/?mode=dm&bots=4", "dust-valley")).toBe("http://x/?mode=dm&bots=4&map=dust-valley");
    expect(mapUrl("http://x/?map=dust-yard&manual", "dust-valley")).toBe("http://x/?map=dust-valley&manual=");
  });

  test("the way on from a match's end: a row of the kit's plates, each named for what it does, escaped", () => {
    expect(actionsHtml([])).toBe("");
    const html = actionsHtml([
      { id: "again", label: "Play again" },
      { id: "leave", label: "Main <menu>" },
    ]);
    expect(html).toBe('<button class="k-plate mode-action" type="button" tabindex="-1" data-action="again">Play again</button><button class="k-plate mode-action" type="button" tabindex="-1" data-action="leave">Main &lt;menu&gt;</button>');
  });

  test("a match's result is in the kit's print, as a heist's is", () => {
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 1 } });
    const me = addAt(sim, 5.5, 3.5, { name: "Player" });
    const viper = addAt(sim, 20.5, 3.5, { team: 1, name: "Viper" });
    kill(sim, viper, me);
    runTicks(sim, 1);
    expect(tdmHud(sim.state, me.id)!.banner!.look).toBe("kit");
  });

  test("the bar wears the HUD's own face while the match is played, and the kit's print over its result: the final score", () => {
    const dom = installFakeDom();
    try {
      const view = new ModeHudView(dom.document.getElementById("ui") as unknown as HTMLElement);
      const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 1 } });
      const me = addAt(sim, 5.5, 3.5, { name: "Player" });
      const viper = addAt(sim, 20.5, 3.5, { team: 1, name: "Viper" });
      view.render(tdmHud(sim.state, me.id));
      // (No look is no attribute at all: css/mode-kit.css's rules ask for `[data-look]`, which an empty one would answer —
      // and the bar in play would wear the final score's print.)
      expect([view.bar.hidden, view.bar.hasAttribute("data-look"), view.bar.classList.contains("kit")]).toEqual([false, false, false]);
      kill(sim, viper, me);
      runTicks(sim, 2);
      view.render(tdmHud(sim.state, me.id));
      expect([view.bar.hidden, view.bar.dataset.look, view.bar.classList.contains("kit"), view.banner.dataset.look]).toEqual([false, "kit", true, "kit"]);
      // The next match begins: the bar is the HUD's again.
      view.render({ ...tdmHud(sim.state, me.id)!, banner: null });
      expect([view.bar.hasAttribute("data-look"), view.bar.classList.contains("kit")]).toEqual([false, false]);
      // A banner without a look (a test's own mode's) has none either, and one after a look loses it.
      const plain = { ...tdmHud(sim.state, me.id)!.banner!, look: undefined };
      view.render({ ...tdmHud(sim.state, me.id)!, banner: plain });
      expect([view.banner.hidden, view.banner.hasAttribute("data-look"), view.banner.classList.contains("kit"), view.bar.hasAttribute("data-look")]).toEqual([false, false, false, false]);
    } finally {
      dom.restore();
    }
  });

  test("the way on takes the focus as soon as it can: asked for before the banner is up, its first action is focused as the banner comes up", () => {
    const dom = installFakeDom();
    try {
      const view = new ModeHudView(dom.document.getElementById("ui") as unknown as HTMLElement);
      const acted: string[] = [];
      const options = [
        { id: "again", label: "Play again" },
        { id: "leave", label: "Main menu" },
      ];
      view.offer(options, { point: () => {}, press: (i) => void acted.push(options[i]!.id) });
      const active = (): string => dom.document.activeElement.dataset.action ?? dom.document.activeElement.tagName.toLowerCase();
      // A match over: the layer changes in the frame's update, the banner is drawn after it — nothing hidden takes the focus.
      const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 1 } });
      const me = addAt(sim, 5.5, 3.5, { name: "Player" });
      const viper = addAt(sim, 20.5, 3.5, { team: 1, name: "Viper" });
      view.render(tdmHud(sim.state, me.id));
      view.showActions(true);
      view.setActionFocus(0);
      expect([view.bannerShown, view.actions.hidden, active()]).toEqual([false, false, "body"]);
      kill(sim, viper, me);
      runTicks(sim, 2);
      view.render(tdmHud(sim.state, me.id));
      expect([view.bannerShown, view.caption, active()]).toEqual([true, false, "again"]);
      expect(dom.document.querySelector('[data-action="again"]')!.classList.contains("is-focus")).toBe(true);
      // Focused once: the focus moved on to "Main menu" (the model's: ui/results.ts) is not pulled back by the next frame.
      view.setActionFocus(1);
      view.render(tdmHud(sim.state, me.id));
      view.showActions(true);
      expect([active(), dom.document.querySelector('[data-action="again"]')!.classList.contains("is-focus")]).toEqual(["leave", false]);
      dom.document.querySelector('[data-action="leave"]')!.click();
      expect(acted).toEqual(["leave"]);
      // The pointer leads: the mark follows it, the keyboard's focus stays where it is.
      view.setActionFocus(0, false);
      expect([active(), dom.document.querySelector('[data-action="again"]')!.classList.contains("is-focus")]).toEqual(["leave", true]);
      // Taken away and shown again (the pause menu was up in between): the action in focus has it again.
      view.showActions(false);
      dom.document.body.focus();
      view.showActions(true);
      view.setActionFocus(0);
      expect(active()).toBe("again");
    } finally {
      dom.restore();
    }
  });

  test("a Game in each mode: its teams and roster (TDM 2 v 3 with the player, DM five bots on everyone), its knobs", () => {
    const tdm = games.make({ map: RANGE_DEF, mode: "tdm", modeOptions: { scoreLimit: 7 }, settings: { botsAi: false } }).game;
    expect(tdm.sim.state.mode.id).toBe("tdm");
    expect(tdm.sim.state.soldiers.map((s) => [s.name, s.team])).toEqual([
      ["Player", 0],
      ["Viper", 1],
      ["Hawk", 0],
      ["Cobra", 1],
      ["Falcon", 0],
      ["Jackal", 1],
    ]);
    expect((tdm.sim.state.mode.state as { scoreLimit: number }).scoreLimit).toBe(7);
    const dm = games.make({ map: RANGE_DEF, mode: "dm", settings: { botsAi: false } }).game;
    expect(dm.sim.state.teams.map((t) => t.def)).toEqual(["everyone"]);
    expect(dm.sim.state.soldiers.map((s) => s.name)).toEqual(["Player", "Viper", "Hawk", "Cobra", "Falcon", "Jackal"]);
    // ?ffa in a mode of one team: its own count.
    expect(games.make({ map: RANGE_DEF, mode: "dm", freeForAll: true, bots: [1], settings: { botsAi: false } }).game.sim.state.relations).toEqual([1]);
    // The sandbox is today's: Viper alone.
    expect(games.make({ map: RANGE_DEF, settings: { botsAi: false } }).game.sim.state.soldiers.map((s) => s.name)).toEqual(["Player", "Viper"]);
  });
});

describe("the map a mode opens on", () => {
  test("the deathmatches open on the Dust Yard arena, the sandbox on the default map; every map a mode names exists", () => {
    expect(modeHudOf("tdm").map).toBe("dust-yard");
    expect(modeHudOf("dm").map).toBe("dust-yard");
    expect(modeHudOf("sandbox").map).toBeUndefined();
    for (const hud of Object.values(MODE_HUDS)) if (hud.map) expect(mapById(hud.map).id).toBe(hud.map);
  });
});

describe("Wildcard's card table", () => {
  test("a pip a player, the standing lit; a big side in figures", () => {
    const html = pipsHtml({ lit: 2, of: 4 });
    expect(html.match(/mode-pip"/g)?.length).toBe(2);
    expect(html.match(/mode-pip is-lit/g)?.length).toBe(2);
    expect(html).toContain('aria-label="2 of 4 standing"');
    expect(pipsHtml({ lit: 9, of: 20 })).toContain(">9/20<");
  });

  test("the card: its corner indices, name and arena, escaped; the notes only while they say something", () => {
    const deal = { rank: "Q", suit: "♥", red: true, name: "Shield <Clash>", place: "Checkpoint", rule: "", status: "", tone: "calm" as const };
    const card = dealHtml(deal);
    expect(card).toContain("mode-deal-card is-red");
    expect(card).toContain("Shield &lt;Clash&gt;");
    expect(card.match(/mode-deal-rank">Q</g)?.length).toBe(2);
    expect(dealNotesHtml(deal)).toBe("");
    const notes = dealNotesHtml({ ...deal, rule: "Hold the front.", status: "Overtime", tone: "urgent" });
    expect(notes).toContain('data-tone="urgent"');
    expect(notes).toContain("Hold the front.");
  });
});
