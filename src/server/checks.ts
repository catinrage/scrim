/**
 * What a client says is never trusted (server/match-server.ts): the shapes its messages are held to before anything
 * is done with them. What a command's record holds is the sim's to check (sim/command.ts `sanitizeCommand`).
 */
import { COMMANDS_MOST, type TickCommands } from "../net/protocol";

export const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Is `v` a tick's commands as a message carries them: pairs of a soldier's id and a record? (What the record holds is the sim's to check.) */
export function isCommands(v: unknown): v is TickCommands {
  if (!Array.isArray(v) || v.length > COMMANDS_MOST) return false;
  for (const pair of v) if (!Array.isArray(pair) || !Number.isInteger(pair[0]) || !isRecord(pair[1])) return false;
  return true;
}
