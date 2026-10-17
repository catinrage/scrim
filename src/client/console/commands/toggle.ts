/**
 * CS's `toggle <variable> [values…]`: a variable on to its next value — a
 * switch to the other of its two, a choice to its next (round from the last
 * to the first) — or, with values given, to the one after the value it holds
 * among them (the first where it holds none of them): `toggle video.bloom off
 * high`. Set as the variable would be set by hand (variables.ts
 * `setVariable`): refused where it would be, answered as it would be. Bound
 * to a key (`bind n "toggle game.net_info"`), a press is a flip.
 */
import { CUSTOM, SETTINGS, type SettingDef } from "../../config";
import { define, type DefinedCommand } from "../defs";
import { parseLine } from "../parse";
import { choiceWord, readValue, setVariable } from "../variables";

/** The word that sets `def` to the value after `now` among its own: a choice's next, round; undefined: it has no such round. */
function nextWord(def: SettingDef, now: unknown): string | undefined {
  if (def.type === "toggle") return "toggle";
  if (def.type !== "choice") return undefined;
  const choices = (def.choices ?? []).filter((ch) => ch.value !== CUSTOM);
  if (choices.length === 0) return undefined;
  const at = choices.findIndex((ch) => ch.value === now);
  return choiceWord(choices[(at + 1) % choices.length]!);
}

export const TOGGLE_COMMANDS: readonly DefinedCommand[] = [
  define(
    {
      id: "toggle",
      group: "console",
      may: "anyone",
      args: [
        { name: "variable", type: "variable" },
        { name: "values", type: "text", optional: true, rest: true },
      ],
      help: "A variable to its next value: a switch flipped, a choice the next of its own — or the next of the values given.",
    },
    (c, [id, values]) => {
      const def = SETTINGS.get(String(id));
      const now = c.env.settings.get(def.id);
      if (values === undefined) {
        const word = nextWord(def, now);
        if (word === undefined) return c.fail(`${def.id} is no switch and no choice: toggle it between values (toggle ${def.id} <a> <b>).`);
        return setVariable(c, def, word);
      }
      const words = parseLine(String(values)).words.map((w) => w.text);
      const at = words.findIndex((w) => {
        const read = readValue(def, w, now);
        return "value" in read && read.value === now;
      });
      setVariable(c, def, words[(at + 1) % words.length]!);
    },
  ),
];
