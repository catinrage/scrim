/**
 * Falls short of walls, and the fallen judged where they lie (soldier track):
 *
 *  - soldier-wall-fall: a soldier shot with its back to the courtyard's L wall crumples against it (0.25×, frame by
 *                       frame), one shot on the wall's far face does too, one shot along the wall turns along it;
 *                       then all three at play zoom. Before the fix they fell into the wall and vanished under it.
 *  - soldier-palm-body: fog of war on; an enemy killed behind the square's palm (the trunk hides where it stood)
 *                       falls out of its shadow and is drawn, then kept as a corpse after it respawns.
 */
import { BUTTON } from "../../src/sim/command";
import { fail, run, type Scenarios } from "./common";
import { frames, pin, place, press, recruit, stage, warmUp } from "./soldier-kit";

/** Shoot soldier `foe` from where the player stands until it is down (slow motion from its last few hit points). */
async function gunDown(page: Parameters<Scenarios[string]>[0], foe: number): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (!((await run(page, `__scrim.game.sim.soldier(${foe}).alive`)) as boolean)) return;
    const hp = (await run(page, `__scrim.game.sim.soldier(${foe}).hp`)) as number;
    if (hp <= 34) await run(page, `__scrim.slowMotion(0.25)`);
    await press(page, { buttons: BUTTON.Fire });
    await run(page, `__scrim.debugStep(${hp <= 34 ? 0.06 : 0.2})`);
  }
  if ((await run(page, `__scrim.game.sim.soldier(${foe}).alive`)) as boolean) fail(`soldier ${foe} did not go down`);
}

/** Kill soldier `id` where it stands, the blow travelling along `angle` (the sim's state and its death event). */
const kill = (id: number, angle: number) =>
  `(() => { const g = __scrim.game; const s = g.sim.soldier(${id}); s.hp = 0; s.alive = false; s.respawnTimer = 99; s.deaths++;
    g.sim.events.emit("death", { victimId: s.id, victimKind: "soldier", killerId: g.localId, source: "carbine", x: s.x, y: s.y, angle: ${angle}, headshot: false }); })()`;

export const FALL_SCENARIOS: Scenarios = {
  async "soldier-wall-fall"(page, snap) {
    const ids = await stage(page, "golden", false);
    const me = ids[0]!;
    const foe = ids[1]!;
    // The L wall's column (x = 19, rows 10–12): Viper with its back to its west face, the player 5 m west.
    await place(page, foe, 18.45, 11.5, Math.PI, "carbine");
    await place(page, me, 13.5, 11.5, 0, "carbine");
    await run(page, `__scrim.setAim(18.45, 11.5)`);
    await run(page, `__scrim.debugStep(0.4)`);
    await warmUp(page);
    await gunDown(page, foe);
    await frames(page, snap, "back-to-wall", 8, 0.12, {}, 3.6, [18.2, 11.5]);
    await run(page, `__scrim.slowMotion(1)`);
    // On the wall's east face, and beside it with the blow running along it (it turns along the wall).
    const east = await recruit(page, 1, "East");
    const along = await recruit(page, 1, "Along");
    await place(page, east, 20.4, 10.8, 0, "carbine");
    await place(page, along, 18.6, 13.6, 0, "scattergun");
    await run(page, `__scrim.debugStep(0.3)`);
    await run(page, kill(east, Math.PI));
    await run(page, kill(along, -Math.PI / 2 + 0.2));
    await frames(page, snap, "east-and-along", 6, 0.2, {}, 4.6, [19.5, 12.2]);
    await run(page, `__scrim.debugStep(2)`);
    await run(page, pin(19, 12, 15));
    await run(page, `__scrim.debugStep(0.05)`);
    await snap("play-zoom");
    await run(page, `__scrim.camera(null)`);
  },

  async "soldier-palm-body"(page, snap) {
    const ids = await stage(page, "golden", true);
    const me = ids[0]!;
    const foe = ids[1]!;
    // The palm on the square (28.5, 16.5): the player north of it, Viper south of it, hidden by the trunk.
    await place(page, me, 28.5, 12.2, Math.PI / 2, "carbine");
    await place(page, foe, 28.5, 19.4, -Math.PI / 2, "carbine");
    await run(page, `__scrim.setAim(28.5, 19.4)`);
    await run(page, `__scrim.debugStep(0.4)`);
    await warmUp(page);
    const hidden = (await run(page, `!__scrim.game.visibility.canSeeSoldier(28.5, 19.4)`)) as boolean;
    console.log(`[soldier] where Viper stands is hidden by the trunk: ${hidden}`);
    if (!hidden) fail("the palm's trunk should hide where Viper stands");
    await run(page, kill(foe, 0));
    await run(page, `__scrim.debugStep(1.2)`);
    await run(page, `${pin(28.8, 16.8, 9)}; __scrim.game.render()`);
    const drawn = (await run(page, `__scrim.ext.soldier.stats().drawn`)) as number;
    console.log(`[soldier] drawn with the body down: ${drawn}`);
    if (drawn < 2) fail("the fallen body in plain view must be drawn");
    await snap("fallen-in-view");
    // It respawns in its spawn: the body stays as a corpse, drawn where it lies.
    await run(page, `(() => { const s = __scrim.game.sim.soldier(${foe}); s.respawnTimer = 0.01; })()`);
    await run(page, `__scrim.debugStep(0.6)`);
    await run(page, `${pin(28.8, 16.8, 9)}; __scrim.game.render()`);
    const corpses = (await run(page, `JSON.stringify(__scrim.ext.soldier.stats())`)) as string;
    console.log(`[soldier] after the respawn: ${corpses}`);
    if (JSON.parse(corpses).corpses < 1) fail("the corpse in plain view must be drawn");
    await snap("corpse-in-view");
    await run(page, `__scrim.camera(null)`);
  },
};
