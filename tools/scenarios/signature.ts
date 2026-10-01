/**
 * PLAN §8 "Signature moments" (lead, M6): one scenario per moment, each
 * capturing stills (stepped tick by tick, so a 60 ms flash is caught) and then
 * playing the moment again in real time for the recorded clip:
 *
 *   SHOT_VIDEO=1 bun tools/shot.ts sig-burst <outDir>   → stills + <outDir>/sig-burst.webm
 *
 * - `sig-burst`  golden-hour burst: a carbine emptied across the courtyard;
 * - `sig-bank`   bank shot: an HE off two walls into the grenade yard's corner, then the blast;
 * - `sig-shade`  into the shade: walking from the sand into the lantern-lit arcade (the eye adjusts);
 * - `sig-night`  night raid: flashlight cones sweep the tunnel, one shot lights it, then a firefight;
 * - `sig-body`   the body: at 0.25×, the player strafes, stops, turns and fires, close up.
 *
 * Each fails the run when what it shows never happened (checks in the log as `[sig] ...`).
 */
import { fail, run, type Scenarios } from "./common";
import { FIRE, arm, findThrow, fireShots, grenadeInHand, hold, stepUntil, warmUp } from "./effects-kit";
import { brightness, countEvents, expectCounts, frameAt, js, play, put, recruit, stage } from "./signature-kit";

const WALK = 16;
const ME = "__scrim.game.sim.soldier(__scrim.game.localId)";

export const SIGNATURE_SCENARIOS: Scenarios = {
  /** §8.1: a rifle emptied across the golden courtyard: flashes by the palm, tracers, brass on the paving, the far wall chipping. */
  async "sig-burst"(page, snap) {
    const [me] = await stage(page, { time: "golden" });
    const from: [number, number] = [27.5, 18.5];
    const aim: [number, number] = [39.4, 13.5];
    const setUp = async () => {
      await put(page, me!, from[0], from[1], Math.atan2(aim[1] - from[1], aim[0] - from[0]));
      await run(page, `__scrim.setAim(${aim[0]}, ${aim[1]})`);
      await run(page, "__scrim.debugStep(0.5)");
    };
    await setUp();
    await warmUp(page);
    await countEvents(page, ["shot", "bullet", "impact"]);
    await frameAt(page, snap, "before", null);
    await fireShots(page, 1);
    await frameAt(page, snap, "first-flash", null);
    await fireShots(page, 5);
    await hold(page, 2 / 64, { buttons: FIRE });
    await frameAt(page, snap, "tracers", null);
    await fireShots(page, 10);
    await frameAt(page, snap, "mid-burst", null);
    await stepUntil(page, `__scrim.carried(0).mag === 0`, 4, { buttons: FIRE });
    await frameAt(page, snap, "last-round", null);
    await hold(page, 0.6);
    await frameAt(page, snap, "after", null);
    await frameAt(page, snap, "wall-close", [37.4, 14.2, 5]);
    await frameAt(page, snap, "brass-close", [28.3, 19.6, 3.5]);
    await expectCounts(page, { shot: 30, bullet: 30, impact: 25 }, "burst");
    // The clip: the same burst in real time, the camera following.
    await setUp();
    await run(page, "__scrim.camera(null)");
    await play(page, 5.2, `g.forced = t > 0.6 && __scrim.carried(0).mag > 0 ? { buttons: ${FIRE} } : null;`);
  },

  /** §8.2: an HE off two walls into the grenade yard's corner; the fireball, the shockwave, the dust ring, debris. */
  async "sig-bank"(page, snap) {
    const [me] = await stage(page, { time: "golden" });
    const view: [number, number, number] = [53.5, 38.5, 10];
    await put(page, me!, 48.5, 36.5, 0);
    await grenadeInHand(page, "he");
    await run(page, "__scrim.debugStep(0.3)");
    await warmUp(page);
    const target = (await findThrow(page, [53.3, 37.3, 55, 39], [50, 34.5, 62, 42], 3)) ?? (await findThrow(page, [53.3, 37.3, 55, 39], [50, 34.5, 62, 42], 2));
    console.log(`[sig] bank shot aimed at ${js(target)}`);
    if (!target) return fail("no throw banks into the corner");
    await run(page, `__scrim.setAim(${target.x}, ${target.y})`);
    await countEvents(page, ["throw", "bounce", "explode"]);
    await hold(page, 0.35, { buttons: FIRE });
    await frameAt(page, snap, "arc", view);
    await stepUntil(page, "__scrim.game.sim.state.entities.some((e) => e.kind === 'projectile')", 0.5);
    await arm(page, "carbine");
    for (let i = 1; i <= 4; i++) {
      const n = (await run(page, "window.__sig.bounce")) as number;
      const t = await stepUntil(page, `window.__sig.bounce > ${n} || window.__sig.explode > 0`, 1.6);
      if (((await run(page, "window.__sig.explode")) as number) > 0) break;
      await hold(page, 2 / 64);
      await frameAt(page, snap, `bounce-${i}`, view);
      if (t >= 1.6) break;
    }
    await stepUntil(page, "window.__sig.explode > 0", 3);
    await frameAt(page, snap, "boom", view);
    for (const [dt, label] of [[3 / 64, "fireball"], [0.1, "shockwave"], [0.2, "dust-ring"], [0.5, "debris-and-smoke"], [2.4, "aftermath"]] as const) {
      await hold(page, dt);
      await frameAt(page, snap, label, view);
    }
    await expectCounts(page, { throw: 1, bounce: 2, explode: 1 }, "bank shot");
    // The clip: the throw and the blast in real time, the camera over the corner.
    await put(page, me!, 48.5, 36.5, 0);
    await grenadeInHand(page, "he");
    await run(page, `__scrim.setAim(${target.x}, ${target.y})`);
    await run(page, "__scrim.debugStep(0.4)");
    await run(page, `__scrim.camera(${js({ x: view[0], y: view[1], viewHeight: view[2] })})`);
    await play(page, 6, `g.forced = t < 0.5 ? null : t < 0.85 ? { buttons: ${FIRE} } : t < 1.1 ? null : { slot: 0 };`);
    await run(page, "__scrim.camera(null)");
  },

  /** §8.3: from the blazing sand under the awnings into the lantern-lit arcade: the eye adjusts, dust drifts in the light. */
  async "sig-shade"(page, snap) {
    const [me] = await stage(page, { time: "golden" });
    const x = 30;
    const setUp = async () => {
      await put(page, me!, x, 15.5, -Math.PI / 2);
      await run(page, `__scrim.setAim(${x}, 3.5)`);
      await run(page, "__scrim.debugStep(0.8)");
    };
    await setUp();
    await warmUp(page);
    const exposure = async () => (await run(page, "__scrim.game.post.exposure")) as number;
    await frameAt(page, snap, "on-the-sand", null);
    const outside = await exposure();
    const walkTo = async (y: number) => {
      await stepUntil(page, `${ME}.y <= ${y}`, 6, { moveX: 0, moveY: -1, buttons: WALK });
    };
    await walkTo(11.2);
    await frameAt(page, snap, "at-the-awnings", null);
    await walkTo(8.4);
    await frameAt(page, snap, "under-the-roof", null);
    const entering = await exposure();
    await walkTo(7.2);
    await hold(page, 1.6);
    await frameAt(page, snap, "eyes-adjusted", null);
    const inside = await exposure();
    console.log(`[sig] exposure outside ${outside.toFixed(2)}, stepping in ${entering.toFixed(2)}, adjusted ${inside.toFixed(2)}`);
    if (!(inside > outside * 1.1)) fail("the eye does not open up in the shade");
    // Looking back out through the arch: the light and the dust in it.
    await run(page, `__scrim.setAim(${x - 1}, 16)`);
    await hold(page, 0.8);
    await frameAt(page, snap, "looking-back-out", null);
    await frameAt(page, snap, "dust-in-the-arch", [x, 9.6, 5]);
    // The clip: the walk in real time.
    await setUp();
    await run(page, "__scrim.camera(null)");
    await play(page, 7, `g.forced = t > 0.5 && me.y > 7.2 ? { moveX: 0, moveY: -1, buttons: ${WALK} } : null;
      if (t > 5.2) __scrim.setAim(${x - 1}, 16);`);
    await run(page, `__scrim.setAim(null)`);
  },

  /** §8.4: night in the tunnel: flashlight cones sweep it, one shot lights it for a frame; then a firefight. */
  async "sig-night"(page, snap) {
    const ids = await stage(page, { time: "night", ai: false, keepBots: 1 });
    const me = ids[0]!;
    const viper = ids[1]!;
    const cobra = await recruit(page, 1, "Cobra", "carbine");
    const hawk = await recruit(page, 0, "Hawk", "scattergun");
    const wide: [number, number, number] = [29.8, 30.5, 15];
    const tunnel: [number, number, number, number] = [0, 0.4, 1, 0.6];
    // The enemies deep in the tunnel sweep their lights (puppets: the command is their aim); the player and a
    // teammate hold its west end.
    const sweep = `(() => { const g = __scrim.game; const at = (id, base, k) => g.puppets.set(id, { aimAngle: base + Math.sin(t * 1.1 + k) * 0.75 });
      at(${viper}, Math.PI, 0); at(${cobra}, Math.PI, 2.2); at(${hawk}, 0.1, 4.1); })()`;
    const setUp = async () => {
      await put(page, me, 20.5, 30.4, 0);
      await put(page, hawk, 19.3, 29.6, 0.1, "scattergun");
      await put(page, viper, 33.5, 29.6, Math.PI);
      await put(page, cobra, 41.5, 30.9, Math.PI);
      await run(page, `__scrim.setAim(32, 30.5)`);
      // AI off for a moment: the bots switch their flashlights on for the night (sim rule), then stand as puppets.
      await run(page, `(() => { const g = __scrim.game; g.settings.botsAi = false; g.applySettings(); })()`);
      await run(page, "__scrim.debugStep(0.3)");
      await run(page, `(() => { const t = 0; ${sweep}; const g = __scrim.game; g.settings.botsAi = true; g.applySettings(); })()`);
      await run(page, "__scrim.debugStep(0.2)");
    };
    await setUp();
    await warmUp(page);
    const lights = (await run(page, `__scrim.game.sim.state.soldiers.filter((s) => s.isBot).map((s) => s.name + ":" + s.flashlight).join(" ")`)) as string;
    console.log(`[sig] bots' flashlights at night: ${lights}`);
    if (lights.includes("false")) fail(`a bot's flashlight is off at night: ${lights}`);
    // F toggles the player's flashlight (the real key, through the command sampler).
    const lamp = async () => (await run(page, `${ME}.flashlight`)) as boolean;
    const states: boolean[] = [await lamp()];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("KeyF");
      await run(page, "__scrim.debugStep(0.1)");
      states.push(await lamp());
    }
    console.log(`[sig] F: ${states.join(" → ")}`);
    if (!(states[1] !== states[0] && states[2] !== states[1] && states[3] !== states[2])) fail("F does not toggle the flashlight");
    if (!states[3]) {
      await page.keyboard.press("KeyF");
      await run(page, "__scrim.debugStep(0.1)");
    }
    for (const [t, label] of [[0, "cones"], [1.3, "cones-swept"], [2.6, "cones-swept-back"]] as const) {
      await run(page, `(() => { const t = ${t}; ${sweep} })()`);
      await hold(page, 0.12);
      await frameAt(page, snap, label, wide);
    }
    await frameAt(page, snap, "tunnel-play", null);
    // One shot lights the whole tunnel for a frame.
    await run(page, `__scrim.camera(${js({ x: wide[0], y: wide[1], viewHeight: wide[2] })})`);
    const dark = await brightness(page, tunnel);
    await countEvents(page, ["shot", "hit", "death"]);
    await fireShots(page, 1);
    const lit = await brightness(page, tunnel);
    await snap("one-shot-lights-the-tunnel");
    await hold(page, 0.35);
    const after = await brightness(page, tunnel);
    await snap("dark-again");
    console.log(`[sig] tunnel brightness: dark ${dark.toFixed(1)}, the shot's frame ${lit.toFixed(1)}, after ${after.toFixed(1)}`);
    if (!(lit > dark * 1.2)) fail("the shot does not light the tunnel");
    // The firefight: the bots think and shoot; the player (god mode) fires back at whoever it sees.
    await run(page, `(() => { const g = __scrim.game; g.puppets.clear(); Object.assign(g.settings, { botsAi: true, godMode: true }); g.applySettings(); })()`);
    const engage = `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId);
      const foes = g.sim.state.soldiers.filter((s) => s.alive && s.team !== me.team && g.visibility.canSeeSoldier(s.x, s.y));
      foes.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
      if (foes[0]) __scrim.setAim(foes[0].x, foes[0].y); return !!foes[0]; })()`;
    for (let i = 0; i < 6; i++) {
      const seen = (await run(page, engage)) as boolean;
      const n = (await run(page, "window.__sig.shot")) as number;
      await stepUntil(page, `window.__sig.shot > ${n + 2}`, 1.2, seen ? { buttons: FIRE } : null);
      await frameAt(page, snap, `firefight-${i}`, wide);
    }
    await expectCounts(page, { shot: 8 }, "night firefight");
    // The clip: the sweep, the shot, then the firefight, in real time.
    await run(page, "__scrim.restart()");
    await run(page, `(() => { const g = __scrim.game; g.settings.godMode = true; g.applySettings(); })()`);
    await setUp();
    await run(page, `__scrim.camera(${js({ x: wide[0], y: wide[1], viewHeight: wide[2] })})`);
    await play(
      page,
      11,
      `if (t < 4.5) { ${sweep}; } g.forced = t > 3.4 && t < 3.45 ? { buttons: ${FIRE} } : null;
       if (t > 4.5 && g.puppets.size > 0) g.puppets.clear();
       if (t > 4.5) { ${engage}; g.forced = { buttons: ${FIRE} }; }`,
    );
    await run(page, "__scrim.camera(null); __scrim.game.puppets.clear()");
  },

  /** §8.5: at 0.25×, close up: the player strafes, stops, turns and fires — feet plant, hips and shoulders twist, recoil rolls through the arms. */
  async "sig-body"(page, snap) {
    const [me] = await stage(page, { time: "golden" });
    const start: [number, number] = [19.5, 19.5];
    const setUp = async () => {
      await put(page, me!, start[0], start[1], -Math.PI / 2);
      await run(page, `__scrim.setAim(${start[0]}, 12)`);
      await run(page, "__scrim.slowMotion(0.25)");
      await run(page, "__scrim.debugStep(0.6)");
    };
    await setUp();
    await warmUp(page);
    await countEvents(page, ["shot", "step"]);
    // Sim seconds per phase: strafe east, stop, turn to the east, fire.
    const phases: [string, number, Record<string, number>][] = [
      ["strafe", 0.6, { moveX: 1, moveY: 0 }],
      ["stop", 0.3, {}],
      ["turn", 0.4, {}],
      ["fire", 0.45, { buttons: FIRE }],
    ];
    let k = 0;
    for (const [label, seconds, cmd] of phases) {
      const frames = Math.round(seconds / 0.075);
      for (let i = 0; i < frames; i++) {
        if (label === "turn") {
          const a = -Math.PI / 2 + ((i + 1) / frames) * (Math.PI / 2);
          await run(page, `(() => { const s = ${ME}; __scrim.setAim(s.x + Math.cos(${a}) * 9, s.y + Math.sin(${a}) * 9); })()`);
        }
        await run(page, `__scrim.debugStep(${0.075 / 0.25}, 60, ${js(cmd)})`);
        const s = (await run(page, "__scrim.soldier()")) as { x: number; y: number };
        await frameAt(page, snap, `${String(k++).padStart(2, "0")}-${label}`, [s.x + 0.2, s.y, 3.4]);
      }
    }
    await expectCounts(page, { shot: 3, step: 1 }, "the body");
    // The clip at 0.25× (the same beats, a little longer), the camera close over the player.
    await setUp();
    await play(
      page,
      9.5,
      `const sim = t * 0.25; const s = me; g.camera.override = { x: s.x + 0.2, y: s.y, viewHeight: 3.6 };
       if (sim < 0.7) g.forced = { moveX: 1, moveY: 0 };
       else if (sim < 1.0) g.forced = null;
       else if (sim < 1.45) { const a = -Math.PI / 2 + Math.min(1, (sim - 1.0) / 0.4) * (Math.PI / 2); __scrim.setAim(s.x + Math.cos(a) * 9, s.y + Math.sin(a) * 9); }
       else g.forced = sim < 1.95 ? { buttons: ${FIRE} } : null;`,
    );
    await run(page, "__scrim.camera(null); __scrim.slowMotion(1)");
  },
};
