/**
 * Darkness hides a body (sim/dark-sight.ts; the picture: render/glsl/entity-soldier-light.ts): six stills at night
 * on Dust Yard's courtyard, the player's torch off and every enemy a puppet standing still with its own off.
 *
 * - `owner`: the scene the owner sent — two soldiers a few metres apart, the moon low;
 * - `low`: enemies 3, 8 and 15 m east of the player, the moon low (MOON_LOW): the near one a dark shape, the others
 *   not drawn at all;
 * - `full`: the same under a full moon: all three, lit by the moon alone;
 * - `lamp`: an enemy in the floodlight's pool, the player 10 m off in the dark: fully there;
 * - `flash`: an enemy 9 m off in the dark, in the frame of its muzzle's flash;
 * - `friend`: a friend beside the player: marked, quietly.
 *
 * Each still's facts are printed and checked: how lit each body is (`Soldier.exposure`), whether the local fog of
 * war draws it, and how much of it shows.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { FIRE, hold, stepUntil, warmUp } from "./effects-kit";
import { frameAt, js, put, recruit, stage } from "./signature-kit";

/** "The moon low": a sliver, Heist's own night (sim/teams/mode-heist.ts HEIST_NIGHT). */
const MOON_LOW = 0.15;
/** Where a body nobody asks about waits: the east spawn room, behind its walls. */
const PARK = { x: 58.5, y: 12.5 } as const;
/** The camera for the stills along the courtyard's open row (x, y, the view's height in m). */
const ROW: [number, number, number] = [22, 19.5, 15];

function check(ok: boolean, label: string): void {
  console.log(`[dark-bodies] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const moonlight = (page: Page, m: number): Promise<unknown> => run(page, `(() => { const g = __scrim.game; g.settings.moonlight = ${m}; g.applySettings(); })()`);

interface Fact {
  id: number;
  light: number;
  lit: boolean;
  shown: boolean;
  seen: number;
  d: number;
}

/** What the sim and the picture say of soldiers `ids` now: how lit, whether the local fog draws it, how much of it shows, how far off. */
async function facts(page: Page, ids: readonly number[]): Promise<Fact[]> {
  return (await run(
    page,
    `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId);
      return ${js(ids)}.map((id) => { const s = g.sim.soldier(id);
        return { id, light: +s.exposure.toFixed(3), lit: s.lit, shown: g.visibility.canSeeSoldier(s.x, s.y, undefined, s.id), seen: +(__scrim.ext.soldier.seen(id) ?? 0).toFixed(2), d: +Math.hypot(s.x - me.x, s.y - me.y).toFixed(1) }; }); })()`,
  )) as Fact[];
}

/** Print the facts of a still, and hold each body to whether it should be drawn. */
async function told(page: Page, label: string, ids: readonly number[], drawn: readonly boolean[]): Promise<void> {
  const f = await facts(page, ids);
  console.log(`[dark-bodies] ${label}: ${js(f)}`);
  f.forEach((b, i) => check(b.shown === drawn[i] && b.seen > 0.5 === drawn[i], `${label}: the body ${b.d} m off (light ${b.light}) is ${drawn[i] ? "drawn" : "not drawn"}`));
}

export const DARK_BODIES_SCENARIOS: Scenarios = {
  async "dark-bodies"(page, snap) {
    const [me, a] = (await stage(page, { time: "night", keepBots: 1, ai: false, god: true })) as [number, number];
    const b = await recruit(page, 1, "Cobra");
    const c = await recruit(page, 1, "Adder");
    const friend = await recruit(page, 0, "Hawk");
    const others = [a, b, c, friend];
    /** Everyone a puppet with its torch off; those of `at` placed (x, y, aim), the rest parked out of sight. */
    const place = async (at: Readonly<Record<number, readonly [number, number, number]>>, player: readonly [number, number, number]): Promise<void> => {
      let n = 0;
      for (const id of others) {
        const p = at[id];
        await put(page, id, p ? p[0] : PARK.x, p ? p[1] : PARK.y + 2 * n++, p ? p[2] : 0);
      }
      await put(page, me, player[0], player[1], player[2]);
      await run(page, `(() => { const g = __scrim.game; for (const id of ${js(others)}) { g.puppets.set(id, {}); g.sim.soldier(id).flashlight = false; } g.sim.soldier(${me}).flashlight = false; })()`);
      await run(page, `__scrim.setAim(${player[0] + 12 * Math.cos(player[2])}, ${player[1] + 12 * Math.sin(player[2])})`);
      await hold(page, 0.6);
    };
    await moonlight(page, MOON_LOW);

    // The owner's scene: two soldiers 3.5 m apart on the open sand, the moon low.
    await place({ [a]: [24, 19.5, Math.PI] }, [20.5, 19.5, 0]);
    await warmUp(page);
    await told(page, "owner", [a], [true]);
    await frameAt(page, snap, "owner", null);

    // Enemies 3, 8 and 15 m off, the moon low — then full.
    await place({ [a]: [17.5, 19.5, Math.PI], [b]: [22.5, 19.5, Math.PI], [c]: [29.5, 19.5, Math.PI] }, [14.5, 19.5, 0]);
    await told(page, "low", [a, b, c], [true, false, false]);
    await frameAt(page, snap, "low", ROW);
    await moonlight(page, 1);
    await hold(page, 0.6);
    await told(page, "full", [a, b, c], [true, true, true]);
    await frameAt(page, snap, "full", ROW);
    await moonlight(page, MOON_LOW);

    // An enemy under the floodlight, the player 10 m off in the dark.
    await place({ [a]: [40.5, 15.5, 2.4] }, [32.5, 22.5, -0.72]);
    await told(page, "lamp", [a], [true]);
    await frameAt(page, snap, "lamp", [36.5, 19, 15]);

    // An enemy 9 m off in the dark: unseen — until it fires (the frame of the flash).
    await place({ [a]: [23.5, 19.5, -0.9] }, [14.5, 19.5, 0]);
    await told(page, "before the shot", [a], [false]);
    await run(page, `__scrim.game.puppets.set(${a}, { buttons: ${FIRE}, aimAngle: -0.9 })`);
    const shots = (await run(page, "__scrim.ext.effects.stats().events.shot || 0")) as number;
    await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 2);
    // (The fog eases a body in over a few frames: two more ticks of the flash, then the frame.)
    await hold(page, 2 / 64);
    await run(page, `__scrim.game.puppets.set(${a}, {})`);
    const lit = await facts(page, [a]);
    console.log(`[dark-bodies] flash: ${js(lit)}`);
    check(lit[0]!.lit && lit[0]!.shown, "flash: the shooter is lit by its muzzle's flash, and drawn");
    await frameAt(page, snap, "flash", ROW);
    await hold(page, 0.6);
    await told(page, "after the flash", [a], [false]);

    // A friend beside the player: marked, quietly.
    await place({ [friend]: [16.1, 20.7, 0] }, [14.5, 19.5, 0]);
    await told(page, "friend", [friend], [true]);
    await frameAt(page, snap, "friend", null);
    await run(page, "__scrim.camera(null)");
  },
};
