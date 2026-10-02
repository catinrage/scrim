/**
 * The behaviours several commands share (client/console/defs.ts
 * `COMMAND_RUNS`), and what the commands' own say alike.
 *
 * - `set`: the command is another name for a setting (`CommandDef.setting`):
 *   with a value it sets it, alone it prints it — `time 21` is `env.hour 21`,
 *   through the same host and with the same refusals (variables.ts);
 * - `switch`: the same for a switch that is flipped when no word says which
 *   way — a debug view, on and off.
 */
import type { ActionResult, SimAction } from "../../../sim/actions";
import { settingById } from "../../config";
import type { CommandRun, ConsoleContext } from "../defs";
import type { ConsoleSession } from "../env";
import { printVariable, setVariable } from "../variables";

const set: CommandRun = (c, [value], def) => {
  const setting = def.setting ? settingById(def.setting) : undefined;
  if (!setting) return c.fail(`${def.id} names a setting that is not there (${def.setting ?? "none"}).`);
  if (value === undefined) printVariable(c, setting);
  else setVariable(c, setting, String(value));
};

const flip: CommandRun = (c, [state], def) => {
  const setting = def.setting ? settingById(def.setting) : undefined;
  if (!setting) return c.fail(`${def.id} names a setting that is not there (${def.setting ?? "none"}).`);
  setVariable(c, setting, state === undefined ? "toggle" : String(state));
};

/** The shared behaviours, by the name a definition gives (`does`). */
export const SHARED_RUNS: Readonly<Record<string, CommandRun>> = { set, switch: flip };

/** Why the session takes no other world now, by what is on screen (client/session/machine.ts). */
const BUSY: Readonly<Record<string, string>> = {
  boot: "the game is loading",
  loading: "the game is loading",
  connecting: "a server is being asked",
  halted: "the game has stopped",
};

/**
 * Did the session take what a line asked of it (`took`: what its `play`, `change`, `restart`, `leave` or `join`
 * answered)? Where it did not — a world is being made, a server is being asked — the line says so, and nothing else:
 * it changed nothing, and the console stays.
 */
export function sessionTook(c: ConsoleContext, session: ConsoleSession, took: boolean): boolean {
  if (!took) c.fail(`Not now: ${BUSY[session.screen] ?? "the session did not take it"}.`);
  return took;
}

/**
 * Ask the match for `action` and say what came of it: `done` when it was taken, `refused` when it was not — and, where
 * the answer is not known yet (the action waits for its tick, or for a server's word), that it was asked.
 */
export function askAndSay<A extends SimAction>(c: ConsoleContext, action: A, taken: (result: ActionResult<A>) => boolean, done: string, refused: string): void {
  c.ask(action, (result) => {
    if (result === undefined) c.say(`${done} (Asked: it is taken with the match's next tick.)`);
    else if (taken(result)) c.say(done);
    else c.fail(refused);
  });
}
