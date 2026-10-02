/**
 * The small pictures the settings page draws beside a value (shell.md SH.4:
 * "the lists the old page had" — the kit a player wears was always picked by
 * its figure, not by its name alone). A definition names its figure
 * (client/config `figure`); what the figure shows is looked up here by that
 * name, from the value on the row and — where the picture is of more than
 * one setting — the others' values:
 *
 *   kit        the kit as worn, from above (ui/kit-figure.ts), in its
 *              team's colours
 *   crosshair  the crosshair as it will be drawn: its shape, in the colour
 *              and at the size the rows under it set
 *
 * Pure: markup from data (numbers, colours and fixed names).
 */
import type { SettingDef, SettingValue } from "../../client/config";
import { TEAM_LOOKS } from "../../client/looks/team-looks";
import type { CrosshairColor } from "../../client/settings";
import { CROSSHAIR_TINTS } from "../crosshair";
import { kitFigure } from "../kit-figure";

/** A setting's value now, by its id. */
export type ValueOf = (id: string) => SettingValue;

type Figure = (def: SettingDef, value: SettingValue, get: ValueOf) => string;

const n = (v: number): string => String(Math.round(v * 100) / 100);

/** The kit a team's look calls `value`, as worn. */
const kit: Figure = (def, value) => {
  const team = TEAM_LOOKS.all.find((l) => l.pick === def.field);
  const look = team?.skins.find((s) => s.id === value);
  return team && look ? kitFigure(look, team) : "";
};

/** The crosshair over the ground it is aimed at: `value` its shape, the colour and the size the other rows'. */
const crosshair: Figure = (_def, value, get) => {
  const tint = CROSSHAIR_TINTS[get("game.crosshair_colour") as CrosshairColor] ?? CROSSHAIR_TINTS.bone;
  const size = Math.min(2, Math.max(0.5, Number(get("game.crosshair_size")) || 1));
  // In a 48-unit box: the ticks as the game draws them (a 7 px tick, 2 px wide, 8 px off the centre), half as large again.
  const [len, w, gap] = [10.5 * size, 3 * size, 9];
  const edge = `stroke="rgba(20, 10, 2, 0.85)" stroke-width="1.6" paint-order="stroke"`;
  const tick = (x: number, y: number, tw: number, th: number): string => `<rect x="${n(x)}" y="${n(y)}" width="${n(tw)}" height="${n(th)}" rx="0.8" fill="${tint.tick}" ${edge}/>`;
  const ticks = value === "dot" ? "" : tick(-w / 2, -gap - len, w, len) + tick(-w / 2, gap, w, len) + tick(-gap - len, -w / 2, len, w) + tick(gap, -w / 2, len, w);
  const dot = value === "open" ? "" : value === "dot" ? `<circle r="${n(w * 1.25)}" fill="${tint.tick}" ${edge}/>` : `<rect x="${n(-w / 2)}" y="${n(-w / 2)}" width="${n(w)}" height="${n(w)}" fill="${tint.tick}" ${edge}/>`;
  return `<svg class="crosshair-figure" viewBox="-24 -24 48 48" aria-hidden="true" focusable="false">${ticks}${dot}</svg>`;
};

/** The figures a definition may name. */
export const FIGURES: Readonly<Record<string, Figure>> = { kit, crosshair };

/** The picture beside `def`'s value ("" for a definition that names none, or a value it has no picture of). */
export function figureOf(def: SettingDef, value: SettingValue, get: ValueOf): string {
  const figure = def.figure ? FIGURES[def.figure] : undefined;
  return figure ? figure(def, value, get) : "";
}
