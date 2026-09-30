/**
 * The sandbox panel's Mode group (P6b): the game modes a page can play
 * (client/looks/mode-huds.ts `modeChoices`: Sandbox, Team Deathmatch,
 * Deathmatch). A mode is how a game is made — its teams, its roster, its
 * rules — so picking another reopens the page in it (`?mode=`), on the same
 * map and with the same options but the roster's (`bots`, `teams`, `ffa`: the
 * new mode brings its own), as `?map=` does.
 */
import { modeChoices } from "../client/looks/mode-huds";
import { DEFAULT_MODE } from "../sim/teams/modes";
import { choice, group } from "./form";

/** The query options a mode change drops: the roster of the mode left behind. */
const ROSTER_OPTIONS = ["bots", "teams", "ffa", "limit", "minutes"] as const;

/** The page's address in mode `mode` (the sandbox: no `mode` at all), the roster's options dropped. */
export function modeUrl(href: string, mode: string): string {
  const url = new URL(href);
  for (const key of ROSTER_OPTIONS) url.searchParams.delete(key);
  if (mode === DEFAULT_MODE) url.searchParams.delete("mode");
  else url.searchParams.set("mode", mode);
  return url.toString();
}

/** The Mode group: the mode in play lit; another reopens the page in it (`go`: the navigation, the page's by default). */
export function modeGroup(current: () => string, go: (href: string) => void = (href) => location.assign(href)): HTMLElement {
  const picker = choice<string>({
    label: "Play",
    options: modeChoices().map((m) => ({ value: m.id, label: m.name, key: m.id })),
    note: "Another reopens the yard in it",
    get: current,
    set: (id) => {
      if (id !== current()) go(modeUrl(location.href, id));
    },
  });
  picker.node.querySelector(".segmented")?.classList.add("segmented--wrap");
  // Arrow keys and the d-pad move through it without switching (a switch reopens the page): Space, Enter or a click picks.
  picker.node.dataset.noNudge = "";
  return group("Mode", [picker]);
}
