/**
 * Helpers for the looks scenarios (tools/scenarios/looks.ts): models on
 * display through `__scrim.ext.looks`, the HUD out of the way, the camera
 * pinned.
 */
import type { Page } from "playwright-core";
import type { ModelDef } from "../../src/client/looks/model-types";
import type { Display } from "../../src/client/systems/looks";
import { run } from "./common";
import { js, stage } from "./soldier-kit";

export type { Display };

/** Hand the page a scenario's own models (the ones it has already left out): they are in its atlas from the next frame. */
export const addModels = (page: Page, models: readonly ModelDef[]): Promise<unknown> => run(page, `__scrim.ext.looks.add(${js(models)})`);

/** Show these models every frame (null: none); returns how many. */
export const show = (page: Page, list: Display[] | null): Promise<unknown> => run(page, `__scrim.ext.looks.show(${js(list)})`);

/** The HUD hidden (clean stills) or shown again. */
export const hud = (page: Page, on: boolean): Promise<unknown> => run(page, `document.getElementById("ui").style.visibility = ${on ? '""' : '"hidden"'}`);

/** Pin the camera over (x, y), `view` metres tall, and draw a frame there. */
export async function look(page: Page, x: number, y: number, view: number): Promise<void> {
  await run(page, `__scrim.camera(${js({ x, y, viewHeight: view })})`);
  await run(page, `__scrim.debugStep(0.05)`);
}

/** On Dust Yard at `time`, bots still, no fog of war, the HUD hidden: the soldiers' ids. */
export async function studio(page: Page, time: string): Promise<number[]> {
  const ids = await stage(page, time, false);
  await hud(page, false);
  return ids;
}

/** Log what the looks system drew; returns the count. */
export async function drawn(page: Page, label: string): Promise<number> {
  const s = (await run(page, `JSON.stringify(__scrim.ext.looks.stats())`)) as string;
  console.log(`[looks] ${label}: ${s}`);
  return (JSON.parse(s) as { drawn: number }).drawn;
}
