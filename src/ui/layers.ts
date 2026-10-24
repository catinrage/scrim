/**
 * Which menu is up, as a small state machine (pure, tested). Esc pauses and
 * backs out; F1 toggles the sandbox panel from anywhere; a gamepad's B
 * backs out. Pausing freezes the sim; any open layer stops the player's
 * commands and brings the OS cursor back. `pick` is the take-control picker
 * over the running world (ui/take-control.ts: the panel's Bots group opens
 * it): Esc and B cancel it, F1 goes back to the panel. `results` is the
 * match's end with its way on (ui/mode-hud.ts: play again, the main menu),
 * up while the page's session says the match is over (client/session): the
 * world goes on behind it, Esc pauses over it, and B leaves it where it is —
 * it goes when play does. `team` is the team menu (ui/team-menu.ts: CS's M —
 * its own key, or the pause menu's Team): its key opens and shuts it over play
 * and over the results; it holds the clock as the pause menu does. `brief` is
 * the game's brief (ui/mode-brief.ts: what the game is, how it is won, how to
 * play it — up by itself the first time a game is played, and by its key, F2):
 * its key opens and shuts it over play and over the results, Esc and B shut
 * it; it holds the clock too.
 */
export type Layer = "none" | "pause" | "settings" | "panel" | "pick" | "results" | "team" | "brief";
export type LayerKey = "pause" | "panel" | "back" | "team" | "brief";

export function nextLayer(layer: Layer, key: LayerKey): Layer {
  switch (key) {
    case "pause":
      return layer === "none" || layer === "results" || layer === "settings" ? "pause" : "none";
    case "panel":
      return layer === "panel" ? "none" : "panel";
    case "back":
      return layer === "settings" ? "pause" : layer === "results" ? "results" : "none";
    case "team":
      return layer === "team" ? "none" : layer === "none" || layer === "results" ? "team" : layer;
    case "brief":
      return layer === "brief" ? "none" : layer === "none" || layer === "results" ? "brief" : layer;
  }
}

/** The sim clock stops (pause menu and its settings, the team menu, the game's brief). */
export const isPausedLayer = (layer: Layer): boolean => layer === "pause" || layer === "settings" || layer === "team" || layer === "brief";

/** The player's input turns into commands only with no layer up. */
export const controlsOn = (layer: Layer): boolean => layer === "none";

/**
 * The layer after the window lost the keyboard (alt-tab, a click on another window). The pause menu comes up — so
 * nobody is shot while away — only where leaving takes the match out of sight and a pause can stop it:
 *
 * - `filled`: the window fills the screen (fullscreen, borderless). A framed window stays in sight beside whatever
 *   took the focus, and its match goes on (two windows side by side each keep their picture);
 * - not `remote`: on a server elsewhere a pause stops nothing, and its menu would only hide a match that goes on.
 *
 * The panel and the picker do not stop the world, so they give way to the pause too. The keys held come up either
 * way (core/input.ts).
 */
export const layerOnBlur = (layer: Layer, o: { readonly remote: boolean; readonly filled: boolean }): Layer =>
  o.filled && !o.remote && (layer === "none" || layer === "panel" || layer === "pick") ? "pause" : layer;
