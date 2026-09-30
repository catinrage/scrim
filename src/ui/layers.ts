/**
 * Which menu is up, as a small state machine (pure, tested). Esc pauses and
 * backs out; F1 / ` toggles the sandbox panel from anywhere; a gamepad's B
 * backs out. Pausing freezes the sim; any open layer stops the player's
 * commands and brings the OS cursor back. `pick` is the take-control picker
 * over the running world (ui/take-control.ts: the panel's Bots group opens
 * it): Esc and B cancel it, F1 goes back to the panel.
 */
export type Layer = "none" | "pause" | "settings" | "panel" | "pick";
export type LayerKey = "pause" | "panel" | "back";

export function nextLayer(layer: Layer, key: LayerKey): Layer {
  switch (key) {
    case "pause":
      return layer === "none" ? "pause" : layer === "settings" ? "pause" : "none";
    case "panel":
      return layer === "panel" ? "none" : "panel";
    case "back":
      return layer === "settings" ? "pause" : "none";
  }
}

/** The sim clock stops (pause menu and its settings). */
export const isPausedLayer = (layer: Layer): boolean => layer === "pause" || layer === "settings";

/** The player's input turns into commands only with no layer up. */
export const controlsOn = (layer: Layer): boolean => layer === "none";
