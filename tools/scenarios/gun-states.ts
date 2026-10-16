/**
 * A gun's state where it shows (the owner's asks, 2026-10-16), on Dust Yard at noon, fog of war off, bots still:
 *
 *   held:    two soldiers side by side holding the laser rifle, one crimson, one cobalt: its lens, coils and cell in
 *            the beam's colour
 *   laser:   a laser rifle tossed (G) in violet, lying on the sand in its colour
 *   usp:     two USP-S tossed side by side: one as it comes (bare), one with its can screwed on
 *
 * Stills `gun-states-NN-<what>` in the shot directory.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenario, type Scenarios } from "./common";
import { look, studio } from "./looks-kit";
import { js, warmUp } from "./soldier-kit";

const DROP = 1 << 10;
/** Somewhere out of the way, the player is put after a toss (lest it walk over what it let go of). */
const AWAY = { x: 44, y: 6 } as const;

/** Put `item` in the player's hands in mode `mode` (as it comes when null), at (x, y) aiming east; toss it (G). */
async function toss(page: Page, me: number, item: string, mode: number | null, x: number, y: number): Promise<void> {
  await run(page, `(() => { const it = __scrim.arm(${js(item)}, {}, ${me}); ${mode === null ? "" : `it.mode = ${mode};`} __scrim.teleport(${x}, ${y}, ${me}); })()`);
  await run(page, `__scrim.setAim(${x + 6}, ${y})`);
  await run(page, `__scrim.debugStep(0.3)`);
  await run(page, `__scrim.debugStep(0.05, 60, { buttons: ${DROP} })`);
  await run(page, `__scrim.debugStep(1.2)`);
  await run(page, `__scrim.teleport(${AWAY.x}, ${AWAY.y}, ${me})`);
  await run(page, `__scrim.debugStep(0.1)`);
}

/** The modes of what lies loose of `item`, as the player's client knows them. */
const lying = async (page: Page, item: string): Promise<number[]> =>
  JSON.parse((await run(page, `JSON.stringify(__scrim.game.sim.world.all({ id: "pickup" }).filter((d) => d.item.def === ${js(item)}).map((d) => d.item.mode))`)) as string) as number[];

export const gunStates: Scenario = async (page, snap) => {
  const ids = await studio(page, "noon");
  await run(page, `(() => { Object.assign(__scrim.game.settings, { godMode: true }); __scrim.game.applySettings(); })()`);
  const [me, other] = [ids[0]!, ids[1]!];
  await warmUp(page);
  // Held, in two colours: crimson in the player's hands, cobalt in the other's beside it.
  await run(page, `(() => { __scrim.arm("laser-rifle", {}, ${me}).mode = 1; __scrim.arm("laser-rifle", {}, ${other}).mode = 2;
    __scrim.teleport(26.3, 20.4, ${me}); __scrim.teleport(26.3, 21.5, ${other}); __scrim.game.authority.soldier(${other}).aim = 0; })()`);
  await run(page, `__scrim.setAim(34, 20.4)`);
  await run(page, `__scrim.debugStep(0.5)`);
  await look(page, 26.6, 20.95, 2.6);
  await snap("held-crimson-cobalt");
  // On the floor: the laser in violet; the USP-S as it comes, and with its can on.
  await run(page, `__scrim.arm("carbine", {}, ${other})`);
  await run(page, `__scrim.teleport(${AWAY.x}, ${AWAY.y + 1.5}, ${other})`);
  await toss(page, me, "laser-rifle", 3, 25, 20.5);
  if (!(await lying(page, "laser-rifle")).includes(3)) fail("the violet laser should lie on the floor, violet");
  await look(page, 26.4, 20.5, 1.8);
  await snap("laser-violet-lying");
  await toss(page, me, "usp-s", null, 25, 22.6);
  await toss(page, me, "usp-s", 0, 25, 23.4);
  const usp = await lying(page, "usp-s");
  if (usp.sort().join() !== "0,1") fail(`two USP-S should lie, one with its can and one bare (modes ${usp.join()})`);
  await look(page, 26.4, 23, 1.6);
  await snap("usp-s-lying-bare-and-canned");
};

export const GUN_STATES_SCENARIOS: Scenarios = { "gun-states": gunStates };
