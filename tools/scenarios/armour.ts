/**
 * The armours' looks (client/looks/armour/), on Dust Yard's open sand east of the L wall and the stone round it:
 *
 *   lineup-close:  all eleven side by side and a soldier in none, close up, by day (two rows: the raiders' and the
 *                  task force's; the player among the first)
 *   lineup-play:   the same at play zoom
 *   lineup-night:  the same by night, close up and at play zoom
 *   stealth:       a stealth suit seen by an enemy — still, and on the move — and by its own side
 *   ghillie:       a ghillie crouched on sand, and on stone
 *   gait:          the juggernaut and the bomb suit walking
 *   blast:         a blast vest arming, and its blast
 *   pickups:       each armour lying on the ground
 *   hud:           the HUD with an armour worn
 *
 * ARMOUR_SHOTS (a comma list of those names; default: lineup-close) picks which are shot; ARMOUR_ONLY (a comma list
 * of armour ids) puts only those in the lineup.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { hold, js } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, put, recruit, stage } from "./signature-kit";
import { warmUp } from "./soldier-kit";

type Snap = (n: string) => Promise<void>;

/** The eleven, in the lineup's order (the first slot is a soldier in none). */
export const ARMOURS = ["vest-light", "plate-carrier", "heavy-armour", "juggernaut", "stealth-suit", "ghillie-suit", "eod-suit", "riot-gear", "thorns-vest", "exo-suit", "blast-vest"] as const;

const wanted = (name: string): boolean => (process.env.ARMOUR_SHOTS ?? "lineup-close").split(",").includes(name);

/** Where the lineup stands: two rows of six on the open sand (Dust Yard), 1.1 m apart. */
const LINE = { x0: 40.9, dx: 1.1, y: [14.55, 16.35] } as const;

/** Soldier `id` wears `item` (given: worn equipment that does not switch is on from the start). */
const wear = (page: Page, id: number, item: string): Promise<unknown> => run(page, `void __scrim.game.sim.give(${id}, ${js(item)})`);

/** The lineup: the player and eleven bots, row by row, each in its armour; their ids in slot order. */
async function lineup(page: Page, time: string): Promise<number[]> {
  const ids = await stage(page, { time, ai: false, keepBots: 0, fog: false, god: true });
  const me = ids[0]!;
  const only = (process.env.ARMOUR_ONLY ?? "").split(",").filter(Boolean);
  const list = only.length > 0 ? ARMOURS.filter((a) => only.includes(a)) : ARMOURS;
  const out = [me];
  for (let i = 0; i < list.length; i++) out.push(await recruit(page, i < 5 ? 0 : 1, `A${i}`));
  for (let k = 0; k < out.length; k++) {
    const row = k < 6 ? 0 : 1;
    const col = k % 6;
    // The top row faces down the screen, the bottom row up it: the camera's lean shows each its front.
    await put(page, out[k]!, LINE.x0 + col * LINE.dx, LINE.y[row]!, row === 0 ? Math.PI / 2 + 0.3 : -Math.PI / 2 - 0.3, "carbine");
    // Every soldier in its team's first kit (the desert raider, the task force): the armours over the same clothes.
    await run(page, `__scrim.game.sim.setSkin(${out[k]!}, 0)`);
    if (k > 0) await wear(page, out[k]!, list[k - 1]!);
  }
  await run(page, `__scrim.setAim(${LINE.x0 + 2.5 * LINE.dx}, ${LINE.y[0] + 6})`);
  await hold(page, 0.6);
  const worn = (await run(page, `__scrim.game.sim.state.soldiers.map((s) => s.items.map((i) => i.def).filter((d) => ${js(list)}.includes(d)).join("") || "-")`)) as string[];
  console.log(`[armour] worn: ${worn.join(", ")}`);
  if (worn.filter((w) => w !== "-").length !== list.length) fail("every armour should be worn once (the placeholders: ?testdefs)");
  return out;
}

/** The middle of the lineup. */
const MID = { x: LINE.x0 + 2.5 * LINE.dx, y: (LINE.y[0] + LINE.y[1]) / 2 };

/** The hour, the client run on paused a while so the eye adapts, then drawn. */
async function hour(page: Page, time: string): Promise<void> {
  await run(page, `(() => { const g = __scrim.game; __scrim.timeOfDay(${js(time)}); for (let i = 0; i < 90; i++) g.advance(1 / 30, false); g.render(); })()`);
}

export const ARMOUR_SCENARIOS: Scenarios = {
  async armour(page, snap: Snap) {
    await hud(page, false);
    if (wanted("lineup-close") || wanted("lineup-play") || wanted("lineup-night")) {
      await lineup(page, "noon");
      await warmUp(page);
      if (wanted("lineup-close")) await frameAt(page, snap, "lineup-close", [MID.x, MID.y, 4.6]);
      if (wanted("lineup-play")) await frameAt(page, snap, "lineup-play", [MID.x, MID.y, 15]);
      if (wanted("lineup-night")) {
        await hour(page, "night");
        await frameAt(page, snap, "lineup-night-close", [MID.x, MID.y, 4.6]);
        await frameAt(page, snap, "lineup-night-play", [MID.x, MID.y, 15]);
      }
    }
  },
};
