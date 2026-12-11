/**
 * What a client says is never trusted (server/match-server.ts): the shapes its messages are held to before anything
 * is done with them. What a command's record holds is the sim's to check (sim/command.ts `sanitizeCommand`).
 */
import { COMMANDS_MOST, type TickCommands } from "../net/protocol";
import type { Command } from "../sim/command";

/** The most over-budget refused action answers held for one seat while no state is sent (e.g. while paused). */
export const ANSWERS_MOST = 64;

export const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Strip server-only fields (`steps`, `rewind`) from a client-supplied command record. */
export function stripClientCommand<T extends Record<string, unknown>>(c: T): T {
  if (!("steps" in c) && !("rewind" in c)) return c;
  const { steps: _steps, rewind: _rewind, ...rest } = c;
  return rest as T;
}

/** A tick's commands with server-only fields (`steps`, `rewind`) stripped from every record (zero allocation when clean). */
export function stripTickCommands(commands: TickCommands): TickCommands {
  let out: [number, Command][] | null = null;
  for (let i = 0; i < commands.length; i++) {
    const [id, c] = commands[i]!;
    if (!isRecord(c) || (!("steps" in c) && !("rewind" in c))) {
      if (out) out.push([id, c]);
      continue;
    }
    if (!out) out = commands.slice(0, i).map(([k, v]) => [k, v]);
    out.push([id, stripClientCommand(c as unknown as Record<string, unknown>) as unknown as Command]);
  }
  return out ?? commands;
}

/** Is `v` a tick's commands as a message carries them: pairs of a soldier's id and a record? Strips server-only fields (`steps`, `rewind`) when mutable. */
export function isCommands(v: unknown): v is TickCommands {
  if (!Array.isArray(v) || v.length > COMMANDS_MOST) return false;
  for (const pair of v) if (!Array.isArray(pair) || pair.length !== 2 || !Number.isSafeInteger(pair[0]) || pair[0] < 0 || !isRecord(pair[1])) return false;
  for (let i = 0; i < v.length; i++) {
    const pair = v[i] as unknown[];
    const rec = pair[1] as Record<string, unknown>;
    if (!("steps" in rec) && !("rewind" in rec)) continue;
    const clean = stripClientCommand(rec);
    if (!Object.isFrozen(pair)) pair[1] = clean;
    else if (!Object.isFrozen(v)) (v as unknown[])[i] = [pair[0], clean];
  }
  return true;
}
