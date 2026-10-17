/**
 * The keys that run a console line (`bind f "say hi; spectate"`:
 * client/config/command-binds.ts), pressed: the line runs once a press,
 * through the console's own path (core.ts `run`, as bound: not echoed, not
 * kept in the history) — refused as a typed line is (a guest runs no
 * operator's command), its answers and its errors in the console's
 * scrollback.
 *
 * Only a press for the game is heard (core/input.ts `onPress`): none while
 * the console or the chat box holds the devices, a menu or the settings page
 * claims the key, or the game's input is off (the main menu) — and none while
 * the game's controls are not live (`live`: the pause menu, the team menu,
 * the buy list hold them).
 */
import { BINDS_ID, readBinds } from "../config/command-binds";
import type { SettingsHost } from "../config/host";
import type { PressListener } from "../../core/input";

export interface BoundKeysOptions {
  /** The devices: who tells of a press (core/input.ts `Input`). */
  readonly input: { onPress(fn: PressListener): () => void };
  /** The page's settings: the binds as they stand at the press. */
  readonly settings: Pick<SettingsHost, "get">;
  /** Run a bound line (the page console's core: `run(line, true)`). */
  run(line: string): void;
  /** Are the game's controls live now (no menu, no list over them)? */
  live(): boolean;
}

/** The line the first of `tokens` that runs one runs, in `text` (the setting's value); undefined: none does. */
export function boundLine(text: string, tokens: readonly string[]): string | undefined {
  const binds = readBinds(text);
  for (const token of tokens) {
    const hit = binds.find((b) => b.token === token);
    if (hit) return hit.line;
  }
  return undefined;
}

/** Run the bound lines as their keys are pressed; returns the way to stop. */
export function listenBoundKeys(o: BoundKeysOptions): () => void {
  return o.input.onPress((tokens) => {
    const line = boundLine(String(o.settings.get(BINDS_ID)), tokens);
    if (line === undefined || !o.live()) return false;
    o.run(line);
    return true;
  });
}
