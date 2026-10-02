/**
 * Heist's characters on its test map at night (`?mode=heist`: src/maps/heist-test.ts) — the thief and the guard, and
 * the animations of a stealth game —, six stills:
 *
 *   pair:   the thief and a guard side by side in the pool of the yard's floodlight: the two characters
 *   sneak:  the thief sneaking through the dark of the yard, crouched, no light: it must still read
 *   pick:   the thief on a knee at the safe, the pick in its lock (the channel half run)
 *   carry:  the safe open, a bag in its mouth; the thief walking off with the loot on his back
 *   wary:   a guard suspicious in the dark yard: stopped, his torch held out ahead, his head turned, the beam where he faces
 *   cuff:   a guard down behind the thief he tased — turned his back to him —, his torch on the wrists the cuffs
 *           have just locked on (the match is lost with it: the last still)
 *
 * HEIST_LOOKS (a comma list of the stills' names; default: all of them) picks which are shot; each logs what the
 * still cannot be measured from — where the hands and the lights are (`[heist-looks] …`).
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, js, stepUntil, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** Button bits (sim/command.ts BUTTON). */
const FIRE = 1;
const USE = 8;
const CROUCH = 1 << 11;

/** Spots on the test map (src/maps/heist-test.ts HEIST_SPOTS): the safe, and where a thief works its lock. */
const SAFE = { x: 32.5, y: 5.5 };
const AT_SAFE = { x: 31.4, y: 5.5 };

const wanted = (name: string): boolean => {
  const list = (process.env.HEIST_LOOKS ?? "").split(",").filter(Boolean);
  return list.length === 0 || list.includes(name);
};

/** Soldier `id` to (x, y) facing `aim`, at rest, standing. */
const stand = (page: Page, id: number, x: number, y: number, aim: number): Promise<unknown> =>
  run(page, `(() => { const s = __scrim.game.sim.soldier(${id}); s.aim = ${aim}; s.vx = 0; s.vy = 0; __scrim.teleport(${x}, ${y}, ${id}); })()`);

/** A guard's alert (the guards' brain sets it in play: sim/guards/): 0 calm, 1 suspicious, 2 alarmed. */
const alert = (page: Page, id: number, level: number): Promise<unknown> => run(page, `void (__scrim.game.sim.soldier(${id}).alert = ${level})`);

/** Soldier `id` driven by `cmd` from now on (null: let go of). */
const puppet = (page: Page, id: number, cmd: Record<string, number> | null): Promise<unknown> =>
  run(page, cmd ? `void __scrim.game.puppets.set(${id}, ${js(cmd)})` : `void __scrim.game.puppets.delete(${id})`);

const log = async (page: Page, label: string, expr: string): Promise<string> => {
  const s = (await run(page, `JSON.stringify(${expr})`)) as string;
  console.log(`[heist-looks] ${label}: ${s}`);
  return s;
};

/**
 * How bright a part of the frame is right now: the median and the 95th percentile of the luminance (0..255) over a
 * rectangle in normalised screen coordinates (y down), at the canvas' own size — a dark figure on dark ground reads
 * by its brightest edge, which a mean would lose.
 */
const lumOf = (page: Page, rect: [number, number, number, number]): Promise<{ mid: number; top: number }> =>
  run(
    page,
    `(() => { const g = __scrim.game; g.render(); const c = document.getElementById("view"); const w = c.width, h = c.height;
      const k = document.createElement("canvas"); k.width = w; k.height = h; const x = k.getContext("2d"); x.drawImage(c, 0, 0);
      const [x0, y0, x1, y1] = ${js(rect)}; const ax = Math.floor(x0 * w), ay = Math.floor(y0 * h), bw = Math.max(1, Math.ceil((x1 - x0) * w)), bh = Math.max(1, Math.ceil((y1 - y0) * h));
      const d = x.getImageData(ax, ay, bw, bh).data; const v = [];
      for (let o = 0; o < d.length; o += 4) v.push(0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2]);
      v.sort((p, q) => p - q); const at = (f) => Math.round(v[Math.min(v.length - 1, Math.floor(f * v.length))] * 10) / 10;
      return { mid: at(0.5), top: at(0.95) }; })()`,
  ) as Promise<{ mid: number; top: number }>;

/** Page JS: soldier `id`'s rig pose (body space) and what the frame draws for the models named. */
const POSE = (id: number): string => `__scrim.ext.soldier.pose(${id})`;
const R2 = `(v) => Math.round(v * 100) / 100`;

export const HEIST_LOOKS_SCENARIOS: Scenarios = {
  async "heist-looks"(page, snap: Snap) {
    // The harness opens the page in the mode (index.ts pageOptionsFor); a page opened otherwise is reopened in it.
    if ((await run(page, `__scrim.game.sim.state.mode.id`)) !== "heist") await reopen(page, "mode=heist&map=test-heist");
    // The mode's own night (one in the morning, a sliver of moon); one guard kept, standing where he is put.
    const [thief, guard] = await stage(page, { time: 1, ai: false, keepBots: 1, fog: true, god: true });
    if (thief === undefined || guard === undefined) return fail("the heist has no thief or no guard");
    await run(page, `(() => { const sim = __scrim.game.sim; sim.setSkin(${thief}, 0); sim.setSkin(${guard}, 0); })()`);
    await hud(page, false);
    await warmUp(page);
    await log(page, "who", `__scrim.game.sim.state.soldiers.map((s) => ({ id: s.id, team: s.team, skin: s.skin, light: s.flashlight, items: s.items.map((i) => i.def + "x" + i.count) }))`);

    if (wanted("pair")) {
      // The softer end of the floodlight's pool: the thief with his hands free, the guard calm, his torch at the hip.
      await stand(page, thief, 14.3, 9.4, 1.0);
      await stand(page, guard, 15.9, 9.2, 2.0);
      await run(page, `__scrim.setAim(15.2, 11.2)`);
      await hold(page, 1.6);
      await log(page, "pair: the guard's light and his torch hand (world)", `(() => { const g = __scrim.game; g.render(); const p = ${POSE(guard)}; const r = ${R2};
        const l = g.stats.lights; return { hand: [r(p.handL.x * 1.18), r(p.handL.y * 1.18), r(p.handL.z * 1.06)], shown: p.weapon.id, worn: __scrim.ext.worn.stats(), lights: l }; })()`);
      await frameAt(page, snap, "pair", [15.1, 9.5, 4.2]);
    }

    if (wanted("sneak")) {
      // Crouched and moving east along the dark south of the yard, no light of his own.
      await stand(page, guard, 22.5, 3.5, 0);
      await stand(page, thief, 7.2, 20.4, 0);
      await run(page, `__scrim.setAim(16, 20.4)`);
      await hold(page, 0.3);
      await hold(page, 1.45, { buttons: CROUCH, moveX: 1, moveY: 0 });
      await log(page, "sneak", `(() => { const s = __scrim.game.sim.soldier(${thief}); const p = ${POSE(thief)}; const r = ${R2}; return { x: r(s.x), crouch: s.crouch, speed: r(Math.hypot(s.vx, s.vy)), pelvis: r(p.pelvis.z), hands: [r(p.handL.z), r(p.handR.z)] }; })()`);
      const at = (await run(page, `__scrim.soldier(${thief})`)) as { x: number; y: number };
      const view = 4.6;
      await frameAt(page, snap, "sneak", [at.x + 0.4, at.y, view]);
      // Does he read? His own box (0.6 m square about him, 0.4 m left of the middle: inside his ground ring) against
      // the same of bare ground beside it.
      const aspect = 16 / 9;
      const box = (cx: number): [number, number, number, number] => [0.5 + (cx - 0.3) / (view * aspect), 0.5 - 0.3 / view, 0.5 + (cx + 0.3) / (view * aspect), 0.5 + 0.3 / view];
      console.log(`[heist-looks] sneak, luminance (median, 95th): the thief ${js(await lumOf(page, box(-0.4)))}, the ground beside him ${js(await lumOf(page, box(1.6)))}`);
      await hold(page, 0.4);
    }

    if (wanted("pick") || wanted("carry")) {
      // At the safe, E held: on a knee at its dial, the pick in the lock.
      await stand(page, thief, AT_SAFE.x, AT_SAFE.y, 0.5);
      await run(page, `__scrim.setAim(${AT_SAFE.x + 3}, ${AT_SAFE.y + 1.6})`);
      await hold(page, 0.5);
      await hold(page, 3.2, { buttons: USE });
      await log(page, "pick", `(() => { const s = __scrim.game.sim.soldier(${thief}); const p = ${POSE(thief)}; const r = ${R2};
        const tip = [(p.weapon.origin.x + Math.cos(p.weapon.yaw) * 0.1) * 1.18, (p.weapon.origin.y + Math.sin(p.weapon.yaw) * 0.1) * 1.18, p.weapon.origin.z * 1.06].map(r);
        return { busy: s.busy && s.busy.what, left: s.busy && r(s.busy.left), shown: p.weapon.id, tip, pelvis: r(p.pelvis.z), facing: r(p.aim), head: r(p.headYaw) }; })()`);
      if (wanted("pick")) {
        await run(page, `void (__scrim.game.forced = { buttons: ${USE} })`);
        await frameAt(page, snap, "pick", [AT_SAFE.x + 0.25, AT_SAFE.y + 0.15, 3.6]);
        await run(page, `void (__scrim.game.forced = null)`);
      }
    }

    if (wanted("carry")) {
      // The lock gives (the rest of its eight seconds), the bag is taken up; another lies in the safe's mouth.
      await hold(page, 5.4, { buttons: USE });
      await hold(page, 1.1);
      await log(page, "safe", `(() => { const st = __scrim.game.sim.state; const safe = st.entities.find((e) => e.kind === "safe"); const bag = st.entities.find((e) => e.kind === "loot"); return { open: safe.open, bag: bag && [bag.x, bag.y, bag.z, bag.carrier] }; })()`);
      await hold(page, 0.05, { buttons: USE });
      await hold(page, 1.0);
      await run(page, `(() => { const g = __scrim.game; const safe = g.sim.state.entities.find((e) => e.kind === "safe"); return g.dispatch({ type: "debug", op: "heist.bag", args: [safe.id, ${thief}] }); })()`);
      // Off he goes, west through the room, the bag on his back.
      await run(page, `__scrim.setAim(${AT_SAFE.x - 6}, ${AT_SAFE.y + 1.2})`);
      await hold(page, 0.62, { moveX: -1, moveY: 0.25 });
      await log(page, "carry", `(() => { const g = __scrim.game; const s = g.sim.soldier(${thief}); const p = ${POSE(thief)}; const r = ${R2}; const bags = g.sim.state.entities.filter((e) => e.kind === "loot").map((e) => [r(e.x), r(e.y), e.z, e.carrier]);
        return { thief: [r(s.x), r(s.y)], statuses: s.status.map((x) => x.id), bags, strapHand: [r(p.handL.x * 1.18), r(p.handL.y * 1.18), r(p.handL.z)], shoulder: [r(p.shoulderL.x * 1.18), r(p.shoulderL.y * 1.18), r(p.shoulderL.z)] }; })()`);
      await run(page, `void (__scrim.game.forced = { moveX: -1, moveY: 0.25 })`);
      const at = (await run(page, `__scrim.soldier(${thief})`)) as { x: number; y: number };
      await frameAt(page, snap, "carry", [(at.x + SAFE.x) / 2 - 0.1, AT_SAFE.y + 0.35, 4.4]);
      await run(page, `void (__scrim.game.forced = null)`);
      await hold(page, 0.3);
      // The bag goes down again (G) for what follows.
      await hold(page, 0.05, { buttons: 1 << 10 });
      await hold(page, 1.0);
    }

    if (wanted("wary")) {
      // A guard in the dark of the yard, suspicious: stopped, his torch held out ahead at the height of his eyes, his
      // gun hand on the grip at his belt, his head turned from where he faces as he looks about.
      await stand(page, thief, 26.4, 19.3, Math.PI);
      await run(page, `__scrim.setAim(20, 18)`);
      await stand(page, guard, 19.4, 17.6, 0.2);
      await alert(page, guard, 0);
      await hold(page, 3.2);
      await alert(page, guard, 1);
      await hold(page, 0.9);
      await stepUntil(page, `(() => { const p = ${POSE(guard)}; return Math.abs(p.headYaw - p.aim) > 0.42; })()`, 3);
      await log(page, "wary", `(() => { const g = __scrim.game; g.render(); const s = g.sim.soldier(${guard}); const p = ${POSE(guard)}; const r = ${R2};
        return { alert: s.alert, light: s.flashlight, shown: p.weapon.id, torchHand: [r(p.handL.x * 1.18), r(p.handL.y * 1.18), r(p.handL.z * 1.06)], shoulder: r(p.shoulderL.z * 1.06), head: r(p.headYaw - p.aim), gunHand: [r(p.handR.x * 1.18), r(p.handR.y * 1.18), r(p.handR.z * 1.06)] }; })()`);
      await frameAt(page, snap, "wary", [21.8, 17.8, 3.8]);
      await alert(page, guard, 0);
      await hold(page, 0.6);
    }

    if (wanted("cuff")) {
      // In the yard: the guard tases the thief from three metres, comes in behind him — a little to his right — and
      // holds E on him: down on a knee, the cuffs to the wrists, his torch held out on the work; the thief is turned
      // the rest of the way round as they go on, his back to the guard.
      const T = { x: 12.6, y: 14.2, aim: 0.35 };
      await stand(page, thief, T.x, T.y, T.aim);
      await run(page, `__scrim.setAim(18, 16.2)`);
      await stand(page, guard, 9.6, 13.4, 0.26);
      await alert(page, guard, 2);
      await hold(page, 1.0);
      await puppet(page, guard, { buttons: FIRE, aimAngle: Math.atan2(T.y - 13.4, T.x - 9.6), aimDist: 3.1 });
      const stunned = await stepUntil(page, `__scrim.game.sim.soldier(${thief}).status.some((s) => s.id === "stunned")`, 2);
      await puppet(page, guard, null);
      if (stunned >= 2) fail("the guard's taser never stunned the thief");
      await hold(page, 0.35);
      // 0.7 m behind the thief and 0.55 m to his right, facing his wrists.
      const [fx, fy] = [Math.cos(T.aim), Math.sin(T.aim)];
      const G = { x: T.x - 0.7 * fx - 0.55 * fy, y: T.y - 0.7 * fy + 0.55 * fx };
      await stand(page, guard, G.x, G.y, Math.atan2(T.y - 0.32 * fy - G.y, T.x - 0.32 * fx - G.x));
      await puppet(page, guard, { buttons: USE });
      // Two seconds of it: the cuffs lock, the guard still down at them (two ticks on: they are on the wrists now, not
      // in his hand).
      await stepUntil(page, `__scrim.game.sim.soldier(${thief}).status.some((s) => s.id === "cuffed")`, 3);
      await hold(page, 0.03);
      await log(page, "cuff", `(() => { const g = __scrim.game; g.render(); const t = g.sim.soldier(${thief}); const gp = ${POSE(guard)}; const tp = ${POSE(thief)}; const r = ${R2};
        const d = (a, b) => r(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)); const w = { x: (tp.handL.x + tp.handR.x) / 2, y: (tp.handL.y + tp.handR.y) / 2, z: (tp.handL.z + tp.handR.z) / 2 };
        return { statuses: t.status.map((x) => x.id), result: g.sim.state.mode.state.result, guardShows: gp.weapon.id, guardHandToWrists: d(gp.handR, w), torchHandToWrists: d(gp.handL, w), torchOnto: r(gp.offYaw === undefined ? 9 : gp.offYaw - Math.atan2(w.y - gp.handL.y, w.x - gp.handL.x)),
          guardPelvis: r(gp.pelvis.z), thiefPelvis: r(tp.pelvis.z), thiefKnees: [r(tp.kneeL.z), r(tp.kneeR.z)], thiefTurned: r(Math.atan2(Math.sin(tp.aim - t.aim), Math.cos(tp.aim - t.aim))), wristsBehind: r((w.x - tp.pelvis.x) * Math.cos(tp.aim) + (w.y - tp.pelvis.y) * Math.sin(tp.aim)), worn: __scrim.ext.worn.stats() }; })()`);
      await puppet(page, guard, null);
      await frameAt(page, snap, "cuff", [12.25, 14.2, 3.0]);
    }
  },
};
