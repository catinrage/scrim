/**
 * The Tutorial (sim/teams/mode-tutorial.ts): its step card (ui/lesson-card.ts) and marker on the first lesson, its
 * goal's beacon in the world (client/systems/goal-beacon.ts) in a wave, at rest and met, the armoury's list half
 * done, the course's result, the cheats lesson in the demo (its Cheats handle on the right edge), and the demo's list
 * of games with the Tutorial marked "Start here".
 *
 *   bun tools/shot.ts tutorial [outDir]
 *   bun tools/shot.ts tutorial-cheats [outDir]
 *   bun tools/shot.ts tutorial-menu [outDir]
 *
 * The course is moved on in the server's sim (`game.authority`) and the replica synced, as a test sets a scene.
 */
import { lessonsOf } from "../../src/sim/tutorial/course";
import { asDesktop, fail, reopen, run, type Scenarios } from "./common";
import { shot } from "./ui-kit";

/** Lesson `id` in hand: the one before it set, then met by a hop of the player to (x, y) — a portal's step. */
function lessonAt(id: string, x: number, y: number): string {
  const i = lessonsOf("dust-yard").findIndex((l) => l.id === id);
  if (i < 1) throw new Error(`No lesson ${id}`);
  return `(()=>{
    const g=__scrim.game,a=g.authority,st=a.state.mode.state,me=g.localId;
    st.step=${i - 1};st.lastUp=1;
    a.dispatch({type:"teleport",id:me,x:${x},y:${y}});
    for(let k=0;k<3;k++)a.step(new Map());
    g.sync();
    if(st.step!==${i})throw Error("Not on lesson ${id}: "+st.step);
  })()`;
}

export const TUTORIAL_SCENARIOS: Scenarios = {
  async tutorial(page, snap) {
    await run(page, "__scrim.debugStep(1)");
    if ((await run(page, "!!document.querySelector('.lesson:not([hidden]) .ls-title')")) !== true) fail("the step card is up on the first lesson");
    await run(page, "__scrim.game.render()");
    await shot(page, snap, "first-lesson");
    // The goal's beacon in the world, grown in and through a wave.
    if ((await run(page, "!!__scrim.ext.tutorialGoal?.where()")) !== true) fail("the first lesson's goal has its beacon");
    // (The player a few steps short of it, so it is on the screen.)
    await run(page, `(()=>{const g=__scrim.game;g.authority.dispatch({type:"teleport",id:g.localId,x:3.5,y:26});g.authority.step(new Map());g.sync();})()`);
    await run(page, "__scrim.debugStep(2.4)");
    await run(page, "__scrim.game.render()");
    await shot(page, snap, "beacon");
    await run(page, "__scrim.debugStep(1.1)");
    await run(page, "__scrim.game.render()");
    await shot(page, snap, "beacon-rest");
    // Stepped onto it: the lesson met, a burst where it stood.
    await run(page, `(()=>{const g=__scrim.game;g.authority.dispatch({type:"teleport",id:g.localId,x:4.5,y:29.5});for(let k=0;k<3;k++)g.authority.step(new Map());g.sync();})()`);
    await run(page, "__scrim.debugStep(0.2)");
    if ((await run(page, "__scrim.ext.tutorialGoal.where()")) !== null) fail("the beacon is gone once its lesson is met");
    await run(page, "__scrim.game.render()");
    await shot(page, snap, "beacon-met");
    // The armoury, the Whisper Stone and the freeze grenade used: the player at its rack row.
    await run(page, lessonAt("yard-armoury", 7.5, 40.6));
    await run(page, "(()=>{const g=__scrim.game,st=g.authority.state.mode.state;st.marks.push(0,3);st.progress=2;g.sync();})()");
    await run(page, "__scrim.debugStep(1.2)");
    if ((await run(page, "document.querySelectorAll('.ls-item.is-done').length")) !== 2) fail("two of the armoury's things are ticked off");
    await run(page, "__scrim.game.render()");
    await shot(page, snap, "armoury");
    // The course done: its result.
    await run(page, "(()=>{const g=__scrim.game,st=g.authority.state.mode.state;st.phase=1;st.step=99;st.endedAt=st.startedAt+412;st.falls=1;g.authority.step(new Map());g.sync();})()");
    await run(page, "__scrim.debugStep(1.5)");
    await run(page, "__scrim.game.render()");
    await shot(page, snap, "complete");
  },
  async "tutorial-cheats"(page, snap) {
    await reopen(page, "mode=tutorial&demo=1");
    const i = lessonsOf("dust-yard").findIndex((l) => l.id === "yard-cheats");
    await run(page, `(()=>{const g=__scrim.game,st=g.authority.state.mode.state;st.step=${i};g.authority.step(new Map());g.sync();})()`);
    await run(page, "__scrim.debugStep(1.2)");
    if ((await run(page, "document.querySelector('.lesson:not([hidden]) .ls-title')?.textContent")) !== "Turn on a cheat") fail("the cheats lesson is in hand");
    if ((await run(page, "!!document.querySelector('.cheats-tab:not([hidden])')")) !== true) fail("the Cheats handle shows");
    await run(page, "__scrim.game.render()");
    await shot(page, snap, "cheats");
  },
  async "tutorial-menu"(page, snap) {
    await asDesktop(page);
    await reopen(page, "menu=1&demo=1");
    await run(page, "document.fonts.ready.then(() => true)");
    await page.keyboard.press("Enter");
    await run(page, "__scrim.debugStep(0.4)");
    await run(page, "__scrim.debugStep(1.2)");
    if ((await run(page, "document.querySelector('.k-entry.is-focus .k-entry-mark')?.textContent")) !== "Start here") fail("the Tutorial is in focus, marked Start here");
    await run(page, "__scrim.game.render()");
    await shot(page, snap, "demo-games");
  },
};
