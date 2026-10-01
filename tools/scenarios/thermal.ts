/**
 * Thermal goggles (tools/shot.ts), on Dust Yard at night with the fog of war on — two stills:
 *
 *  - `thermal-smoke`: the player's goggles on; a smoke cloud on the courtyard with an enemy walked into its heart (his
 *    footprints fading behind him), a body cooling a few seconds after its death, a flare burning, the player's barrel
 *    hot from a burst. The enemy shows through the smoke; the cold world in greys and blues.
 *  - `thermal-drone`: the drone kit launched over the same scene, its camera cycled to thermal (N, N): the feed's look
 *    over the thermal view, the chip saying THERM.
 */
import { fail, run, type Scenarios } from "./common";
import { FIRE, hold, js, stepUntil } from "./effects-kit";
import { hud } from "./looks-kit";
import { stage } from "./signature-kit";
import { warmUp } from "./soldier-kit";

/** The cloud's heart on the courtyard sand, where the player stands, the body, the flare. */
const CLOUD = { x: 29.5, y: 13.5 } as const;
const ME = { x: 22.5, y: 13.5 } as const;
const BODY = { x: 25.5, y: 17.5 } as const;
const FLARE = { x: 25, y: 9.5 } as const;
/** Real frames the paused client runs after the hour changes, so the eye adapts to the dark. */
const ADAPT = 90;

export const THERMAL_SCENARIOS: Scenarios = {
  async thermal(page, snap) {
    await stage(page, { time: "night", ai: false, keepBots: 0, fog: true, god: true });
    await hud(page, true);
    const me = (await run(page, "__scrim.game.localId")) as number;
    await run(page, `(() => { const g = __scrim.game; __scrim.timeOfDay("night"); for (let i = 0; i < ${ADAPT}; i++) g.advance(1 / 30, false); })()`);
    await run(page, `__scrim.teleport(${ME.x}, ${ME.y}, ${me})`);
    // An enemy to fall: shot once with the longshot, a few seconds before the still (his body cooling).
    const hawk = (await run(page, `__scrim.game.sim.addSoldier({ name: "Hawk", team: 1, isBot: true, x: ${BODY.x}, y: ${BODY.y}, aim: Math.PI }).id`)) as number;
    await run(page, `(() => { __scrim.arm("longshot", { reserve: 5 }, ${me}); __scrim.game.sim.soldier(${me}).drawTimer = 0; __scrim.setAim(${BODY.x}, ${BODY.y}); })()`);
    await hold(page, 0.3);
    await stepUntil(page, `!g.sim.soldier(${hawk}).alive`, 1.5, { buttons: FIRE });
    if ((await run(page, `__scrim.game.sim.soldier(${hawk}).alive`)) as boolean) fail("Hawk did not fall");
    // The cloud, a flare, and Viper walking into the cloud's heart (his steps warm behind him).
    await run(page, `__scrim.ext.areas.add({ x: ${CLOUD.x}, y: ${CLOUD.y}, age: 5, duration: 30, radius: 3.5 })`);
    await run(page, `__scrim.ext.areas.start("flare", ${FLARE.x}, ${FLARE.y})`);
    const viper = (await run(page, `__scrim.game.sim.addSoldier({ name: "Viper", team: 1, isBot: true, x: 35.5, y: ${CLOUD.y + 0.1}, aim: Math.PI }).id`)) as number;
    await run(page, `(() => { __scrim.game.sim.soldier(${viper}).hp = 1e5; __scrim.game.puppets.set(${viper}, { moveX: -1, moveY: 0, aimAngle: Math.PI, aimDist: 6 }); })()`);
    // The goggles on (N), then a burst up at the wall: the barrel hot.
    await run(page, `__scrim.game.sim.give(${me}, "thermal")`);
    await hold(page, 1 / 64, { equip: 1 });
    await run(page, `(() => { __scrim.arm("carbine", { reserve: 90 }, ${me}); __scrim.game.sim.soldier(${me}).drawTimer = 0; __scrim.setAim(${ME.x + 1}, ${ME.y - 6}); })()`);
    await stepUntil(page, `g.sim.soldier(${viper}).x <= ${CLOUD.x + 0.3}`, 3);
    await run(page, `__scrim.game.puppets.set(${viper}, { moveX: 0, moveY: 0, aimAngle: Math.PI, aimDist: 6 })`);
    await hold(page, 0.9, { buttons: FIRE });
    await run(page, `__scrim.setAim(${CLOUD.x}, ${CLOUD.y})`);
    await hold(page, 0.4);
    const state = await run(
      page,
      `JSON.stringify({ thermal: __scrim.game.sim.soldier(${me}).items.find((i) => i.def === "thermal")?.on, post: __scrim.game.post.thermal, heat: __scrim.game.visibility.heat, seen: __scrim.game.visibility.canSeeSoldier(${CLOUD.x}, ${CLOUD.y}, 1.6, ${viper}) })`,
    );
    console.log(`[thermal] ${state}`);
    await run(page, `__scrim.camera(${js({ x: 27.5, y: 13.5, viewHeight: 15 })})`);
    await warmUp(page);
    await run(page, "__scrim.game.render()");
    await snap("thermal-smoke");

    // The drone: the kit set down, up over the courtyard, its camera to thermal (N twice: NV, then thermal).
    await run(page, `__scrim.camera(null)`);
    await run(page, `(() => { __scrim.game.sim.give(${me}, "drone"); __scrim.setAim(${ME.x + 4}, ${ME.y}); })()`);
    await hold(page, 0.6);
    await hold(page, 1.0, { buttons: FIRE });
    await hold(page, 3.2);
    await hold(page, 1.6, { moveX: 1, moveY: 0 });
    await hold(page, 1 / 64, { equip: 1 });
    await hold(page, 0.2);
    await hold(page, 1 / 64, { equip: 1 });
    await hold(page, 0.8);
    const feed = await run(page, `JSON.stringify(__scrim.ext.drone.feed())`);
    console.log(`[thermal] drone feed: ${feed}`);
    if (!String(feed).includes('"thermal":true')) fail("the drone's camera is not in thermal");
    await snap("thermal-drone");
  },
};
