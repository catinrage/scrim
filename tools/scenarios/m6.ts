/**
 * M6 scenarios (lead): what PLAN §7 M6 asks beyond the signature moments
 * (signature.ts).
 *
 * - `m6-pings`: sound made visible (PLAN §3 "Line of sight"). An enemy runs
 *   and fires in the tunnel, out of the player's sight beyond the courtyard
 *   wall, then throws an HE: faint fronts ring out where each sound happened,
 *   and the radar shows them. The player's own shots and grenades, sounds in
 *   plain sight and the switched-off setting make none. Golden hour and night.
 *
 * - `m6-prop-shadows`: props throw shadows from lights (casters in the
 *   light rows): at night a shot by the palm on the well square throws the
 *   trunk's and the well's shadows across the paving; the floodlight too.
 *
 * Bots are puppets here (`__scrim.game.puppets`): each follows the command it
 * is given, so the frames are the same every run.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { FIRE, fireShots, hold, warmUp } from "./effects-kit";
import { frameAt, js, put, stage } from "./signature-kit";

/** Fronts spawned in the world so far (the ui system's running count: two per shot or blast, one per step). */
const pings = async (page: Page): Promise<number> => ((await run(page, "__scrim.ext.ui.stats()")) as { rings: number }).rings;

function check(ok: boolean, label: string): void {
  console.log(`[m6] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

/** Viper runs east along the tunnel firing ahead of him; the player stands in the courtyard above it. */
async function tunnelFight(page: Page, snap: (n: string) => Promise<void>, label: string, time: string): Promise<void> {
  await run(page, "__scrim.restart()");
  const [me, viper] = await stage(page, { time, keepBots: 1, ai: false });
  await put(page, me!, 22.5, 24.5, Math.PI / 2);
  await put(page, viper!, 16.5, 30.6, 0);
  await run(page, "__scrim.setAim(22.5, 29)");
  await hold(page, 0.3);
  if (time === "golden") await warmUp(page);
  const view: [number, number, number] = [22.5, 26.5, 15];
  const unseen = (await run(page, `!__scrim.game.visibility.canSee(16.5, 30.6)`)) as boolean;
  check(unseen, `${label}: the tunnel is out of the player's sight`);
  const n0 = await pings(page);
  await run(page, `__scrim.game.puppets.set(${viper}, { moveX: 1, moveY: 0, aimAngle: 0, buttons: ${FIRE} })`);
  await hold(page, 0.45);
  await frameAt(page, snap, `${label}-gunfire-and-steps`, view);
  await hold(page, 0.2);
  await frameAt(page, snap, `${label}-fronts-spreading`, view);
  await run(page, `__scrim.game.puppets.delete(${viper})`);
  const n1 = await pings(page);
  // (Its running steps are heard and ring nowhere: ui/ui-events.ts PING_RINGS. The gunfire rings.)
  check(n1 - n0 >= 1, `${label}: unseen gunfire pings (${n1 - n0})`);
  await hold(page, 1.5);
}

export const M6_SCENARIOS: Scenarios = {
  async "m6-prop-shadows"(page, snap) {
    const [me] = await stage(page, { time: "night" });
    const view: [number, number, number] = [29.2, 17.4, 8];
    await put(page, me!, 27.2, 17.9, 0);
    await run(page, "__scrim.setAim(36, 17.2)");
    await hold(page, 0.4);
    await warmUp(page);
    await frameAt(page, snap, "night-before", view);
    await fireShots(page, 1);
    await frameAt(page, snap, "shot-palm-and-well-shadows", view);
    const rows = (await run(page, "__scrim.ext.world.stats().casters")) as number;
    check(rows > 0, `the frame carries ${rows} prop casters into the light rows`);
    await hold(page, 0.4);
    await frameAt(page, snap, "floodlight-and-lamps", [34, 15, 16]);
  },


  async "m6-pings"(page, snap) {
    await tunnelFight(page, snap, "golden", "golden");
    const [me] = (await run(page, "__scrim.game.sim.state.soldiers.map((s) => s.id)")) as number[];
    // The player's own shots never ping, nor do sounds in plain sight.
    let n = await pings(page);
    await hold(page, 0.4, { buttons: FIRE });
    await hold(page, 0.4);
    check((await pings(page)) === n, "the player's own shots make no ping");
    // An enemy's HE out of sight pings; the player's own does not.
    const blast = (owner: number) => run(page, `__scrim.game.sim.events.emit("explode", { grenadeId: 9000 + ${owner}, ownerId: ${owner}, x: 22.5, y: 30.5, z: 0.1, radius: 4.5 })`);
    n = await pings(page);
    await blast(me!);
    check((await pings(page)) === n, "the player's own grenade makes no ping");
    await blast(999);
    await hold(page, 0.25);
    await frameAt(page, snap, "golden-unseen-blast", [22.5, 26.5, 15]);
    check((await pings(page)) > n, "an enemy's blast out of sight pings");
    await run(page, `(() => { const g = __scrim.game; g.settings.soundPings = false; g.applySettings(); })()`);
    n = await pings(page);
    await blast(998);
    await hold(page, 0.1);
    check((await pings(page)) === n, "switched off: no pings");
    await run(page, `(() => { const g = __scrim.game; g.settings.soundPings = true; g.applySettings(); })()`);
    await hold(page, 1.5);
    // At night the same fronts, in the dark.
    await tunnelFight(page, snap, "night", "night");
    await run(page, "__scrim.camera(null)");
    console.log(`[m6] ui stats ${js(await run(page, "__scrim.ext.ui.stats()"))}`);
  },
};
