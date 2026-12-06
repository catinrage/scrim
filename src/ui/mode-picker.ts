/**
 * The sandbox panel's Mode and Map groups (P6b; the session, SH.3): the game
 * modes a page can play (client/looks/mode-huds.ts `modeChoices`: Sandbox,
 * Team Deathmatch, Deathmatch …) and the maps it can play on. A mode is how a
 * game is made — its teams, its roster, its rules — and a map is where: so
 * picking another starts another match in this one's place. The page's
 * session does it inside the page (client/session `MatchHost.change`: no
 * reload, nothing rebuilt); a page without one reopens at the address that
 * names it (`modeUrl`, `mapUrl`), as before — on the same map and with the
 * same options but the roster's (`bots`, `teams`, `ffa`: the new mode brings
 * its own). Main releases (core/dev-gate.ts) hide dev-only experimental modes
 * and maps exclusive to them (ui/shell/games.ts `mainPlay`).
 */
import { modeChoices } from "../client/looks/mode-huds";
import type { MatchChange } from "../client/system";
import { DEV } from "../core/dev-gate";
import { MAPS, mapSuits } from "../maps";
import { TEST_PREFIX } from "../sim/registry";
import { DEFAULT_MODE } from "../sim/teams/modes";
import { choice, group } from "./form";
import { mainPlay } from "./shell/games";

/** The query options a mode change drops: the roster of the mode left behind. */
const ROSTER_OPTIONS = ["bots", "teams", "ffa", "limit", "minutes"] as const;

/**
 * The page's address in mode `mode` (the sandbox: no `mode` at all), the roster's options dropped — and its map, when
 * the address names one the mode is not played on (`MapDef.modes`): the mode's own opens instead.
 */
export function modeUrl(href: string, mode: string): string {
  const url = new URL(href);
  for (const key of ROSTER_OPTIONS) url.searchParams.delete(key);
  if (mode === DEFAULT_MODE) url.searchParams.delete("mode");
  else url.searchParams.set("mode", mode);
  const map = MAPS.find((m) => m.id === url.searchParams.get("map"));
  if (map && !mapSuits(map, mode)) url.searchParams.delete("map");
  return url.toString();
}

/** The page's address on map `map`, everything else as it is. */
export function mapUrl(href: string, map: string): string {
  const url = new URL(href);
  url.searchParams.set("map", map);
  return url.toString();
}

/**
 * The maps the Map group offers in game mode `mode`: the game's own (a test's are left out) that suit it
 * (`MapDef.modes`), in the registry's order; every one of them when no mode is named. Main builds hide maps exclusive to dev-only modes.
 */
export const mapChoices = (mode?: string, dev = DEV): { id: string; name: string }[] => {
  const only = dev ? null : mainPlay().maps;
  return MAPS.filter((m) => !m.id.startsWith(TEST_PREFIX) && (mode === undefined || mapSuits(m, mode)) && (!only || only.has(m.id))).map((m) => ({ id: m.id, name: m.name }));
};

/** The modes the Mode group offers: every one a page can play (`modeChoices`); Main builds hide dev-only experimental modes. */
export const modePicks = (dev = DEV): { id: string; name: string }[] => {
  const only = dev ? null : mainPlay().modes;
  return modeChoices()
    .filter((m) => !only || only.has(m.id))
    .map((m) => ({ id: m.id, name: m.name }));
};

/** How a pick is carried out: the session's `change`, or — a page without one — the address reopened. */
export type PickMatch = (to: MatchChange) => void;

const reopen: PickMatch = (to) => {
  let href = location.href;
  if (to.mode !== undefined) href = modeUrl(href, to.mode);
  if (to.map !== undefined) href = mapUrl(href, to.map);
  location.assign(href);
};

/** A group of one segmented choice whose pick acts at once: Space, Enter or a click picks; the arrows and the d-pad only move through it. */
function pickerGroup(title: string, label: string, note: string, options: readonly { id: string; name: string }[], current: () => string, pick: (id: string) => void): HTMLElement {
  const picker = choice<string>({
    label,
    options: options.map((o) => ({ value: o.id, label: o.name, key: o.id })),
    note,
    get: current,
    set: (id) => {
      if (id !== current()) pick(id);
    },
  });
  picker.node.dataset.noNudge = "";
  return group(title, [picker]);
}

/** The Mode group: the mode in play lit; another takes the match's place (`pick`: the session's `change`; the address reopened by default). */
export function modeGroup(current: () => string, pick: PickMatch = reopen): HTMLElement {
  return pickerGroup("Mode", "Play", "Another reopens the yard in it", modePicks(), current, (mode) => pick({ mode }));
}

/** The Map group: the maps the match's mode (`mode`) is played on, the one in play lit; another takes the match's place on it. */
export function mapGroup(current: () => string, pick: PickMatch = reopen, mode?: string): HTMLElement {
  return pickerGroup("Map", "Ground", "Another reopens the match on it", mapChoices(mode), current, (map) => pick({ map }));
}
