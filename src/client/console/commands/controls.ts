/**
 * The keys from the console: `bind <key> <action>` gives an action a key (a
 * mouse button, a notch of the wheel, a gamepad's button), `unbind <key>`
 * takes it from whatever has it, `bind <key>` alone says what it does. They
 * write the same settings the Controls tab writes (`bind.<action>`), through
 * the same host — so the page shows it, storage keeps it, and the devices
 * take it at once.
 *
 * An action holds two keys and one gamepad button (core/bindings.ts): a key
 * bound to it takes its free place, or its second key's; and a key is one
 * action's — bound to another, it leaves the one that had it, which is said.
 */
import { BINDABLE, conflictsOf, slotClass, slotsOf, textOf, tokenLabel, tokensOf, withoutToken, withSlot, type BindableAction } from "../../../core/bindings";
import { formatSetting, SETTINGS } from "../../config";
import { define, type ConsoleContext, type DefinedCommand } from "../defs";
import { bindingOf } from "../variables";

const labelOf = (action: BindableAction): string => SETTINGS.find(bindingOf(action))?.label ?? action;

/** Write every action whose keys `next` changes, through the page's settings. */
function write(c: ConsoleContext, before: Readonly<Record<BindableAction, string>>, next: Readonly<Record<BindableAction, string>>): void {
  for (const action of BINDABLE) if (next[action] !== before[action]) c.env.settings.set(bindingOf(action), next[action]);
}

/** An action and its keys now, as a row. */
function show(c: ConsoleContext, action: BindableAction): void {
  const def = SETTINGS.get(bindingOf(action));
  c.row(labelOf(action), formatSetting(def, c.env.settings.get(def.id)));
}

export const CONTROL_COMMANDS: readonly DefinedCommand[] = [
  define(
    {
      id: "bind",
      group: "controls",
      may: "anyone",
      args: [
        { name: "key", type: "key" },
        { name: "action", type: "action", optional: true },
      ],
      help: "Give an action a key — or, with the key alone, say what it does.",
    },
    (c, [key, to]) => {
      const token = String(key);
      const bindings = c.env.settings.bindings();
      if (to === undefined) {
        const held = BINDABLE.filter((a) => tokensOf(bindings[a]).includes(token));
        if (held.length === 0) return c.say(`${tokenLabel(token)} is bound to nothing.`);
        return c.row(tokenLabel(token), held.map(labelOf).join(", "));
      }
      const action = String(to) as BindableAction;
      const slots = slotsOf(bindings[action]);
      if (slots.includes(token)) return show(c, action);
      // Its free place of the key's own class — or, with none free, its second key's (a gamepad has the one).
      const slot = slotClass(token) === "pad" ? 2 : slots[0] === "" ? 0 : 1;
      const replaced = slots[slot];
      const lost = conflictsOf(bindings, action, token);
      write(c, bindings, withSlot(withoutToken(bindings, action, token), action, slot, token));
      show(c, action);
      if (replaced) c.warn(`${tokenLabel(token)} took the place of ${tokenLabel(replaced)}.`);
      if (lost.length > 0) c.warn(`${tokenLabel(token)} was ${lost.map(labelOf).join(" and ")}: it is no more.`);
    },
  ),
  define({ id: "unbind", group: "controls", may: "anyone", args: [{ name: "key", type: "key" }], help: "Take a key from whatever it is bound to." }, (c, [key]) => {
    const token = String(key);
    const bindings = c.env.settings.bindings();
    const held = BINDABLE.filter((a) => tokensOf(bindings[a]).includes(token));
    if (held.length === 0) return c.say(`${tokenLabel(token)} is bound to nothing.`);
    // (Taken from every action: bound to none of them afterwards.)
    const next = { ...bindings };
    for (const action of held) next[action] = textOf(slotsOf(next[action]).map((t) => (t === token ? "" : t)));
    write(c, bindings, next);
    for (const action of held) show(c, action);
  }),
];
