/**
 * Heist's HUD (docs/plan M14: the light gem, the noise ring, the guards' attention, the job, the alarm, the result),
 * on the mode's test map at night (`?mode=heist`), six stills:
 *
 *   shadow:     the thief running through the dark yard — the gem dark ("Hidden"), the job's first step, and the ring
 *               of his own noise out at its reach
 *   lamp:       stepped into the floodlight's pool in front of the yard's guard — the gem burning ("Exposed"), the
 *               guard's fan opening toward him, half filled
 *   suspicious: back at the pool's edge (the gem in half light), a "?" over the guard; the other guard, beyond the
 *               screen's edge, noticing too: his cue at the edge; the safe has been seen: its marker, and the job's
 *               second step
 *   alarm:      the loot on his back, seen: the strip across the top with its clock, "!" over the guard, the fan
 *               full and red, the way out's marker
 *   result:     out through the gate: the result in the kit's print — the stars, the score line by line
 *   caught:     tased and cuffed in the yard: the caption under the picture
 *
 * The guards do not think here (the stills must not depend on their brain): what a guard's `alert` and `notice`
 * are, the scenario sets, and the alarm is raised in the mode's state by hand. The thief's `exposure` is the sim's
 * once the sim judges it (a thief in the dark reads under 1); until then the scenario sets it too.
 *
 * Every check logs `[heist-hud] ok: …` and fails the run otherwise. HEIST_DRY=1: the run and its log, no stills.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, stepUntil } from "./effects-kit";
import { stage } from "./signature-kit";
import { settle } from "./ui-kit";

type Snap = (n: string) => Promise<void>;

/** Button bits (sim/command.ts BUTTON): Fire, Use. */
const FIRE = 1;
const USE = 8;

/**
 * Spots on the test map (src/maps/heist-test.ts HEIST_SPOTS): the yard's floodlight stands at (17, 14) and shines
 * north-west over the path to the front door; its bright pool reaches 8.25 m from its head, its edge fades out by 12 m.
 */
const SPOT = {
  /** The dark yard south of the driveway, outside the floodlight's cone. */
  dark: { x: 8.5, y: 17.5 },
  /** In the bright pool, four metres in front of the yard's guard. */
  pool: { x: 13.2, y: 10.6 },
  /** Ten metres out along the floodlight's aim: where its pool fades — half light. */
  edge: { x: 11.8, y: 5.1 },
  atSafe: { x: 31.4, y: 5.5 },
  wayOut: { x: 3.5, y: 11.5 },
  /** Far south across the yard: off the screen from `edge`, in a clear line from it. */
  beyond: { x: 11.8, y: 21.6 },
} as const;

function check(ok: boolean, label: string): void {
  console.log(`[heist-hud] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** Soldier `id` to (x, y), standing still, facing `aim`. */
const place = (page: Page, id: number, at: { x: number; y: number }, aim: number): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; const s = g.sim.soldier(${id}); __scrim.teleport(${at.x}, ${at.y}, ${id}); s.aim = ${aim}; s.vx = 0; s.vy = 0; })()`);

/** A guard's attention, by hand (its brain does not think here). */
const attend = (page: Page, id: number, alert: number, notice: number): Promise<unknown> =>
  run(page, `(() => { const s = __scrim.game.sim.soldier(${id}); s.alert = ${alert}; s.notice = ${notice}; })()`);

/** What the page shows of the stealth HUD. */
interface Shown {
  job: string;
  count: string;
  gem: string;
  word: string;
  lit: string;
  alert: string;
  carry: string;
  marks: { mark: string; off: boolean; noticing: boolean; hot: boolean }[];
  marker: string;
  banner: string;
  look: string;
}

const shown = (page: Page): Promise<Shown> =>
  get<Shown>(
    page,
    `(() => { const q = (s) => document.querySelector(s); const text = (s) => { const n = q(s); return n && !n.closest("[hidden]") ? n.textContent.trim() : ""; };
      return { job: text(".st-job-line"), count: text(".st-job-count"), gem: q(".st-gem")?.hidden ? "" : (q(".st-gem")?.dataset.state ?? ""), word: text(".st-gem-word"),
        lit: q(".st-gem-stone")?.style.getPropertyValue("--lit") ?? "", alert: text(".st-alert"), carry: text(".st-carry"),
        marks: [...document.querySelectorAll(".wm")].map((n) => ({ mark: n.dataset.mark ?? "", off: n.classList.contains("is-off"), noticing: n.classList.contains("is-noticing"), hot: n.classList.contains("is-hot") })),
        marker: q(".om")?.hidden ? "" : text(".om-text"), banner: text(".mode-banner .mode-title"), look: q(".mode-banner")?.dataset.look ?? "" }; })()`,
  );

export const HEIST_HUD_SCENARIOS: Scenarios = {
  async "heist-hud"(page, shoot) {
    const snap: Snap = process.env.HEIST_DRY ? async () => {} : shoot;
    await reopen(page, "mode=heist&map=test-heist");
    const [me, yard, hall] = (await stage(page, { time: 1, ai: false, keepBots: 2, fog: true })) as [number, number, number];
    await run(page, `__scrim.ext.audio.unlock()`);
    const still = async (label: string): Promise<void> => {
      await run(page, "__scrim.game.render()");
      await settle(page, ["st-gem-breathe", "st-gem-glint", "st-alarm-breathe"]);
      await snap(label);
    };

    // The thief in the dark of the yard: does the sim judge his exposure yet (under 1 there), or is it the scenario's to set?
    await place(page, me, SPOT.dark, 0);
    await hold(page, 0.2);
    const judged = (await get<number>(page, `__scrim.game.sim.soldier(${me}).exposure`)) < 1;
    console.log(`[heist-hud] the thief's exposure is ${judged ? "the sim's" : "set by the scenario (the sim does not judge it yet)"}`);
    const expose = (v: number): Promise<unknown> => (judged ? Promise.resolve() : run(page, `(() => { __scrim.game.sim.soldier(${me}).exposure = ${v}; __scrim.game.render(); })()`));

    // 1. Running east through the dark: the gem dark, the first step, his noise's ring.
    await run(page, `__scrim.setAim(${SPOT.dark.x + 12}, ${SPOT.dark.y})`);
    await hold(page, 1.0, { moveX: 1, moveY: 0 });
    await expose(0.15);
    let s = await shown(page);
    const rings = await get<{ own: number; ownRings: number }>(page, "__scrim.ext.ui.stats()");
    check(s.job === "Find the safe" && s.count === "01 / 04", `the job's first step (${s.job}, ${s.count})`);
    check(s.gem === "hidden" && s.word === "Hidden", `in the dark the gem is dark (${s.gem}, "${s.word}", lit ${s.lit})`);
    check(rings.own >= 2 && rings.ownRings >= 1, `running rings his own noise (${rings.own} so far, ${rings.ownRings} on the floor)`);
    check(s.marks.length === 0 && s.marker === "", "no guard is marked, nothing is pointed at");
    await still("shadow");

    // Walking makes no ring: quiet movement draws none.
    const before = rings.own;
    await hold(page, 1.0, { moveX: -1, moveY: 0, buttons: 16 });
    check((await get<{ own: number }>(page, "__scrim.ext.ui.stats()")).own === before, "walking rings nothing");

    // 2. Into the floodlight's pool, in front of the yard's guard: the gem burns, his fan opens toward the thief.
    await run(page, "__scrim.setAim(null)");
    await place(page, me, SPOT.pool, 0);
    await attend(page, yard, 0, 0.55);
    await hold(page, 0.25);
    await expose(1);
    s = await shown(page);
    check(s.gem === "seen" && s.word === "Exposed", `in the pool the gem burns (${s.gem}, "${s.word}", lit ${s.lit})`);
    check(s.marks.length === 1 && s.marks[0]!.noticing && !s.marks[0]!.hot && s.marks[0]!.mark === "", `the guard's fan, no mark yet (${JSON.stringify(s.marks)})`);
    await still("lamp");

    // 3. The safe seen (a look into its room), then back to the pool's edge: "?" over the yard's guard; the other
    //    guard, far along the office's side, noticing from beyond the screen's edge.
    await place(page, me, SPOT.atSafe, 0);
    await hold(page, 0.1);
    await place(page, me, SPOT.edge, 0);
    await place(page, hall, SPOT.beyond, -Math.PI / 2);
    await attend(page, yard, 1, 0.3);
    await attend(page, hall, 0, 0.45);
    await hold(page, 0.3);
    await expose(0.55);
    s = await shown(page);
    check(s.job === "Crack the safe" && s.count === "02 / 04" && s.marker.startsWith("Safe"), `the safe seen: the second step and its marker (${s.job}, ${s.count}, "${s.marker}")`);
    check(s.gem === "hidden" && s.word === "Half light", `at the pool's edge the gem is in half light (${s.gem}, "${s.word}", lit ${s.lit})`);
    check(s.marks.some((m) => m.mark === "?" && !m.off), `"?" over the yard's guard (${JSON.stringify(s.marks)})`);
    check(s.marks.some((m) => m.off && m.noticing), "the guard beyond the edge has his cue there");
    await still("suspicious");

    // A guard the thief cannot see is never marked: the far one inside the office, behind its walls.
    await place(page, hall, { x: 30.5, y: 11.5 }, Math.PI);
    await hold(page, 0.2);
    check((await shown(page)).marks.length === 1, "a guard out of sight has no mark, whatever he is doing");

    // 4. The lock worked for real, the loot taken; back in the yard, seen: the alarm.
    await place(page, me, SPOT.atSafe, 0);
    await attend(page, yard, 0, 0);
    await attend(page, hall, 0, 0);
    await stepUntil(page, `__scrim.game.sim.state.entities.some((e) => e.kind === "safe" && e.open)`, 9, { buttons: USE });
    await hold(page, 0.6);
    await hold(page, 0.08, { buttons: USE });
    await hold(page, 0.2);
    await place(page, me, SPOT.pool, Math.PI);
    await run(
      page,
      `(() => { const st = __scrim.game.sim.state; const h = st.mode.state; h.phase = "alarm"; h.alarmUntil = st.time + 47; h.alarms = 1; h.seen = 2;
        h.seenX = ${SPOT.pool.x}; h.seenY = ${SPOT.pool.y}; h.seenAt = st.time; })()`,
    );
    await attend(page, yard, 2, 1);
    await hold(page, 0.3);
    await expose(1);
    s = await shown(page);
    const audio = await get<{ siren: boolean; state: string }>(page, "__scrim.ext.audio.stats()");
    check(s.alert.includes("Alarm") && /0:4\d/.test(s.alert) && s.alert.includes("They know you are here"), `the alarm's strip (${s.alert})`);
    check(s.job === "Get to the way out" && s.count === "04 / 04" && s.carry.startsWith("1"), `the loot on his back, the last step (${s.job}, ${s.count}, carry "${s.carry}")`);
    check(s.marks.some((m) => m.mark === "!" && m.hot), `"!" over the guard, his fan full (${JSON.stringify(s.marks)})`);
    check(s.marker.startsWith("Way out"), `the way out is marked ("${s.marker}")`);
    check(audio.state !== "running" || audio.siren, `the siren sounds while the alarm is up (audio ${audio.state}, siren ${audio.siren})`);
    await still("alarm");

    // 5. Out through the gate with the loot: the result.
    await place(page, me, SPOT.wayOut, Math.PI);
    await hold(page, 1.6);
    s = await shown(page);
    check(s.look === "kit" && s.banner === "Got away", `the result in the kit's print (${s.look}, "${s.banner}")`);
    check(s.gem === "" && s.alert === "", "the gem and the strip are gone once it is over");
    await still("result");

    // The match again (the way on from a result is the page's session's: here, the debug API's restart).
    await run(page, "__scrim.restart()");
    await hold(page, 0.3);
    const again = await get<{ result: string; time: number }>(page, `(() => { const st = __scrim.game.sim.state; return { result: st.mode.state.result, time: st.time }; })()`);
    check(again.result === "" && again.time < 2, `restarted, the heist is on again (result "${again.result}", ${again.time.toFixed(1)} s in)`);
    check((await shown(page)).job === "Find the safe", "a restart forgets what was seen: the safe is to be found again");

    // 6. Tased and cuffed in the yard: the caption under the picture.
    const [me2, yard2] = (await stage(page, { time: 1, ai: false, keepBots: 2, fog: true })) as [number, number, number];
    await place(page, me2, SPOT.pool, 0);
    await place(page, yard2, { x: SPOT.pool.x + 1.15, y: SPOT.pool.y }, Math.PI);
    await run(page, `(() => { const g = __scrim.game; __scrim.arm("taser", {}, ${yard2}); g.puppets.set(${yard2}, { buttons: ${FIRE} }); })()`);
    await stepUntil(page, `__scrim.game.sim.soldier(${me2}).status.some((x) => x.id === "stunned")`, 3);
    await run(page, `__scrim.game.puppets.set(${yard2}, { buttons: ${USE} })`);
    await stepUntil(page, `__scrim.game.sim.state.mode.state.result !== ""`, 4);
    await run(page, `__scrim.game.puppets.clear()`);
    await hold(page, 1.6);
    s = await shown(page);
    check(s.look === "caption" && s.banner === "Caught", `caught: the caption (${s.look}, "${s.banner}")`);
    await still("caught");
  },
};
