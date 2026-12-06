/**
 * Local loopback handler for `script.reload <name>` (M10 SC6): lets modders edit an addon script or folder package and
 * reload it live during a single-player match without restarting Scrim. Connected clients forward `script.reload`
 * directly to the remote/hosted server (`src/server/admin/defs.ts`, `server/admin/runs-scripts.ts`).
 */
import { reloadAddon } from "../../addons";
import type { ConsoleContext } from "../defs";
import type { Word } from "../parse";

/** Run `script.reload <script>` locally against the active loopback match server. */
export function runLocalScriptReload(c: ConsoleContext, words: readonly Word[]): void {
  if (!c.standing.match) return c.fail("script.reload needs a match: none is being played.");
  if (!c.standing.operator) return c.fail("script.reload is for whoever runs the match: you are a guest in it.");
  if (c.standing.replaying) return c.fail("script.reload changes the match: a replay only plays what was recorded.");
  if (words.length !== 1) return c.fail("script.reload needs a script: script.reload <script>");
  const name = words[0]!.text;
  void reloadAddon(name).then(
    (said) => c.say(said),
    (err: unknown) => c.fail(`script.reload ${name}: ${err instanceof Error ? err.message : String(err)}`),
  );
}
