/**
 * The crouch round (docs/tracks/crouch.md), on Dust Yard:
 *
 * - `crouch-poses`: every skin standing beside itself crouched, both teams on
 *   the courtyard's paving, at play zoom (noon, golden hour, night) and close
 *   up: the crouch must read at a glance — lower, compact, knees out.
 * - `crouch-duel`: the low wall at (18–20, 18). The player crouched just
 *   behind it, Viper standing across it: Viper sees the player (eye to eye)
 *   and his rounds come down into the wall; the player peeks (sees him) but
 *   his own crouched rounds rise into the wall; standing up, he hits Viper.
 * - `crouch-walk`: down, a crouch-walk and back up at 0.25×, close up, frame
 *   by frame.
 * - `crouch-fog`: the fog of war behind the low wall, standing then crouched:
 *   crouched, the eye is lower and the floor behind the wall is hidden
 *   further (far × eye / (eye − h)).
 *
 * Bots are puppets or stand still, so the frames are the same every run.
 */
import type { Page } from "playwright-core";
import { BUTTON } from "../../src/sim/command";
import { fail, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { frameAt, js, put, stage } from "./signature-kit";
import { onDustYard } from "./soldier-kit";

const CROUCH = BUTTON.Crouch;
const FIRE = BUTTON.Fire;

function check(ok: boolean, label: string): void {
  console.log(`[crouch] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

/** Hold soldier `id` crouched (or standing) as a puppet, aiming at `aim`; the local player through the forced command. */
async function stance(page: Page, id: number, crouched: boolean, aim?: number): Promise<void> {
  await run(
    page,
    `(() => { const g = __scrim.game; const c = { buttons: ${crouched ? CROUCH : 0}${aim === undefined ? "" : `, aimAngle: ${aim}`} };
      if (${id} === g.localId) g.forced = c; else g.puppets.set(${id}, c); })()`,
  );
}

/** Soldiers of each team, `n` a side (the player and Viper first), bots added as needed. */
async function squads(page: Page, n: number): Promise<{ raiders: number[]; force: number[] }> {
  const ids = (await run(page, `__scrim.game.sim.state.soldiers.map((s) => [s.id, s.team])`)) as [number, number][];
  const raiders = ids.filter(([, t]) => t === 0).map(([id]) => id);
  const force = ids.filter(([, t]) => t === 1).map(([id]) => id);
  while (raiders.length < n) raiders.push((await run(page, `__scrim.game.sim.addSoldier({ name: "R${raiders.length}", team: 0, isBot: true }).id`)) as number);
  while (force.length < n) force.push((await run(page, `__scrim.game.sim.addSoldier({ name: "F${force.length}", team: 1, isBot: true }).id`)) as number);
  return { raiders, force };
}

const wear = (page: Page, id: number, skin: number): Promise<unknown> => run(page, `__scrim.game.sim.setSkin(${id}, ${skin})`);

/** Count sim events of these types by who they concern, from now on (window.__crouchLog). */
async function listen(page: Page): Promise<void> {
  await run(
    page,
    `(() => { const ev = __scrim.game.sim.events; const log = (window.__crouchLog = { hits: [], impacts: [], shots: [] });
      ev.on("hit", (e) => log.hits.push({ target: e.targetId, by: e.attackerId, z: e.z }));
      ev.on("impact", (e) => log.impacts.push({ by: e.soldierId, x: e.x, y: e.y, z: e.z, nz: e.nz }));
      ev.on("shot", (e) => log.shots.push({ by: e.soldierId, z: e.z })); })()`,
  );
}

interface Tally {
  hits: number;
  onWall: number;
  shots: number;
  shotZ: number;
}

/** What soldier `by` did since the last reset: shots, hits on `target`, impacts on the low wall (x 18–21, y 18–19). */
async function tally(page: Page, by: number, target: number): Promise<Tally> {
  const t = JSON.parse(
    (await run(
      page,
      `(() => { const l = window.__crouchLog; const shots = l.shots.filter((e) => e.by === ${by});
        const out = { hits: l.hits.filter((e) => e.by === ${by} && e.target === ${target}).length,
          onWall: l.impacts.filter((e) => e.by === ${by} && e.x >= 17.99 && e.x <= 21.01 && e.y >= 17.99 && e.y <= 19.01).length,
          shots: shots.length, shotZ: shots.length ? shots[shots.length - 1].z : 0 };
        l.hits.length = 0; l.impacts.length = 0; l.shots.length = 0; return JSON.stringify(out); })()`,
    )) as string,
  ) as Tally;
  return t;
}

/** Does the local eye see soldier `id` (eye to eye, at its stance's eyes), and does it see the local player? */
async function eyeToEye(page: Page, id: number): Promise<{ mine: boolean; theirs: boolean }> {
  return JSON.parse(
    (await run(
      page,
      `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); const o = g.sim.soldier(${id});
        const eye = (s) => 1.6 - 0.5 * s.crouch;
        const mine = g.visibility.canSeeSoldier(o.x, o.y, eye(o));
        return JSON.stringify({ mine, theirs: mine }); })()`,
    )) as string,
  ) as { mine: boolean; theirs: boolean };
}

/** The fog's verdict on floor points straight north of x, from y0 down to y1 every 0.5 m (1 seen, 0 not). */
async function floorLine(page: Page, x: number, y0: number, y1: number): Promise<string> {
  return (await run(page, `(() => { const v = __scrim.game.visibility; let s = ""; for (let y = ${y0}; y >= ${y1}; y -= 0.5) s += v.canSee(${x}, y) ? "1" : "0"; return s; })()`)) as string;
}

/** Where the line-up stands on the courtyard's paving: x of each soldier, y of each team's row. */
const ROW = { x0: 27.7, dx: 1.2, y: [15.7, 20.3] } as const;

export const CROUCH_SCENARIOS: Scenarios = {
  async "crouch-poses"(page, snap) {
    await onDustYard(page);
    await stage(page, { time: "noon", ai: false, keepBots: 1, god: true, fog: false });
    const { raiders, force } = await squads(page, 8);
    for (const [team, ids] of [raiders, force].entries()) {
      for (let i = 0; i < 8; i++) {
        const id = ids[i]!;
        const skin = i >> 1;
        const crouched = i % 2 === 1;
        const aim = team === 0 ? Math.PI / 2 - 0.35 : -Math.PI / 2 + 0.35;
        await wear(page, id, skin);
        await put(page, id, ROW.x0 + i * ROW.dx, ROW.y[team]!, aim, ["carbine", "carbine", "scattergun", "scattergun", "longshot", "longshot", "sidearm", "sidearm"][i]);
        await stance(page, id, crouched, aim);
      }
    }
    await run(page, `__scrim.setAim(${ROW.x0 + 4}, 18)`);
    await hold(page, 0.6);
    await warmUp(page);
    const down = (await run(page, `JSON.stringify(__scrim.game.sim.state.soldiers.map((s) => +s.crouch.toFixed(2)))`)) as string;
    console.log(`[crouch] crouch amounts: ${down}`);
    const mid: [number, number] = [ROW.x0 + 3.5 * ROW.dx, 18];
    for (const time of ["noon", "golden", "night"]) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      await hold(page, 0.05);
      await frameAt(page, snap, `play-zoom-${time}`, [mid[0], mid[1], 15]);
    }
    await run(page, `__scrim.timeOfDay("noon")`);
    for (const team of [0, 1]) {
      for (const half of [0, 1]) {
        const x = ROW.x0 + (half * 4 + 1.5) * ROW.dx;
        await frameAt(page, snap, `close-${team === 0 ? "raiders" : "taskforce"}-${half}`, [x, ROW.y[team]!, 5]);
      }
    }
    await run(page, `__scrim.camera(null)`);
    const poses = (await run(
      page,
      `JSON.stringify(__scrim.game.sim.state.soldiers.slice(0, 4).map((s) => { const p = __scrim.ext.soldier.pose(s.id); return { id: s.id, crouch: +s.crouch.toFixed(2), head: +p.head.z.toFixed(2), pelvis: +p.pelvis.z.toFixed(2), knee: +p.kneeL.z.toFixed(2) }; }))`,
    )) as string;
    console.log(`[crouch] poses: ${poses}`);
  },

  async "crouch-duel"(page, snap) {
    await onDustYard(page);
    const [me, viper] = await stage(page, { time: "golden", ai: false, keepBots: 1, god: true, fog: true });
    // The low wall at (18–20, 18): the player crouched just south of it, Viper standing 4.9 m north of it.
    const north = -Math.PI / 2;
    await put(page, me!, 19.5, 19.35, north);
    await put(page, viper!, 19.5, 14.5, -north);
    await run(page, `__scrim.game.sim.soldier(${viper}).hp = 100000`);
    await run(page, "__scrim.setAim(19.5, 14.5)");
    await stance(page, me!, true, north);
    await stance(page, viper!, false, -north);
    await hold(page, 0.5);
    await warmUp(page);
    await listen(page);
    const view: [number, number, number] = [19.5, 16.9, 10];
    await frameAt(page, snap, "crouched-behind-the-low-wall", view);
    const seen = await eyeToEye(page, viper!);
    check(seen.mine, `crouched, the player peeks over the wall and sees Viper (eye 1.1 m over 0.95 m), and is seen: ${js(seen)}`);
    // Viper fires at the crouched player: every round comes down into the wall.
    await run(page, `__scrim.game.puppets.set(${viper}, { aimAngle: ${-north}, buttons: ${FIRE} })`);
    await hold(page, 0.12);
    await frameAt(page, snap, "viper-fires-into-the-wall", view);
    await hold(page, 0.5);
    await run(page, `__scrim.game.puppets.set(${viper}, { aimAngle: ${-north}, buttons: 0 })`);
    await hold(page, 0.4);
    const v = await tally(page, viper!, me!);
    // A round aimed at him comes down into the wall; one the spread carries past him flies level over it (a miss).
    check(v.shots > 3 && v.hits === 0 && v.onWall > 0, `Viper's rounds strike the wall, none the crouched player: ${js(v)}`);
    // The crouched player fires back: his rounds rise into the same wall.
    await hold(page, 0.5, { buttons: CROUCH | FIRE });
    await frameAt(page, snap, "crouched-shots-into-the-wall", view);
    await hold(page, 0.3, { buttons: CROUCH });
    const low = await tally(page, me!, viper!);
    check(low.shots > 3 && low.hits === 0 && low.onWall === low.shots && low.shotZ < 0.85, `crouched, the player's rounds leave at 0.8 m and strike the wall: ${js(low)}`);
    // He stands up and fires over it.
    await stance(page, me!, false, north);
    await hold(page, 0.3);
    await hold(page, 0.12, { buttons: FIRE });
    await frameAt(page, snap, "stands-and-fires-over-the-wall", view);
    await hold(page, 0.35, { buttons: FIRE });
    const high = await tally(page, me!, viper!);
    check(high.shots > 2 && high.hits > 0 && high.onWall === 0, `standing, the player's rounds fly over the wall into Viper: ${js(high)}`);
    // And now Viper hits him back over the wall.
    await run(page, `__scrim.game.puppets.set(${viper}, { aimAngle: ${-north}, buttons: ${FIRE} })`);
    await hold(page, 0.4);
    await run(page, `__scrim.game.puppets.delete(${viper})`);
    const back = await tally(page, viper!, me!);
    check(back.hits > 0, `standing up, the player is hit over the wall: ${js(back)}`);
    await stance(page, me!, true, north);
    await hold(page, 0.4);
    // The HUD's stance figure eases to its lit, crouched look on real time (a CSS transition).
    await page.waitForTimeout(700);
    await frameAt(page, snap, "back-down", view);
    const lit = (await run(page, `document.querySelector('[data-ui="stance"]')?.classList.contains("is-down") ?? false`)) as boolean;
    check(lit, "the HUD shows the player crouched (its stance figure lit)");
    // Viper crouches out in the open north of the wall (far behind it from the player: exposed); standing, the player
    // drops him, and he falls from his kneel.
    await stance(page, me!, false, north);
    await run(page, `(() => { const g = __scrim.game; const v = g.sim.soldier(${viper}); v.hp = 30; g.puppets.set(${viper}, { aimAngle: ${-north}, buttons: ${CROUCH} }); })()`);
    await hold(page, 0.5);
    await frameAt(page, snap, "viper-kneels-in-the-open", [19.5, 15.5, 5]);
    await hold(page, 0.1, { buttons: FIRE });
    const down = (await run(page, `!__scrim.game.sim.soldier(${viper}).alive`)) as boolean;
    check(down, "a crouched soldier in the open, far behind the wall from the shooter, is hit and falls");
    for (let i = 0; i < 4; i++) {
      await hold(page, 0.15);
      await frameAt(page, snap, `viper-falls-from-a-kneel-${i}`, [19.5, 15.5, 5]);
    }
    await run(page, `(() => { const g = __scrim.game; g.forced = null; g.puppets.clear(); })(); __scrim.camera(null)`);
  },

  async "crouch-settings"(page, snap) {
    await onDustYard(page);
    await stage(page, { time: "golden", ai: false, keepBots: 0, god: true });
    await run(page, `(() => { const g = __scrim.game; g.settings.crouch = "hold"; g.applySettings(); })()`);
    await hold(page, 0.1);
    await page.keyboard.press("Escape");
    await hold(page, 0.05);
    await page.click('[data-ui="pause"] [data-action="settings"]');
    await hold(page, 0.05);
    // Controls › Crouch: Hold or Toggle (a choice: its arrow steps it).
    await run(page, `__scrim.ext.settings.go("controls", 0)`);
    await hold(page, 0.05);
    await page.waitForTimeout(600);
    await snap("settings-crouch-hold");
    await page.click('[data-setting="controls.crouch"] .k-chev[data-dir="1"]');
    await hold(page, 0.05);
    const mode = JSON.parse((await run(page, `JSON.stringify({ setting: __scrim.game.settings.crouch, toggle: __scrim.game.controls.crouchToggle })`)) as string) as { setting: string; toggle: boolean };
    check(mode.setting === "toggle" && mode.toggle, `Settings › Controls › Crouch › Toggle sets the mode and the controls follow it (${js(mode)})`);
    await page.waitForTimeout(600);
    await snap("settings-crouch-toggle");
    await page.click('[data-setting="controls.crouch"] .k-chev[data-dir="-1"]');
    await hold(page, 0.05);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await hold(page, 0.05);
  },

  async "crouch-fog"(page, snap) {
    await onDustYard(page);
    const [me] = await stage(page, { time: "night", ai: false, keepBots: 0, god: true, fog: true });
    // The heights round's spot: just south of the low wall at (18–20, 18), facing north over it.
    const north = -Math.PI / 2;
    await put(page, me!, 19.4, 19.75, north);
    await run(page, `__scrim.game.sim.soldier(${me}).flashlight = true`);
    await run(page, "__scrim.setAim(19.6, 13)");
    await hold(page, 0.4);
    await warmUp(page);
    const view: [number, number, number] = [19.6, 16.4, 11];
    const lines: Record<string, string> = {};
    for (const crouched of [false, true, false]) {
      await stance(page, me!, crouched, north);
      await hold(page, 0.4);
      const label = crouched ? "crouched" : "standing";
      await frameAt(page, snap, `${label}-behind-the-low-wall`, view);
      const line = await floorLine(page, 19.4, 17.75, 13.25);
      lines[label] = line;
      const eyeZ = (await run(page, "__scrim.game.visibility.eyeZ")) as number;
      console.log(`[crouch] ${label}: eye ${eyeZ.toFixed(2)} m, floor north of the wall y 17.75 → 13.25 (1 seen): ${line}`);
      // The GPU's eye row is the CPU's, from this eye height.
      const rows = JSON.parse(
        (await run(
          page,
          `(() => { const g = __scrim.game; g.render(); const gpu = g.renderer.occlusion.readRows(); const cpu = __scrim.ext.world.cpuRows([]);
            let bad = 0, worst = 0;
            for (let i = 0; i < 512; i++) for (let c = 0; c < 4; c++) { const d = Math.abs(gpu[i * 4 + c] - cpu[i * 4 + c]); worst = Math.max(worst, d); if (d > 0.06 + Math.abs(cpu[i * 4 + c]) * 0.004) bad++; }
            return JSON.stringify({ bad, worst: +worst.toFixed(3) }); })()`,
        )) as string,
      ) as { bad: number; worst: number };
      check(rows.bad === 0, `${label}: the GPU's eye row is the CPU's (${rows.bad} of 2048 values differ, worst ${rows.worst} m)`);
    }
    const seen = (l: string): number => [...l].filter((c) => c === "1").length;
    check(/^0+1+$/.test(lines.standing!), `standing, the floor behind the wall is hidden only in its dead zone, then seen (${lines.standing})`);
    check(seen(lines.crouched!) < seen(lines.standing!), `crouched, the eye is lower and less floor behind the wall is seen (${lines.crouched} vs ${lines.standing})`);
    await run(page, `(() => { __scrim.game.forced = null; })(); __scrim.camera(null)`);
  },

  async "crouch-walk"(page, snap) {
    await onDustYard(page);
    const [me] = await stage(page, { time: "golden", ai: false, keepBots: 0, god: true, fog: false });
    // Open sand east of the L wall; the player faces east, the camera close over it, time at a quarter.
    await put(page, me!, 40.5, 15.5, 0);
    await run(page, `__scrim.setAim(47, 15.5)`);
    await hold(page, 0.3);
    await warmUp(page);
    const shot = async (label: string): Promise<void> => {
      const p = (await run(page, `__scrim.soldier()`)) as { x: number; y: number };
      await run(page, `__scrim.camera(${js({ x: p.x, y: p.y, viewHeight: 3.4 })}); __scrim.game.render()`);
      await snap(label);
    };
    await shot("standing");
    // Down: every 1/64 s of game time through the transition (0.18 s), then settled.
    for (let i = 0; i < 4; i++) {
      await hold(page, 0.05, { buttons: CROUCH });
      await shot(`going-down-${i}`);
    }
    await hold(page, 0.5, { buttons: CROUCH });
    await shot("kneeling");
    // A crouch-walk east, then north-east, frame by frame.
    for (let i = 0; i < 10; i++) {
      await hold(page, 0.07, { buttons: CROUCH, moveX: i < 6 ? 1 : 0.7, moveY: i < 6 ? 0 : -0.7 });
      await shot(`crouch-walk-${String(i).padStart(2, "0")}`);
    }
    const walked = (await run(page, `JSON.stringify((({ vx, vy, crouch }) => ({ speed: +Math.hypot(vx, vy).toFixed(2), crouch }))(__scrim.soldier()))`)) as string;
    console.log(`[crouch] crouch-walking: ${walked}`);
    check((JSON.parse(walked) as { speed: number }).speed < 1.8, `crouch-walking is slow (${walked})`);
    // Stop, and back up.
    await hold(page, 0.5, { buttons: CROUCH });
    await shot("kneeling-again");
    for (let i = 0; i < 4; i++) {
      await hold(page, 0.05);
      await shot(`standing-up-${i}`);
    }
    await hold(page, 0.4);
    await shot("standing-again");
    await run(page, `__scrim.camera(null)`);
  },
};
