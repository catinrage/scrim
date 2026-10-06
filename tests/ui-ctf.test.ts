/**
 * Capture the Flag on the screen (client/looks/mode-hud-ctf.ts, ui/ctf-model.ts, ui/ctf-hud.ts, client/ctf/flag-marks.ts,
 * audio/cues-ctf.ts): the bar — the mode, what wins it, a tile a team with its captures, the clock and overtime's —;
 * each flag's card for the player — whose, home, taken and by whom, down with its seconds —; the news of a flag in
 * words, good or bad for the player's side, and its sting; the marks for both flags; the banner at the end with the
 * captures; the menu's entry and its forms.
 */
import { describe, expect, test } from "bun:test";
import { flagCues } from "../src/audio/cues-ctf";
import { makeCue, type Cue, type CueWorld } from "../src/audio/cue-table";
import { flagMarks } from "../src/client/ctf/flag-marks";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { ctfHud, flagWord } from "../src/client/looks/mode-hud-ctf";
import { CTF_LONG, CTF_QUICK } from "../src/sim/content/ctf";
import { CTF_MODE, FLAG_STATE } from "../src/sim/ctf/types";
import type { SimEventMap } from "../src/sim/events";
import type { Sim } from "../src/sim/sim";
import type { SimView } from "../src/sim/view";
import { flagCardHtml } from "../src/ui/ctf-hud";
import { ctfPanel, flagHeadline } from "../src/ui/ctf-model";
import { menuGames } from "../src/ui/shell/games";
import { defaultSetup, matchUrl, setupPlan } from "../src/ui/shell/setup";
import { captureWith, ctf, ctfSim, flagOf, kill, pair, SPOT, stand, ticks, touch } from "./ctf-fixtures";
import { of, runTicks } from "./sim-fixtures";

/** The sim as the client reads it. */
const view = (sim: Sim): SimView => sim as unknown as SimView;

describe("the bar", () => {
  test("the mode and what wins it, a tile a team with its captures, the clock — overtime's own once it begins", () => {
    const sim = ctfSim({ timeLimit: 60, overtime: 90 });
    const [raider] = pair(sim);
    let m = ctfHud(sim.state, raider.id)!;
    expect([m.title, m.goal, m.clock]).toEqual(["Capture the Flag", "First to 3 captures", { seconds: 60, urgent: false }]);
    expect(m.scores.map((s) => [s.label, s.value, s.mine])).toEqual([
      ["Raiders", 0, true],
      ["Task Force", 0, false],
    ]);
    captureWith(sim, raider, 1);
    m = ctfHud(sim.state, raider.id)!;
    expect(m.scores.map((s) => [s.value, s.lead])).toEqual([
      [1, true],
      [0, false],
    ]);
    // The clock runs out with the raiders ahead: they win on time.
    runTicks(sim, ticks(60));
    m = ctfHud(sim.state, raider.id)!;
    expect(m.banner).toMatchObject({ title: "Raiders win", outcome: "win", detail: "1 – 0 captures · time's up", look: "kit" });
  });

  test("overtime: the goal says the next capture wins, the clock is overtime's and urgent", () => {
    const sim = ctfSim({ timeLimit: 2, overtime: 90 });
    const [raider] = pair(sim);
    runTicks(sim, ticks(2) + 2);
    const m = ctfHud(sim.state, raider.id)!;
    expect(m.goal).toBe("Overtime · next capture wins");
    expect(m.clock!.urgent).toBe(true);
    expect(m.clock!.seconds).toBeGreaterThan(89);
  });

  test("the banner at the end: the captures, how it was won, the podium by captures, the facts line by line", () => {
    const sim = ctfSim({ scoreLimit: 2 });
    const [raider, task] = pair(sim);
    captureWith(sim, raider, 1);
    kill(sim, task, raider);
    captureWith(sim, raider, 1);
    const m = ctfHud(sim.state, task.id)!;
    expect(m.banner).toMatchObject({ eyebrow: "Match over", title: "Raiders win", outcome: "loss", detail: "2 – 0 captures · first to 2" });
    expect(m.banner!.podium[0]).toMatchObject({ label: "raider", value: 2, rank: 1 });
    expect(m.banner!.facts).toEqual([
      { label: "Captures", value: "2 – 0" },
      { label: "Flags taken", value: "2 – 0" },
      { label: "Flags returned", value: "0 – 0" },
    ]);
  });

  test("a flag in a few words: home, taken, down with its seconds", () => {
    const sim = ctfSim();
    const [raider] = pair(sim);
    expect(flagWord(flagOf(sim, 1), sim.state.time)).toBe("Flag home");
    touch(sim, raider, SPOT.east);
    expect(flagWord(flagOf(sim, 1), sim.state.time)).toBe("Flag taken");
    kill(sim, raider);
    runTicks(sim, 1);
    expect(flagWord(flagOf(sim, 1), sim.state.time)).toBe("Flag down · 20");
  });
});

describe("the flags' cards", () => {
  test("for the player: whose each is, its state and who has it, a dropped one's seconds and the share of its clock left", () => {
    const sim = ctfSim();
    const [raider, task] = pair(sim);
    let p = ctfPanel(sim.state, raider.id)!;
    expect(p.flags.map((f) => [f.whose, f.word, f.mine])).toEqual([
      ["Your flag", "Home", true],
      ["Enemy flag", "Home", false],
    ]);
    touch(sim, task, SPOT.west);
    p = ctfPanel(sim.state, raider.id)!;
    expect(p.flags[0]!.word).toBe("Taken · task");
    touch(sim, raider, SPOT.east);
    p = ctfPanel(sim.state, raider.id)!;
    expect([p.flags[1]!.word, p.carry]).toEqual(["Taken · You", "Your flag is gone · get it back to score"]);
    stand(sim, task, SPOT.mid.x, SPOT.mid.y);
    runTicks(sim, 1);
    kill(sim, task);
    runTicks(sim, ticks(5));
    p = ctfPanel(sim.state, raider.id)!;
    expect(p.flags[0]).toMatchObject({ state: FLAG_STATE.Dropped, word: "Down" });
    expect(p.flags[0]!.clock!.left).toBeCloseTo(15, 0);
    expect(p.flags[0]!.clock!.share).toBeCloseTo(0.75, 1);
    expect(flagCardHtml(p.flags[0]!)).toMatch(/class="ctf-flag-time">1[56]</);
    // One who watches with no side reads the teams' names.
    expect(ctfPanel(sim.state, -1)!.flags.map((f) => f.whose)).toEqual(["Raiders", "Task Force"]);
  });
});

describe("the news of a flag", () => {
  /** The headline of every `flag` event of `log` for `id`. */
  const lines = (sim: Sim, log: ReturnType<typeof runTicks>, id: number) => of(log, "flag").map((e) => flagHeadline(sim.state, e, id)!);

  test("in words, toned by whose news it is: taken, down, returned, captured", () => {
    const sim = ctfSim();
    const [raider, task] = pair(sim);
    const taken = touch(sim, task, SPOT.west);
    expect(lines(sim, taken, raider.id).map((h) => [h.eyebrow, h.line, h.tone])).toEqual([["Flag taken", "task has your flag", "bad"]]);
    expect(lines(sim, taken, task.id).map((h) => [h.line, h.tone])).toEqual([["You have their flag", "good"]]);
    kill(sim, task);
    const down = runTicks(sim, 1);
    expect(lines(sim, down, raider.id).map((h) => [h.eyebrow, h.line, h.tone])).toEqual([["Flag down", "Your flag is down · return it", "good"]]);
    const back = touch(sim, raider, { x: flagOf(sim, 0).x + 0.3, y: flagOf(sim, 0).y });
    expect(lines(sim, back, raider.id).map((h) => [h.eyebrow, h.line])).toEqual([["Flag returned", "You returned your flag"]]);
    const cap = captureWith(sim, raider, 1);
    const capped = lines(sim, cap.filter((e) => e.type !== "flag" || e.what === "captured"), task.id);
    expect(capped.map((h) => [h.eyebrow, h.line, h.tone])).toEqual([["Capture", "Raiders score · 1 – 0", "bad"]]);
    expect(capped[0]!.hold).toBeGreaterThan(lines(sim, taken, raider.id)[0]!.hold);
  });

  test("and heard: a sting in the head, its variant good or bad for the player's side", () => {
    const e: SimEventMap["flag"] = { what: "taken", entityId: 1, team: 0, by: 3, side: 1, x: 4, y: 9, note: "stand", value: 0 };
    const world = (team: number | null): CueWorld => ({ localId: 7, floorSurface: () => "stone", soldierAt: () => null, dummyAt: () => null, random: () => 0.5, teamOf: () => team });
    const variant = (ev: SimEventMap["flag"], team: number | null): string => {
      const out: Cue[] = [];
      flagCues(ev, world(team), out);
      expect(out.map((c) => [c.name, c.positional, c.local])).toEqual([["flag", false, true]]);
      return out[0]!.variant;
    };
    expect([variant(e, 0), variant(e, 1), variant(e, null)]).toEqual(["take-bad", "take-good", "take-good"]);
    expect([variant({ ...e, what: "captured", side: 1 }, 1), variant({ ...e, what: "captured", side: 1 }, 0)]).toEqual(["capture-good", "capture-bad"]);
    expect([variant({ ...e, what: "returned" }, 0), variant({ ...e, what: "dropped" }, 1)]).toEqual(["return-good", "drop-bad"]);
    expect(makeCue("flag", 0, 0).name).toBe("flag");
  });
});

describe("the marks", () => {
  test("both flags marked for the player, words by their state, no ring; none for the flag on its own back", () => {
    const sim = ctfSim();
    const [raider, task] = pair(sim);
    const marks = () => flagMarks(view(sim), raider.id, raider.team, raider, sim.state.time);
    expect(marks().map((m) => [m.label, m.pulse, m.kind])).toEqual([
      ["Your flag", false, "flag"],
      ["Enemy flag", false, "flag"],
    ]);
    touch(sim, task, SPOT.west);
    touch(sim, raider, SPOT.east);
    expect(marks().map((m) => m.label)).toEqual(["task · your flag"]);
    kill(sim, task);
    runTicks(sim, 1);
    expect(marks().map((m) => m.label)).toEqual(["Your flag · 20"]);
  });
});

describe("the menu", () => {
  test("lists Capture the Flag with its forms — the standard match, a quick one, a long one — and the setup starts what it says", () => {
    const game = menuGames().find((g) => g.id === CTF_MODE)!;
    expect(game).toMatchObject({ title: "Capture the Flag", map: "dust-yard", bots: [3, 4], link: true, facts: ["2 teams", "First to 3", "10 min", "Dust Yard"] });
    expect(game.variants!.map((v) => v.id)).toEqual(["match", "quick", "long"]);
    expect(MODE_HUDS[CTF_MODE]!.menu!.backdrop).toBe("yard-arcade");
    const quick = { ...defaultSetup(game), variant: "quick" };
    const url = new URL(matchUrl("http://localhost/?menu=1", quick, game));
    expect([url.searchParams.get("mode"), url.searchParams.get("limit"), url.searchParams.get("minutes")]).toEqual(["ctf", String(CTF_QUICK.scoreLimit), String(CTF_QUICK.timeLimit! / 60)]);
    expect(setupPlan({ ...defaultSetup(game), variant: "long" }, game).modeOptions).toEqual(CTF_LONG);
    // (A match made so is the mode's own: its state's knobs are the form's.)
    expect(ctf(ctfSim(CTF_QUICK))).toMatchObject({ scoreLimit: 1, timeLimit: 300 });
  });
});
