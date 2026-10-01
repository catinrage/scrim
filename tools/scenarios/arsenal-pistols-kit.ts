/**
 * Helpers for the pistols' scenario (arsenal-pistols.ts): the courtyard's
 * rows of soldiers holding the nine, their commands forced (`game.puppets`),
 * the camera pinned, frames stepped in slow motion.
 */
import type { Page } from "playwright-core";
import { run, viewport } from "./common";
import { look } from "./looks-kit";
import { js, recruit } from "./soldier-kit";

/** The nine, in the family's order. */
export const PISTOLS = ["glock-18", "usp-s", "p2000", "p250", "five-seven", "tec-9", "cz75-auto", "deagle", "r8-revolver"] as const;

/** Columns along the courtyard; the rows in hand (raiders, task force) and on the floor. */
export const X0 = 27.3;
export const DX = 1.3;
export const HAND = [19.4, 20.5] as const;
/** On the sand south of the rows (as a dropped one lies in the game), and on the courtyard's paving between (close ups). */
export const FLOOR = 22.3;
export const PAVED = 21.35;

export const colX = (item: string): number => X0 + PISTOLS.indexOf(item as (typeof PISTOLS)[number]) * DX;
export const list = (env: string | undefined, all: readonly string[]): string[] => (env ? env.split(",").filter((s) => all.includes(s)) : [...all]);

/** Where the rows aim when they fire: north-east, so each round clears the soldiers beside the shooter. */
export const FIRE_AIM = -0.45;

/** Put `item` in soldier `id`'s hands at (x, y) facing `aim` (east), drawn and ready (a fresh one: full, in its first mode), the classic kit. */
export async function arm(page: Page, id: number, item: string, x: number, y: number, aim = 0): Promise<void> {
  await run(
    page,
    `(() => {
      __scrim.arm(${js(item)}, {}, ${id});
      const s = __scrim.game.sim.soldier(${id});
      s.drawTimer = 0;
      s.reloadStage = "idle";
      s.reloadTimer = 0;
      s.aim = ${aim};
      if (__scrim.game.sim.setSkin) __scrim.game.sim.setSkin(${id}, 0);
      __scrim.teleport(${x}, ${y}, ${id});
    })()`,
  );
}

/** Every soldier of the rows handed a fresh one of its pistol, where it stands (a full magazine, no reload under way). */
export async function rearm(page: Page, rows: readonly (readonly number[])[], items: readonly string[], aim = 0): Promise<void> {
  for (const [r, row] of rows.entries()) for (const [i, item] of items.entries()) await arm(page, row[i]!, item, colX(item), HAND[r]!, r === 0 ? aim : 0);
}

/** A raider and a task force soldier per pistol, facing east: [raiders, force] ids by the items' order. */
export async function lineUp(page: Page, ids: number[], items: readonly string[]): Promise<number[][]> {
  const byTeam = (await run(page, `__scrim.game.sim.state.soldiers.map((s) => [s.id, s.team])`)) as [number, number][];
  const team = new Map(byTeam);
  const rows: number[][] = [ids.filter((id) => team.get(id) === 0), ids.filter((id) => team.get(id) === 1)];
  for (const [r, row] of rows.entries()) while (row.length < items.length) row.push(await recruit(page, r as 0 | 1, `P${r}${row.length}`));
  for (const [r, row] of rows.entries()) for (const [i, item] of items.entries()) await arm(page, row[i]!, item, colX(item), HAND[r]!);
  return rows.map((row) => row.slice(0, items.length));
}

/** Force soldiers' commands (not the local player's): `{ id: fields }`; null clears them all. */
export async function puppet(page: Page, commands: Record<number, Record<string, number>> | null): Promise<void> {
  await run(
    page,
    `(() => {
      const p = __scrim.game.puppets;
      p.clear();
      for (const [id, c] of Object.entries(${js(commands ?? {})})) p.set(Number(id), c);
    })()`,
  );
}

/** Step `seconds` of real time at 60 fps (in slow motion, less sim time), then draw. */
export const step = (page: Page, seconds: number): Promise<unknown> => run(page, `__scrim.debugStep(${seconds}, 60)`);

/** The middle of a still, `wm` × `hm` metres of a view `view` metres tall (CSS px). */
export function middle(view: number, wm: number, hm: number): { x: number; y: number; w: number; h: number } {
  const { w, h } = viewport();
  const k = h / view;
  const cw = Math.min(w, Math.round(wm * k));
  const ch = Math.min(h, Math.round(hm * k));
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}

/** Pin the camera over the pistol `item`'s column, between `y0` and `y1`, `view` metres tall. */
export const over = (page: Page, item: string, y: number, view: number, dx = 0.45): Promise<void> => look(page, colX(item) + dx, y, view);
