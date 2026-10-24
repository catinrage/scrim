/**
 * Heist on the client (docs/plan M14): its HUD model (client/looks/
 * mode-hud-heist.ts) read from a real sim — the objective line as the job
 * goes, the alarm's clock, the result with its stars and its score —, the
 * banner's markup for a rating and its facts (ui/mode-hud.ts), the page
 * `?mode=heist` opens (its map, its guards, its night), and the heist's
 * things drawn: the safe, the loot on the floor and on a back, the way out's
 * mark, the cuffs.
 */
import { LEAVE } from "../src/sim/heist/score";
import { describe, expect, test } from "bun:test";
import { areaLookOf } from "../src/client/looks/area-looks";
import { LOOT_LOOKS, SAFE_LOOKS } from "../src/client/looks/heist/looks";
import { heistFacts, heistHud, HEIST_STARS, objectiveLine, stopwatch } from "../src/client/looks/mode-hud-heist";
import { MODE_HUDS, modeChoices } from "../src/client/looks/mode-huds";
import { startingSettings } from "../src/client/match-settings";
import { modelRow, MODELS } from "../src/client/looks/models";
import { teamCss } from "../src/client/looks/team-looks";
import { swingEase } from "../src/client/renderers/safe";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { optionsFromQuery } from "../src/client/url-options";
import { DEPOT, DEPOT_SPOTS, POSTS } from "../src/maps/depot";
import { HEIST_SPOTS } from "../src/maps/heist-test";
import { mapById } from "../src/maps";
import type { EntityDraw } from "../src/render/frame";
import { BUTTON } from "../src/sim/command";
import { LOOTS, SAFES } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus } from "../src/sim/damage/status";
import { reportSight } from "../src/sim/heist/alarm";
import { CUFFS } from "../src/sim/heist/cuffs";
import { LOOT } from "../src/sim/heist/loot";
import { SAFE } from "../src/sim/heist/safe";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_OBJECTIVE, HEIST_PHASE, HEIST_RESULT, HEIST_SIDE } from "../src/sim/heist/types";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { interactable } from "../src/sim/world/interact";
import { sandboxStatus, statusBeyond } from "../src/ui/format";
import { heistHint } from "../src/ui/heist-hints";
import { bannerHtml, ratingHtml, showsBar } from "../src/ui/mode-hud";
import { alertHtml } from "../src/ui/stealth-hud";
import { LASTING, statusChips } from "../src/ui/status-row";
import { blow } from "./damage-fixtures";
import { headlessGame } from "./game-fixtures";
import { cmd, runTicks } from "./sim-fixtures";

const MAP = parseMap(mapById("test-heist"));
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** A heist with one guard who stands at his post (the HUD's model is asked, not his brain). */
function heist(): { sim: Sim; thief: Soldier; guard: Soldier } {
  const sim = new Sim(MAP, { seed: 4, mode: "heist", modeOptions: { guardsAi: 0 } });
  const thief = sim.addSoldier({ name: "Thief", team: HEIST_SIDE.Thieves });
  const guard = sim.addSoldier({ name: "Mason", team: HEIST_SIDE.Guards, isBot: true });
  return { sim, thief, guard };
}

const put = (s: Soldier, at: { x: number; y: number }): void => {
  s.x = at.x;
  s.y = at.y;
  s.vx = 0;
  s.vy = 0;
};
const use = (sim: Sim, s: Soldier, seconds: number): void => void runTicks(sim, ticks(seconds), () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
const press = (sim: Sim, s: Soldier): void => void runTicks(sim, 3, (i) => new Map([[s.id, cmd({ buttons: i === 1 ? BUTTON.Use : 0 })]]));

describe("the heist's HUD model", () => {
  test("the job follows the sim's objective: the safe, the loot, the way out; no bar, no tiles — the top centre is the job's", () => {
    const { sim, thief } = heist();
    runTicks(sim, 1);
    let m = heistHud(sim.state, thief.id)!;
    // The title and the goal are kept for the scoreboard's foot; the bar itself is not shown (the model has a job).
    expect(m).toMatchObject({ title: "Heist", goal: "Crack the safe", clock: null, scores: [], board: [], banner: null });
    expect(m.objective).toMatchObject({ eyebrow: "Objective", line: "Find the safe", marker: null });
    expect(showsBar(m)).toBe(false);
    expect(showsBar({ ...m, objective: undefined })).toBe(true);
    put(thief, HEIST_SPOTS.atSafe);
    use(sim, thief, 8.1);
    m = heistHud(sim.state, thief.id)!;
    expect([m.goal, m.objective!.line]).toEqual(["Take the loot", "Take the loot"]);
    press(sim, thief);
    m = heistHud(sim.state, thief.id)!;
    expect([m.goal, m.objective!.line]).toEqual(["Get to the way out", "Get to the way out"]);
    expect(heistOf(sim.state)!.objective).toBe(HEIST_OBJECTIVE.Out);
    // The bag on his back is on the HUD.
    expect(m.carry).toEqual({ label: "Loot", count: 1 });
  });

  test("the alarm: a strip across the top with its clock; then caution, for the rest of the night", () => {
    // (No police: their clock takes the strip once they are called — tests/sim-heist-police.test.ts.)
    const sim = new Sim(MAP, { seed: 4, mode: "heist", modeOptions: { alarmTime: 20, guardsAi: 0, policeTime: 0 } });
    const thief = sim.addSoldier({ name: "Thief", team: HEIST_SIDE.Thieves });
    const guard = sim.addSoldier({ name: "Mason", team: HEIST_SIDE.Guards, isBot: true });
    runTicks(sim, 1);
    expect(heistHud(sim.state, thief.id)!.alert).toBeUndefined();
    reportSight(sim, guard.id, thief.id);
    runTicks(sim, ticks(5));
    const m = heistHud(sim.state, thief.id)!;
    expect(m.goal).toBe("Crack the safe · The alarm is up");
    expect(m.clock).toBeNull();
    expect(m.alert).toMatchObject({ tone: "alarm", title: "Alarm", line: "They know you are here" });
    expect(m.alert!.seconds).toBeCloseTo(15, 6);
    const html = alertHtml(m.alert!);
    expect(html).toContain("0:15");
    expect(html).toContain("They know you are here");
    runTicks(sim, ticks(16));
    const wary = heistHud(sim.state, thief.id)!;
    expect(heistOf(sim.state)!.phase).toBe(HEIST_PHASE.Caution);
    expect(wary.goal).toBe("Crack the safe · The guards are wary");
    expect(wary.alert).toEqual({ tone: "caution", title: "Caution", line: "The guards are wary", seconds: null });
    expect(alertHtml(wary.alert!)).not.toContain("st-alert-clock");
    // A guard reads his own lines.
    expect(objectiveLine(heistOf(sim.state)!, HEIST_SIDE.Guards, false)).toBe("Guard the safe");
    expect(heistHud(sim.state, guard.id)!.objective).toMatchObject({ eyebrow: "Watch", line: "Guard the safe", steps: [] });
    reportSight(sim, guard.id, thief.id);
    const hunting = heistHud(sim.state, guard.id)!;
    expect([hunting.goal, hunting.objective!.line, hunting.alert!.line]).toEqual(["Find the thieves", "Find the thieves", "A thief has been seen"]);
    // A guard has no gem and no marks: the instruments are a thief's.
    expect([hunting.gem, hunting.watch]).toEqual([undefined, undefined]);
  });

  test("won clean: the banner in the kit's print, three stars, the score line by line, and what to do next", () => {
    const { sim, thief } = heist();
    put(thief, HEIST_SPOTS.atSafe);
    use(sim, thief, 8.1);
    press(sim, thief);
    // In the way out the bag is secured; he stands there until they are away (sim/heist/score.ts LEAVE).
    put(thief, HEIST_SPOTS.wayOut);
    runTicks(sim, ticks(LEAVE + 0.2));
    const st = heistOf(sim.state)!;
    expect(st.result).toBe(HEIST_RESULT.Won);
    const m = heistHud(sim.state, thief.id)!;
    const b = m.banner!;
    expect(b).toMatchObject({ eyebrow: "The heist is done", title: "A clean job", outcome: "win", next: null, podium: [], color: teamCss(sim.state, HEIST_SIDE.Thieves), look: "kit", hint: "Esc · Restart" });
    // The line stops asking for the way out; the instruments are put away.
    expect([m.goal, m.objective!.line]).toEqual(["Out with the loot", "Out with the loot"]);
    expect(m.objective!.steps.every((s) => s.state === "done")).toBe(true);
    expect([m.gem, m.watch, m.alert, m.carry]).toEqual([undefined, undefined, undefined, undefined]);
    expect(objectiveLine(st, HEIST_SIDE.Guards, false)).toBe("The thieves got away");
    expect(b.rating).toEqual({ earned: 3, of: HEIST_STARS });
    expect(b.facts).toEqual([
      { label: "Time", value: stopwatch(st.endedAt) },
      { label: "Take", value: "$20,000" },
      { label: "Loot", value: "1 bag" },
      { label: "Alarms", value: "none" },
      { label: "Seen", value: "never" },
    ]);
    // The clock stopped with the heist: later frames print the same time.
    expect(heistFacts(sim.state.time + 30, st)[0]).toEqual(b.facts![0]!);
    const html = bannerHtml(b);
    expect(html.match(/mode-star is-earned/g)?.length).toBe(3);
    expect(html).toContain('aria-label="3 of 3 stars"');
    expect(html).toContain("<dt>Alarms</dt><dd>none</dd>");
    expect(html).not.toContain("Next match");
    expect(html).toContain("Esc · Restart");
    // The print is the banner's `look`; its markup is the deathmatches' own.
    expect(bannerHtml({ ...b, look: undefined })).toBe(html);
  });

  test("lost: a thief reads a caption under the picture — who has him in cuffs — a guard the plain result; a getaway under alarms earns fewer stars", () => {
    const { sim, thief, guard } = heist();
    reportSight(sim, guard.id, thief.id);
    applyDamage(sim, thief.id, blow({ damage: 500 }));
    runTicks(sim, 2);
    const b = heistHud(sim.state, thief.id)!.banner!;
    expect(b).toMatchObject({ title: "Caught", outcome: "loss", color: teamCss(sim.state, HEIST_SIDE.Guards), rating: { earned: 0, of: 3 }, look: "caption", detail: "Every thief is in cuffs" });
    expect(b.facts!.map((f) => f.value).slice(1)).toEqual(["$0", "none", "1", "1 time"]);
    expect(bannerHtml(b)).not.toContain("is-earned");
    // The guard's side won it: the kit's print at the centre.
    expect(heistHud(sim.state, guard.id)!.banner).toMatchObject({ outcome: "win", look: "kit" });
    expect([heistHud(sim.state, thief.id)!.goal, heistHud(sim.state, guard.id)!.goal]).toEqual(["Caught", "Every thief is in cuffs"]);
    expect(ratingHtml({ earned: 2, of: 3 }).match(/is-earned/g)?.length).toBe(2);
    expect(ratingHtml({ earned: 9, of: 3 }).match(/mode-star/g)?.length).toBe(3);

    // Cuffed by a guard, the caption names him.
    const cuffed = heist();
    applyStatus(cuffed.sim, cuffed.thief, "stunned", 1, { source: "taser", by: cuffed.guard.id, hold: 3 });
    put(cuffed.guard, { x: cuffed.thief.x + 1, y: cuffed.thief.y });
    runTicks(cuffed.sim, ticks(2.3), () => new Map([[cuffed.guard.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Use })]]));
    expect(heistOf(cuffed.sim.state)!.result).toBe(HEIST_RESULT.Lost);
    expect(heistHud(cuffed.sim.state, cuffed.thief.id)!.banner).toMatchObject({ look: "caption", title: "Caught", detail: "Mason has you in cuffs" });
  });

  test("the hint line: the lock to hold E on, the loot to take, the bag to put down; a safe without the tool says what it needs", () => {
    const { sim, thief, guard } = heist();
    const safe = sim.world.all(SAFE)[0]!;
    expect(heistHint(sim, thief, null)).toBe("");
    put(thief, HEIST_SPOTS.atSafe);
    expect(heistHint(sim, thief, interactable(sim, thief))).toBe("Hold [E] Pick the lock · 8 s");
    put(guard, { x: HEIST_SPOTS.atSafe.x + 0.2, y: HEIST_SPOTS.atSafe.y + 0.85 });
    expect(interactable(sim, guard)).toBeNull();
    expect(heistHint(sim, guard, null)).toBe("The safe needs a lockpick");
    // At work on it the dial says so: the line is clear.
    use(sim, thief, 1);
    expect(thief.busy).not.toBeNull();
    expect(heistHint(sim, thief, interactable(sim, thief))).toBe("");
    use(sim, thief, 7.1);
    expect(safe.open).toBe(true);
    runTicks(sim, 1);
    expect(heistHint(sim, thief, interactable(sim, thief))).toBe("[E] Take the loot · $20,000");
    expect(heistHint(sim, guard, null)).toBe("");
    press(sim, thief);
    expect(heistHint(sim, thief, interactable(sim, thief))).toBe("[G] Put the loot down");
    // On the move the line is clear; and once the heist is over there is nothing left to say.
    runTicks(sim, ticks(0.5), () => new Map([[thief.id, cmd({ moveX: -1 })]]));
    expect(heistHint(sim, thief, interactable(sim, thief))).toBe("");
    // In the way out: the bag secured, the clock to leave says how long — and once they are away, nothing.
    put(thief, HEIST_SPOTS.wayOut);
    runTicks(sim, 3);
    expect(heistHint(sim, thief, interactable(sim, thief))).toBe("Leaving in 3 · step out to go back for more");
    runTicks(sim, ticks(LEAVE));
    expect(heistOf(sim.state)!.result).toBe(HEIST_RESULT.Won);
    expect(heistHint(sim, thief, interactable(sim, thief))).toBe("");
  });

  test("a stopwatch reads whole seconds", () => {
    expect([stopwatch(0), stopwatch(59.99), stopwatch(60), stopwatch(125.4)]).toEqual(["0:00", "0:59", "1:00", "2:05"]);
  });

  test("a bag on the back and cuffs on the wrists show as chips that count nothing down", () => {
    const { sim, thief, guard } = heist();
    put(thief, HEIST_SPOTS.atSafe);
    use(sim, thief, 8.1);
    press(sim, thief);
    const laden = statusChips(thief);
    expect(laden.map((c) => [c.id, c.label])).toEqual([["laden", "Carrying loot"]]);
    expect(laden[0]!.left).toBeGreaterThan(LASTING);
    applyStatus(sim, thief, "cuffed", 1, { source: "cuffs", by: guard.id, hold: 1e6 });
    runTicks(sim, 1);
    expect(statusChips(thief).map((c) => c.id)).toEqual(["cuffed"]);
  });
});

describe("the page ?mode=heist opens", () => {
  test("the mode is offered where modes are picked, on its level, with a guard for each of its posts, at night", () => {
    expect(modeChoices().map((m) => m.id)).toContain("heist");
    const hud = MODE_HUDS.heist!;
    expect(hud).toMatchObject({ id: "heist", bots: [0, POSTS.length], map: DEPOT.id });
    // In the main menu too, now that its level and its guards' brain are in: over its own yard.
    expect(hud.menu).toMatchObject({ title: "Heist", backdrop: "depot-yard" });
    const opts = optionsFromQuery(new URLSearchParams("mode=heist"));
    expect(opts).toEqual({ mode: "heist", settings: { botsAi: true } });
    // Its night and its one smoke are the mode's own (its `env`, its `rules`): what the settings start from, over
    // what the page remembers — a remembered full moon, a remembered rain.
    const starts = startingSettings("heist", { moonlight: 1, weather: "rain" }, opts.settings);
    expect(starts).toMatchObject({ timeOfDay: 1, moonlight: 0.15, infiniteAmmo: false, weather: "rain", botsAi: true });
    // The page's own hour still wins.
    expect(startingSettings("heist", {}, optionsFromQuery(new URLSearchParams("mode=heist&time=3")).settings)).toMatchObject({ timeOfDay: 3, moonlight: 0.15 });
    // Other modes keep their hour, and count their ammunition as every game but the sandbox does.
    expect(startingSettings("tdm", {}, {})).toMatchObject({ timeOfDay: DEFAULT_SETTINGS.timeOfDay, infiniteAmmo: false });
  });

  test("its own rules are not said on the sandbox's status line; a rule the player changed is — and the other modes' lines are as they were", () => {
    const own = sandboxStatus(startingSettings("heist", {}));
    expect(own).toEqual(["Counted ammo", "Moonlight 15 %"]);
    expect(statusBeyond(sandboxStatus(startingSettings("heist", {})), own)).toEqual([]);
    expect(statusBeyond(sandboxStatus({ ...startingSettings("heist", {}), godMode: true, moonlight: 0.4, botsAi: false }), own)).toEqual(["God mode", "Bots idle", "Moonlight 40 %"]);
    // The sandbox says nothing; a match's counted ammunition is its own baseline, which play leaves out (statusBeyond).
    expect(sandboxStatus(startingSettings("sandbox", {}))).toEqual([]);
    for (const mode of ["tdm", "dm"]) expect(sandboxStatus(startingSettings(mode, {}))).toEqual(["Counted ammo"]);
    expect(statusBeyond(["Counted ammo", "God mode"], [])).toEqual(["Counted ammo", "God mode"]);
  });

  test("a Game made from it: the thief and the guards at their posts, the night's rules, the HUD's first line", () => {
    const { game } = headlessGame(optionsFromQuery(new URLSearchParams("mode=heist")));
    const sim = game.sim;
    expect(sim.map.data.def.id).toBe("depot");
    expect(sim.state.soldiers.map((s) => [s.name, s.team, s.isBot])).toEqual([
      ["Player", HEIST_SIDE.Thieves, false],
      ["Mason", HEIST_SIDE.Guards, true],
      ["Ortiz", HEIST_SIDE.Guards, true],
      ["Kowalski", HEIST_SIDE.Guards, true],
      ["Reyes", HEIST_SIDE.Guards, true],
      ["Bishop", HEIST_SIDE.Guards, true],
      ["Dunn", HEIST_SIDE.Guards, true],
      ["Hale", HEIST_SIDE.Guards, true],
      ["Novak", HEIST_SIDE.Guards, true],
      ["Quinn", HEIST_SIDE.Guards, true],
    ]);
    const [me, ...guards] = sim.state.soldiers;
    expect([me!.x, me!.y]).toEqual([DEPOT_SPOTS.start.x, DEPOT_SPOTS.start.y]);
    expect(guards.map((g) => [g.x, g.y])).toEqual(POSTS.map((p) => [p.at.x, p.at.y]));
    expect(sim.state.env).toMatchObject({ hour: 1, moonlight: 0.15 });
    expect(sim.rules).toMatchObject({ dark: 1, infiniteAmmo: false, godMode: false, botFlashlights: true, spawnProtection: 0 });
    expect(sim.rules.gloom).toBeCloseTo(0.85, 9);
    expect(game.settings).toMatchObject({ timeOfDay: 1, moonlight: 0.15, infiniteAmmo: false });
    for (let i = 0; i < 90; i++) game.advance(1 / 60, false);
    // The guards think: their lights on, calm — the thief unseen in the dark where he starts.
    expect(guards.map((g) => [g.flashlight, g.alert])).toEqual(POSTS.map(() => [true, 0]));
    expect(heistOf(sim.state)!.phase).toBe(HEIST_PHASE.Stealth);
    // The gates' guards keep their posts (they have no route); the others leave theirs for their rounds.
    const left = guards.map(() => false);
    for (let i = 0; i < 60 * 14; i++) {
      game.advance(1 / 60, false);
      guards.forEach((g, k) => (left[k] ||= Math.hypot(g.x - POSTS[k]!.at.x, g.y - POSTS[k]!.at.y) > 1.5));
    }
    expect(left).toEqual(POSTS.map((p) => "route" in p && p.route !== undefined));
    expect(heistHud(sim.state, me!.id)!.goal).toBe("Crack the safe");
  });
});

describe("the heist's things are drawn", () => {
  const drawsOf = (list: readonly EntityDraw[], model: string): EntityDraw[] => list.filter((d) => d.params[4] === modelRow(model));

  test("every safe and every kind of loot has a look whose model is in the atlas; the way out has its mark", () => {
    for (const d of SAFES.all) expect(MODELS.has(SAFE_LOOKS[d.id]!.model)).toBe(true);
    for (const d of LOOTS.all) expect(MODELS.has(LOOT_LOOKS[d.id]!.model)).toBe(true);
    const mark = areaLookOf("extraction");
    expect(mark.style).toBe("mark");
    expect(MODELS.has(mark.mark!.model)).toBe(true);
    expect([swingEase(0), swingEase(1)]).toEqual([0, 1]);
    expect(swingEase(0.5)).toBeGreaterThan(0.5);
  });

  test("a frame of the game: the safe in its room, the way out's mark and its light, the bag in the open safe, then on the back", () => {
    // (The guards stand at their posts — `ai=0`: what is drawn is asked, not what they would do about a thief at the safe.)
    const { game, renderer } = headlessGame(optionsFromQuery(new URLSearchParams("mode=heist&map=test-heist&ai=0")));
    // (The scene is set by hand further down: in the sim that is stepped, the server's.)
    const sim = game.authority;
    const me = sim.soldier(game.localId)!;
    const frame = (): EntityDraw[] => {
      game.advance(1 / 60);
      return [...renderer.frames.at(-1)!.entities];
    };
    let drawn = frame();
    const safe = sim.world.all(SAFE)[0]!;
    expect(drawsOf(drawn, "safe").map((d) => [d.params[0], d.params[1]])).toEqual([[safe.x, safe.y]]);
    const marks = drawsOf(drawn, "exit-mark");
    expect(marks.map((d) => [d.params[0], d.params[1], d.params[7]])).toEqual([[HEIST_SPOTS.wayOut.x, HEIST_SPOTS.wayOut.y, HEIST_SPOTS.wayOut.radius].map((n) => Math.fround(n))]);
    const lights = renderer.frames.at(-1)!.lights;
    expect(lights.some((l) => Math.abs(l.x - HEIST_SPOTS.wayOut.x) < 1e-6 && l.color[1] > l.color[0] * 3)).toBe(true);
    expect(drawsOf(drawn, "loot-bag")).toEqual([]);
    // The lock worked: the door swings, the bag shows in its mouth (drawn before the safe, which lays over its end).
    game.teleport(HEIST_SPOTS.atSafe.x, HEIST_SPOTS.atSafe.y);
    game.forced = { buttons: BUTTON.Use };
    for (let i = 0; i < 60 * 8.3; i++) game.advance(1 / 60, false);
    game.forced = null;
    expect(safe.open).toBe(true);
    for (let i = 0; i < 90; i++) game.advance(1 / 60, false);
    drawn = frame();
    // The door's turn about its hinge (the draw's second animation vector: the turret's yaw): swung out by now.
    expect(drawsOf(drawn, "safe")[0]!.extra![1]).toBeCloseTo(-SAFE_LOOKS.safe!.swing, 4);
    const bag = sim.world.all(LOOT)[0]!;
    const inMouth = drawsOf(drawn, "loot-bag");
    expect(inMouth.map((d) => [d.params[0], d.params[1], d.params[2]])).toEqual([[Math.fround(bag.x), Math.fround(bag.y), Math.fround(bag.z)]]);
    expect(inMouth[0]!.order).toBeLessThan(drawsOf(drawn, "safe")[0]!.order);
    // Taken up: it swings up off the safe's floor (a little on its way after six frames), then rides behind the
    // chest, drawn after the body.
    game.forced = { buttons: BUTTON.Use };
    game.advance(1 / 60, false);
    game.forced = null;
    for (let i = 0; i < 6; i++) game.advance(1 / 60, false);
    expect(bag.carrier).toBe(me.id);
    expect(drawsOf(frame(), "loot-bag")[0]!.params[2]).toBeLessThan(0.6);
    for (let i = 0; i < 40; i++) game.advance(1 / 60, false);
    drawn = frame();
    const [onBack] = drawsOf(drawn, "loot-bag");
    expect(onBack!.params[2]).toBeGreaterThan(0.9);
    expect(Math.hypot(onBack!.params[0]! - me.x, onBack!.params[1]! - me.y)).toBeLessThan(0.5);
    // Cuffed, the cuffs are drawn on him and the bag lies on the floor again.
    const guard = sim.state.soldiers.find((s) => s.team === HEIST_SIDE.Guards)!;
    applyStatus(sim, me, "stunned", 1, { source: "taser", by: guard.id, hold: 3 });
    guard.x = me.x - 1;
    guard.y = me.y;
    game.puppets.set(guard.id, { buttons: BUTTON.Use });
    for (let i = 0; i < 60 * 2.3; i++) game.advance(1 / 60, false);
    expect(sim.world.all(CUFFS).length).toBe(1);
    // (The bag takes a moment to fall from his back to the floor.)
    for (let i = 0; i < 40; i++) game.advance(1 / 60, false);
    drawn = frame();
    // One pair on his wrists, behind his back (the guards wear theirs at the belt: client/systems/worn-kit.ts).
    expect(drawsOf(drawn, "cuffs").filter((d) => Math.hypot(d.params[0]! - me.x, d.params[1]! - me.y) < 0.6).length).toBe(1);
    expect(drawsOf(drawn, "loot-bag")[0]!.params[2]).toBe(0);
    // Some twelve seconds of the whole game: the suite's own time limit, also when run alone on a busy machine.
  }, 20_000);
});
