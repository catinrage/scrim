/**
 * The keys from the console, CS's way: `bind <key> <action>` gives an action a
 * key (a mouse button, a notch of the wheel, a gamepad's button);
 * `bind <key> "<line>"` gives the key a console line instead — any command
 * or variable, several apart by `;` (`bind f "say hi; spectate"`) — which
 * runs once a press, in play (client/console/bound-keys.ts); `unbind <key>`
 * takes it from either; `bind <key>` alone says what it does; `unbindall`
 * puts every key back as it was at first (CS's leaves nothing bound at all —
 * no way to move —, so here it is the defaults again, and no line bound).
 * They write the settings the Controls tab writes (`bind.<action>` and the
 * console binds, client/config/command-binds.ts), through the same host — so
 * the page shows it, storage keeps it, and the devices take it at once.
 *
 * A bare action's name (or its label: "gas mask") binds the action; anything
 * else is a line. An action holds two keys and one gamepad button
 * (core/bindings.ts): a key bound to it takes its free place, or its second
 * key's. A key is one action's or one line's: bound to another action, it
 * leaves the one that had it; given a line, it leaves every action — the line
 * wins, as in CS —, and each is said.
 */
import { BINDABLE, conflictsOf, DEFAULT_BINDINGS, slotClass, slotsOf, textOf, tokenLabel, tokensOf, withoutToken, withSlot, type BindableAction, type Bindings } from "../../../core/bindings";
import { formatSetting, SETTINGS, settingById } from "../../config";
import { BIND_LINE_MAX, BINDS_ID, bindsLine, cleanLine, lineOf, withBind, withoutBind } from "../../config/command-binds";
import { aliasedSetting } from "../../config/defs-rules";
import { lookup } from "../../../server/admin/defs";
import { ARG_KINDS } from "../args";
import { COMMANDS, define, type ConsoleContext, type DefinedCommand } from "../defs";
import { parseLine } from "../parse";
import { splitCommands } from "../split";
import { bindingOf } from "../variables";

const labelOf = (action: BindableAction): string => SETTINGS.find(bindingOf(action))?.label ?? action;

/** Write every action whose keys `next` changes, through the page's settings. */
function write(c: ConsoleContext, before: Bindings, next: Bindings): void {
  for (const action of BINDABLE) if (next[action] !== before[action]) c.env.settings.set(bindingOf(action), next[action]);
}

/** An action and its keys now, as a row. */
function show(c: ConsoleContext, action: BindableAction): void {
  const def = SETTINGS.get(bindingOf(action));
  c.row(labelOf(action), formatSetting(def, c.env.settings.get(def.id)));
}

const linesNow = (c: ConsoleContext): string => String(c.env.settings.get(BINDS_ID));
const heldBy = (bindings: Bindings, token: string): BindableAction[] => BINDABLE.filter((a) => tokensOf(bindings[a]).includes(token));
/** `bindings` with `token` taken from each of `actions`. */
const without = (bindings: Bindings, actions: readonly BindableAction[], token: string): Bindings => {
  const next = { ...bindings };
  for (const action of actions) next[action] = textOf(slotsOf(next[action]).map((t) => (t === token ? "" : t)));
  return next;
};

/** Does a command's first word name something the console runs (a command, a variable, a server's own)? */
const runs = (word: string): boolean => COMMANDS.has(word) || settingById(word) !== undefined || aliasedSetting(word) !== undefined || lookup(word) !== null;

/** The action `text` names — a bare action's name, or its label — or null: it is a console line. */
function actionOf(text: string, c: ConsoleContext): BindableAction | null {
  const first = parseLine(text).words[0]?.text.toLowerCase() ?? "";
  if (runs(first)) return null;
  const read = ARG_KINDS.action!.read(text, { env: c.env, standing: c.standing }, { name: "action", type: "action" });
  return "value" in read ? (read.value as BindableAction) : null;
}

/** `bind <key> <action>`: the action's free place, or its second key's (a gamepad has the one). */
function bindAction(c: ConsoleContext, token: string, action: BindableAction): void {
  const bindings = c.env.settings.bindings();
  const line = lineOf(linesNow(c), token);
  if (line !== undefined) c.env.settings.set(BINDS_ID, withoutBind(linesNow(c), token));
  const slots = slotsOf(bindings[action]);
  if (slots.includes(token)) return show(c, action);
  const slot = slotClass(token) === "pad" ? 2 : slots[0] === "" ? 0 : 1;
  const replaced = slots[slot];
  const lost = conflictsOf(bindings, action, token);
  write(c, bindings, withSlot(withoutToken(bindings, action, token), action, slot, token));
  show(c, action);
  if (replaced) c.warn(`${tokenLabel(token)} took the place of ${tokenLabel(replaced)}.`);
  if (lost.length > 0) c.warn(`${tokenLabel(token)} was ${lost.map(labelOf).join(" and ")}: it is no more.`);
  if (line !== undefined) c.warn(`${tokenLabel(token)} ran "${line}": it runs it no more.`);
}

/** `bind <key> "<line>"`: the key runs the line, and is no action's. */
function bindLine(c: ConsoleContext, token: string, text: string): void {
  if (!bindsLine(token)) return c.fail(`${tokenLabel(token)} is a gamepad's button: it runs no console line. Bind it to an action.`);
  const line = cleanLine(text);
  if (line.length < text.trim().length) return c.fail(`A bound line is ${BIND_LINE_MAX} characters at most.`);
  const next = withBind(linesNow(c), token, line);
  if (lineOf(next, token) !== line) return c.fail("As many keys as may run lines do already: unbind one first.");
  const bindings = c.env.settings.bindings();
  const lost = heldBy(bindings, token);
  write(c, bindings, without(bindings, lost, token));
  c.env.settings.set(BINDS_ID, next);
  c.row(tokenLabel(token), `"${line}"`);
  if (lost.length > 0) c.warn(`${tokenLabel(token)} was ${lost.map(labelOf).join(" and ")}: it runs the line instead.`);
  for (const part of splitCommands(line)) {
    const word = parseLine(part).words[0]?.text ?? "";
    if (!runs(word.toLowerCase())) c.warn(`"${word}" is no command and no variable: pressed, the key says so.`);
  }
}

export const CONTROL_COMMANDS: readonly DefinedCommand[] = [
  define(
    {
      id: "bind",
      group: "controls",
      may: "anyone",
      args: [
        { name: "key", type: "key" },
        { name: "action or line", type: "bound", optional: true, rest: true },
      ],
      help: 'Give a key an action, or a console line (bind f "say hi; spectate") — or, with the key alone, say what it does.',
    },
    (c, [key, to]) => {
      const token = String(key);
      if (to === undefined) {
        const held = heldBy(c.env.settings.bindings(), token);
        const line = lineOf(linesNow(c), token);
        if (held.length === 0 && line === undefined) return c.say(`${tokenLabel(token)} is bound to nothing.`);
        if (held.length > 0) c.row(tokenLabel(token), held.map(labelOf).join(", "));
        if (line !== undefined) c.row(tokenLabel(token), `"${line}"`);
        return;
      }
      const action = actionOf(String(to), c);
      if (action) bindAction(c, token, action);
      else bindLine(c, token, String(to));
    },
  ),
  define({ id: "unbind", group: "controls", may: "anyone", args: [{ name: "key", type: "key" }], help: "Take a key from whatever it is bound to: an action, or a console line." }, (c, [key]) => {
    const token = String(key);
    const bindings = c.env.settings.bindings();
    const held = heldBy(bindings, token);
    const line = lineOf(linesNow(c), token);
    if (held.length === 0 && line === undefined) return c.say(`${tokenLabel(token)} is bound to nothing.`);
    // (Taken from every action: bound to none of them afterwards.)
    write(c, bindings, without(bindings, held, token));
    for (const action of held) show(c, action);
    if (line === undefined) return;
    c.env.settings.set(BINDS_ID, withoutBind(linesNow(c), token));
    c.say(`${tokenLabel(token)} runs "${line}" no more.`);
  }),
  define({ id: "unbindall", group: "controls", may: "anyone", args: [], help: "Every key as it was at first: each action's own keys again, and no console line bound." }, (c) => {
    const bindings = c.env.settings.bindings();
    const lines = linesNow(c) !== "";
    write(c, bindings, DEFAULT_BINDINGS);
    if (lines) c.env.settings.set(BINDS_ID, "");
    c.say(`Every action has its own keys again${lines ? ", and no key runs a console line" : ""}. (CS's unbindall leaves nothing bound — no way to move: here it is the defaults.)`);
  }),
];
