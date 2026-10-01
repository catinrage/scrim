/**
 * The heights round, client half (lead; docs/tracks/heights.md): everything
 * the player sees follows the one 2.5D line rule. Each scenario reproduces
 * one of the user's reports on Dust Yard (the default page).
 *
 * - `heights-wall` (fog-blocked-by-low-wall-3): night, flashlights on, the
 *   player south of the low wall at (18–21, 18) and Viper about 2 m behind
 *   its far side. The fog of war hides the floor behind the wall only in its
 *   geometric dead zone (from the eye at 1.6 m) and shows it beyond; Viper,
 *   who sees the player eye to eye over the wall, is drawn (and his name tag
 *   and radar blip shown), and so are his muzzle flashes and tracers when he
 *   fires over it. The radar lights the same area as the fog.
 * - `heights-crate` (low-block-1, low-block-flashlight-2): golden hour and
 *   night, the player's flashlight on, flush against the north side of the
 *   crate pair at (15–17, 12) aiming south-east over it, then stepping back
 *   a little at a time: the crate's shadow in the cone stays where the
 *   geometry puts it (it used to vanish while the light was over the
 *   crate's own tile and come back a step later). Then on the courtyard's
 *   sunlit sand the player's own long shadow falls along the cone: it takes
 *   the sun's light, not the flashlight's. Last, flush against the
 *   wall-height crate stack at (15, 13) facing it: the barrel pokes into it,
 *   but its light does not shine through to the crates behind.
 *
 * Bots are puppets or stand still, so the frames are the same every run.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { FIRE, hold, warmUp } from "./effects-kit";
import { brightness, frameAt, js, put, stage } from "./signature-kit";

function check(ok: boolean, label: string): void {
  console.log(`[heights] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

/** What the player's systems say about soldier `id`: seen (the soldier rule), drawn, name tag. */
async function seenState(page: Page, id: number): Promise<{ seen: boolean; hidden: number; drawn: number }> {
  return JSON.parse(
    (await run(
      page,
      `(() => { const g = __scrim.game; const v = g.visibility; const s = g.sim.soldier(${id});
        const seen = v.canSeeSoldier ? v.canSeeSoldier(s.x, s.y) : v.canSee(s.x, s.y);
        g.render(); const st = __scrim.ext.soldier.stats();
        return JSON.stringify({ seen, hidden: st.hidden, drawn: st.drawn }); })()`,
    )) as string,
  ) as { seen: boolean; hidden: number; drawn: number };
}

/** The fog's verdict on floor points north of the wall, straight up from the eye (x), every 0.5 m (1 seen, 0 not). */
async function floorLine(page: Page, x: number, y0: number, y1: number): Promise<string> {
  return (await run(
    page,
    `(() => { const v = __scrim.game.visibility; let s = ""; for (let y = ${y0}; y >= ${y1}; y -= 0.5) s += v.canSee(${x}, y) ? "1" : "0"; return s; })()`,
  )) as string;
}

/** Normalised screen rectangle (y down) round the world point (x, y) at the floor, ± r metres. */
const rectAt = (page: Page, x: number, y: number, r: number): Promise<[number, number, number, number]> =>
  run(
    page,
    `(() => { const g = __scrim.game; const a = g.aspect(); const p = g.camera.worldToScreen(${x - r}, ${y - r}, a); const q = g.camera.worldToScreen(${x + r}, ${y + r}, a);
      return [Math.min(p.x, q.x), Math.min(p.y, q.y), Math.max(p.x, q.x), Math.max(p.y, q.y)]; })()`,
  ) as Promise<[number, number, number, number]>;

export const HEIGHTS_SCENARIOS: Scenarios = {
  async "heights-wall"(page, snap) {
    const [me, viper] = await stage(page, { time: "night", keepBots: 1, ai: false, god: true });
    // The player just south of the low wall (18–21, 18–19), facing north-east; Viper behind it, facing the player.
    await put(page, me!, 19.4, 19.75, Math.atan2(15.9 - 19.75, 20.6 - 19.4));
    await put(page, viper!, 20.6, 15.9, Math.atan2(19.75 - 15.9, 19.4 - 20.6));
    for (const id of [me, viper]) await run(page, `__scrim.game.sim.soldier(${id}).flashlight = true`);
    await run(page, "__scrim.setAim(20.6, 15.9)");
    await hold(page, 0.4);
    await warmUp(page);
    const view: [number, number, number] = [20.2, 17.2, 11];
    await frameAt(page, snap, "night-across-the-low-wall", view);
    console.log(`[heights] Viper: ${await run(page, `JSON.stringify((({ alive, x, y, flashlight, hp }) => ({ alive, x, y, flashlight, hp }))(__scrim.game.sim.soldier(${viper})))`)}`);
    // The GPU's eye row, low runs and all, is the CPU reference's texel for texel.
    const rows = JSON.parse(
      (await run(
        page,
        `(() => { const g = __scrim.game; g.render(); const gpu = g.renderer.occlusion.readRows(); const cpu = __scrim.ext.world.cpuRows([]);
          let bad = 0, worst = 0, runs = 0;
          for (let i = 0; i < 512; i++) { if (cpu[i * 4 + 3] > 0) runs++; for (let c = 0; c < 4; c++) { const d = Math.abs(gpu[i * 4 + c] - cpu[i * 4 + c]); worst = Math.max(worst, d); if (d > 0.06 + Math.abs(cpu[i * 4 + c]) * 0.004) bad++; } }
          return JSON.stringify({ bad, worst: +worst.toFixed(3), runs }); })()`,
      )) as string,
    ) as { bad: number; worst: number; runs: number };
    check(rows.bad === 0 && rows.runs > 20, `the GPU's eye row is the CPU's: ${rows.bad} of 2048 values differ (worst ${rows.worst} m), ${rows.runs} texels look over a low run`);
    const s = await seenState(page, viper!);
    check(s.seen, `Viper, who sees the player eye to eye over the wall, is seen (drawn ${s.drawn}, hidden ${s.hidden})`);
    // Straight north of the eye: the wall (y 18–19), its dead zone (to 19.75 - 1.75 × 1.6 / 0.65 ≈ 15.4), then seen
    // again up to the wall at (19, 10–12).
    const line = await floorLine(page, 19.4, 17.75, 13.25);
    console.log(`[heights] floor north of the wall, y 17.75 → 13.25 every 0.5 m (1 seen): ${line}`);
    check(/^0+1+$/.test(line), `the floor behind the wall is hidden only in its dead zone, then seen (${line})`);
    // Viper fires over the wall at the player (god mode): his flashes and tracers are drawn.
    const hid0 = ((await run(page, "__scrim.ext.effects.stats().hidden")) as number) ?? 0;
    await run(page, `__scrim.game.puppets.set(${viper}, { aimAngle: ${Math.atan2(19.75 - 15.9, 19.4 - 20.6)}, buttons: ${FIRE} })`);
    await hold(page, 0.12);
    await frameAt(page, snap, "viper-fires-over-the-wall", view);
    await hold(page, 0.3);
    await run(page, `__scrim.game.puppets.delete(${viper})`);
    const hid1 = ((await run(page, "__scrim.ext.effects.stats().hidden")) as number) ?? 0;
    check(hid1 === hid0, `none of Viper's shot effects are hidden (${hid1 - hid0} hidden)`);
    await hold(page, 0.6);
    await run(page, `(() => { const g = __scrim.game; g.settings.fogOfWar = false; g.applySettings(); })()`);
    await hold(page, 0.4);
    await frameAt(page, snap, "no-fog-reference", view);
    await run(page, `(() => { const g = __scrim.game; g.settings.fogOfWar = true; g.applySettings(); })()`);
    // Viper steps back beyond the dead zone: the floor round him is seen too.
    await put(page, viper!, 20.9, 13.6, Math.atan2(19.75 - 13.6, 19.4 - 20.9));
    await hold(page, 0.3);
    await frameAt(page, snap, "viper-beyond-the-dead-zone", view);
    await run(page, "__scrim.camera(null)");
  },

  async "heights-crate"(page, snap) {
    const [me] = await stage(page, { time: "golden", keepBots: 0, ai: false, god: true });
    await run(page, `__scrim.game.sim.soldier(${me}).flashlight = true`);
    const view: [number, number, number] = [16.9, 12.9, 7];
    // The floor behind the crate pair, inside the cone: in the crate's flashlight shadow from every step below.
    const behind: [number, number] = [17.5, 13.4];
    const levels: string[] = [];
    for (const time of ["golden", "night"]) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      const lum: number[] = [];
      for (const [i, y] of [11.7, 11.55, 11.4, 11.25, 11.1, 10.9].entries()) {
        await put(page, me!, 15.95, y, Math.atan2(14.5 - y, 18.5 - 15.95));
        await run(page, "__scrim.setAim(18.5, 14.5)");
        await hold(page, 0.25);
        if (i === 0 && time === "golden") await warmUp(page);
        await run(page, `__scrim.camera(${js({ x: view[0], y: view[1], viewHeight: view[2] })})`);
        lum.push(await brightness(page, await rectAt(page, behind[0], behind[1], 0.15)));
        if (i === 0 || i === 2 || i === 4) await frameAt(page, snap, `${time}-flashlight-over-crate-y${y.toFixed(2)}`, view);
      }
      levels.push(`${time}: ${lum.map((l) => l.toFixed(0)).join(" ")}`);
      // The shadow does not pop: every step back keeps the floor behind the crate about as lit as the last one.
      const jump = Math.max(...lum.slice(1).map((l, k) => Math.abs(l - lum[k]!)));
      const span = Math.max(...lum) - Math.min(...lum);
      check(jump <= Math.max(6, span * 0.6) && span < 25, `${time}: the crate's flashlight shadow stays put as the player steps back (luminance ${lum.map((l) => l.toFixed(0)).join(", ")})`);
    }
    console.log(`[heights] floor behind the crate: ${levels.join(" | ")}`);

    // The player's own long golden-hour shadow falls along the flashlight's cone (both toward the south-east, on the
    // courtyard's sunlit sand): it takes away the sun's light there, never the flashlight's, so it darkens the floor
    // no more with the light on than with it off (a little less on screen, where the tone curve flattens). Two
    // points 2.5 m from the light, equally lit by it: one on the cone's axis, in the shadow; one 0.19 rad off it.
    await run(page, `__scrim.timeOfDay("golden")`);
    const [px, py] = [24.5, 13.5];
    await put(page, me!, px, py, Math.PI / 4);
    await run(page, `__scrim.setAim(${px + 4}, ${py + 4})`);
    const ownView: [number, number, number] = [px + 1.8, py + 1.8, 7];
    const [lx, ly] = [px + 0.45 * Math.SQRT1_2, py + 0.45 * Math.SQRT1_2];
    const [sx, sy] = [lx + 2.5 * Math.cos(Math.PI / 4), ly + 2.5 * Math.sin(Math.PI / 4)];
    const [ox, oy] = [lx + 2.5 * Math.cos(Math.PI / 4 - 0.19), ly + 2.5 * Math.sin(Math.PI / 4 - 0.19)];
    const darkening: number[] = [];
    for (const on of [false, true]) {
      await run(page, `__scrim.game.sim.soldier(${me}).flashlight = ${on}`);
      await hold(page, 0.25);
      await run(page, `__scrim.camera(${js({ x: ownView[0], y: ownView[1], viewHeight: ownView[2] })})`);
      const inShadow = await brightness(page, await rectAt(page, sx, sy, 0.06));
      const beside = await brightness(page, await rectAt(page, ox, oy, 0.06));
      darkening.push(beside - inShadow);
      console.log(`[heights] own shadow, flashlight ${on ? "on" : "off"}: floor beside it ${beside.toFixed(0)}, in it ${inShadow.toFixed(0)}`);
      await frameAt(page, snap, `golden-own-shadow-flashlight-${on ? "on" : "off"}`, ownView);
    }
    // Measured: off 183 beside / 119 in it; on 210 / 188 (a shadow that also took the flashlight's share: 210 / 154).
    check(darkening[1]! < darkening[0]! * 0.6, `the player's sun shadow leaves the flashlight's pool lit (it darkens ${darkening[1]!.toFixed(0)} with the light on, ${darkening[0]!.toFixed(0)} off)`);

    // Flush against the wall-height crate stack (15, 13) facing it, at night: the barrel pokes into it, but the light
    // stays in front of its face, so the crate pair behind the stack is not lit through it.
    await run(page, `__scrim.timeOfDay("night")`);
    const wallView: [number, number, number] = [15.5, 13.5, 6];
    const behindStack: number[] = [];
    for (const on of [false, true]) {
      await run(page, `__scrim.game.sim.soldier(${me}).flashlight = ${on}`);
      await put(page, me!, 15.5, 14.3, -Math.PI / 2);
      await run(page, "__scrim.setAim(15.5, 11)");
      await hold(page, 0.25);
      await run(page, `__scrim.camera(${js({ x: wallView[0], y: wallView[1], viewHeight: wallView[2] })})`);
      behindStack.push(await brightness(page, await rectAt(page, 15.5, 12.5, 0.2)));
      if (on) await frameAt(page, snap, "night-flashlight-into-a-wall-crate", wallView);
    }
    check(Math.abs(behindStack[1]! - behindStack[0]!) < 3, `a flashlight pushed into a wall lights nothing behind it (the crate top behind: ${behindStack.map((b) => b.toFixed(0)).join(" off, ")} on)`);
    await run(page, "__scrim.camera(null)");
  },
};
