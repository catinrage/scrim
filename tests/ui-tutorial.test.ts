/**
 * The Tutorial's HUD (client/looks/mode-hud-tutorial.ts) and its step card (ui/lesson-card.ts): the lesson in hand as
 * the course's state says it — its part, its keys, how far it has come, where it is done — and the course's result once
 * it is over.
 */
import { describe, expect, test } from "bun:test";
import { courseStars, courseTime, tutorialHud } from "../src/client/looks/mode-hud-tutorial";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { BINDABLE, DEFAULT_BINDINGS, withSlot } from "../src/core/bindings";
import { DUST_YARD } from "../src/maps/dust-yard";
import { BUTTON } from "../src/sim/command";
import { LESSONS } from "../src/sim/content";
import { createMatch } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";
import { goToLesson, lessonsOf, tutorialOf, TUTORIAL_SIDE } from "../src/sim/tutorial/course";
import { TUTORIAL_MODE } from "../src/sim/tutorial/types";
import { applyDamage } from "../src/sim/damage/damage";
import { keyLabels, NO_KEY_LABELS } from "../src/ui/key-labels";
import { actionKey, lessonHtml } from "../src/ui/lesson-card";
import { showsBar } from "../src/ui/mode-hud";
import { blow } from "./damage-fixtures";
import { cmd, runTicks } from "./sim-fixtures";

function tutorial(): { sim: Sim; id: number } {
  const { sim } = createMatch({ mode: TUTORIAL_MODE, map: DUST_YARD, seed: 3 });
  const id = sim.dispatch({ type: "addSoldier", init: { name: "You", team: TUTORIAL_SIDE.Player } })!;
  return { sim, id };
}

const play = (sim: Sim, id: number, n: number, c: Parameters<typeof cmd>[0] = {}): void => void runTicks(sim, n, () => new Map([[id, cmd(c)]]));

function skipTo(sim: Sim, id: number, lesson: string): void {
  const st = tutorialOf(sim.state)!;
  goToLesson(sim, st, lessonsOf(st.course).findIndex((l) => l.id === lesson));
  play(sim, id, 1);
}

describe("the step card's model", () => {
  test("the first lesson: its part, its place in the course, its keys, its marker — and no match bar", () => {
    const { sim, id } = tutorial();
    const m = tutorialHud(sim.state)!;
    const l = m.lesson!;
    expect([l.chapter, l.title, l.step, l.of]).toEqual(["Move and look", "Walk to the marker", 1, lessonsOf("dust-yard").length]);
    expect(l.keys).toEqual([{ actions: ["up", "left", "down", "right"], label: "Move" }]);
    expect(l.marker).toEqual({ kind: "goal", x: 4.5, y: 29.5, label: "Here" });
    expect(l.pass).toBe("Stand on the flashing gold marker.");
    expect(l.steps.map((s) => s.state).slice(0, 3)).toEqual(["now", "todo", "todo"]);
    expect([m.banner, showsBar(m)]).toEqual([null, false]);
    expect(MODE_HUDS[TUTORIAL_MODE]!.model(sim.state, id)?.lesson?.title).toBe("Walk to the marker");
  });

  test("a counted goal prints how far it has come, in its unit", () => {
    const { sim, id } = tutorial();
    skipTo(sim, id, "yard-walk");
    expect(tutorialHud(sim.state)!.lesson!.progress).toEqual({ text: "0.0 / 4 m", share: 0 });
    play(sim, id, 64, { moveY: 1, buttons: BUTTON.Walk });
    const p = tutorialHud(sim.state)!.lesson!.progress!;
    expect(p.share).toBeGreaterThan(0.2);
    expect(p.text).toMatch(/^\d\.\d \/ 4 m$/);
    skipTo(sim, id, "yard-targets");
    expect(tutorialHud(sim.state)!.lesson!.progress).toEqual({ text: "0 / 3", share: 0 });
  });

  test("the armoury lists its five things by name and what to do with each, each ticked off as it is used", () => {
    const { sim, id } = tutorial();
    skipTo(sim, id, "yard-armoury");
    tutorialOf(sim.state)!.marks.push(3);
    const l = tutorialHud(sim.state)!.lesson!;
    expect(l.items).toEqual([
      { name: "Void Pearl", how: "Throw it", done: false },
      { name: "Molotov", how: "Throw it", done: false },
      { name: "Chainsaw", how: "Hit a target with it", done: false },
      { name: "Freeze grenade", how: "Throw it", done: true },
      { name: "RPG-7", how: "Fire it", done: false },
    ]);
    expect(l.progress).toBeNull();
  });

  test("the course over: no card, its result in the kit's print — the lessons, the time, the falls and its stars", () => {
    const { sim, id } = tutorial();
    skipTo(sim, id, "yard-fight");
    play(sim, id, 64 * 4);
    for (const bot of tutorialOf(sim.state)!.bots) applyDamage(sim, bot, blow({ damage: 500, attackerId: id, source: "carbine" }));
    play(sim, id, 2);
    const m = tutorialHud(sim.state)!;
    const of = lessonsOf("dust-yard").length;
    expect([m.lesson, showsBar(m)]).toEqual([undefined, false]);
    expect(m.banner).toMatchObject({ title: "Ready for a match", look: "kit", outcome: "win", next: null, rating: { earned: 3, of: 3 } });
    expect(m.banner!.facts!.map((f) => f.label)).toEqual(["Lessons", "Time", "Falls"]);
    expect(m.banner!.facts![0]!.value).toBe(`${of} / ${of}`);
    expect(m.banner!.facts![2]!.value).toBe("none");
    expect([courseStars(0), courseStars(2), courseStars(3)]).toEqual([3, 2, 1]);
    expect([courseTime(5), courseTime(65), courseTime(600)]).toEqual(["0:05", "1:05", "10:00"]);
  });
});

describe("the step card", () => {
  test("every key a lesson names is an action the player can bind", () => {
    for (const l of LESSONS.all) for (const k of l.keys) for (const a of k.keys) expect(BINDABLE as readonly string[]).toContain(a);
  });

  test("its caps print the keys the player has now", () => {
    expect(["up", "left", "down", "right", "fire", "use", "slot4"].map((a) => actionKey(NO_KEY_LABELS, a))).toEqual(["W", "A", "S", "D", "LMB", "E", "4"]);
    const rebound = keyLabels(withSlot(DEFAULT_BINDINGS, "use", 0, "KeyF"));
    expect(actionKey(rebound, "use")).toBe("F");
    const { sim, id } = tutorial();
    skipTo(sim, id, "yard-swap");
    const l = tutorialHud(sim.state)!.lesson!;
    expect(lessonHtml(l)).toContain(`<kbd class="k-key ls-cap">E</kbd>`);
    expect(lessonHtml(l, rebound)).toContain(`<kbd class="k-key ls-cap">F</kbd>`);
  });

  test("its markup: the part and the count, the title, the keys, the course's ticks; text escaped", () => {
    const { sim, id } = tutorial();
    skipTo(sim, id, "yard-armoury");
    const l = tutorialHud(sim.state)!.lesson!;
    const html = lessonHtml({ ...l, title: "<b>Try</b>" });
    expect(html).toContain("The armoury");
    expect(html).toContain(`${String(l.step).padStart(2, "0")} / ${String(l.of).padStart(2, "0")}`);
    expect(html).toContain("&lt;b&gt;Try&lt;/b&gt;");
    expect(html.match(/class="ls-item[ "]/g)?.length).toBe(5);
    expect(html).toContain(`<span class="ls-item-name">Chainsaw</span><span class="ls-item-how">Hit a target with it</span>`);
    expect(html).toContain(`<span class="k-label k-label--gold ls-pass-label">To pass</span><span class="ls-pass-text">${l.pass}</span>`);
    expect(html.match(/class="ls-step /g)?.length).toBe(l.of);
    expect(html.match(/ls-step is-now/g)?.length).toBe(1);
    expect(html).not.toContain("ls-progress");
  });
});
