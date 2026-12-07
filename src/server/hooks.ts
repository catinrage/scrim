/**
 * The server's own hook points (M10 SC2): what a match's server decides that its sim does not step — chat is relayed
 * in real time and is nothing of the match's (server/chat.ts); a team change is judged before any action is taken
 * (server/people.ts). A hook here may act on the match only as a client's word does: by the sim's actions
 * (`sim.dispatch`), which are logged and replayed — so what these hooks decide is in a replay by its effects, and
 * they themselves are never replayed. The same machinery as the sim's (sim/hooks/list.ts): ordered, plain proposals,
 * change or cancel.
 *
 * - **chat** — a line about to be relayed (cleaned, within its budget): change its `text` (cleaned again) and
 *   whether it goes to the side alone (`team`); cancel and nobody hears it (its speaker neither).
 * - **command** — a line that begins with "!" or "/" (`!rtv`, `/knife`: SourceMod's way), before it is chat:
 *   the `command` (its first word, lower case, without the mark) and its `args`. Change `reply` — words sent to the
 *   speaker alone — and `show` (false: the line is not said in chat); cancel is `show` false. With no command hook a
 *   line that begins so is chat like any other.
 * - **teamChange** — a client asks to watch, or to play for a side (the team menu): change the `side` (a team in play;
 *   -1: the server's choice) and `watch`; refuse it in words of the hook's own by changing `refusal` — or cancel, and
 *   it is refused as TEAM_REFUSED.
 */
import { HookList, propose, type Answer, type Changes } from "../sim/hooks/list";
import type { Sim } from "../sim/sim";

/** A server hook: it reads the proposal (and may act on `sim` by its actions) and answers. */
export type ServerHook<P> = (sim: Sim, p: Readonly<P>) => Answer<P>;

/** A line of chat about to be relayed. */
export interface ChatProposal {
  /** The client's number, and its soldier (-1: none — one who watches). */
  readonly seatId: number;
  readonly soldierId: number;
  readonly name: string;
  readonly text: string;
  /** To its side alone. */
  readonly team: boolean;
}
const CHAT_CHANGES: Changes<ChatProposal> = { text: "string", team: "boolean" };

/** A chat command (see the file's comment). */
export interface CommandProposal {
  readonly seatId: number;
  readonly soldierId: number;
  readonly name: string;
  /** Its first word, lower case, without its mark ("rtv"). */
  readonly command: string;
  readonly args: readonly string[];
  /** Words sent back to the speaker alone ("": none). */
  readonly reply: string;
  /** Is the line said in chat as well? */
  readonly show: boolean;
}
const COMMAND_CHANGES: Changes<CommandProposal> = { reply: "string", show: "boolean" };

/** A client's ask to change its place (the team menu). */
export interface TeamChangeProposal {
  readonly seatId: number;
  readonly soldierId: number;
  /** The side asked for (-1: the server's choice). */
  readonly side: number;
  readonly watch: boolean;
  /** Why it is refused ("": it is not). */
  readonly refusal: string;
}
const TEAM_CHANGES: Changes<TeamChangeProposal> = { side: "int", watch: "boolean", refusal: "string" };

/** What a team change a hook cancelled is answered. */
export const TEAM_REFUSED = "This server does not let you change teams now.";

/** Every hook point of a match's server. */
export interface ServerHooks {
  readonly chat: HookList<ServerHook<ChatProposal>>;
  readonly command: HookList<ServerHook<CommandProposal>>;
  readonly teamChange: HookList<ServerHook<TeamChangeProposal>>;
}

export function createServerHooks(): ServerHooks {
  return { chat: new HookList(), command: new HookList(), teamChange: new HookList() };
}

/** The marks a command begins with. */
const COMMAND_MARKS = ["!", "/"];

/** `text` as a command — its word and its args —, or null: it is none. */
export function commandOf(text: string): { readonly command: string; readonly args: string[] } | null {
  if (!COMMAND_MARKS.includes(text[0] ?? "")) return null;
  const words = text.slice(1).split(" ").filter((w) => w !== "");
  if (words.length === 0) return null;
  return { command: words[0]!.toLowerCase(), args: words.slice(1) };
}

/** A command said by a client: what to reply to it alone, and whether the line is said in chat (null: no command hook took it). */
export function askCommand(sim: Sim, hooks: ServerHooks, who: Pick<ChatProposal, "seatId" | "soldierId" | "name">, text: string): { readonly reply: string; readonly show: boolean } | null {
  if (hooks.command.size === 0) return null;
  const said = commandOf(text);
  if (!said) return null;
  const p = propose(sim, hooks.command, { ...who, ...said, reply: "", show: true }, COMMAND_CHANGES);
  return p ? { reply: p.reply, show: p.show } : { reply: "", show: false };
}

/** An authenticated Panorama custom UI event (`!__ui`) routed through the command hook without mangling JSON whitespace. */
export function askUiCommand(
  sim: Sim,
  hooks: ServerHooks,
  who: Pick<ChatProposal, "seatId" | "soldierId" | "name">,
  event: string,
  payloadJson: string,
): void {
  if (hooks.command.size === 0) return;
  propose(sim, hooks.command, { ...who, command: "__ui", args: [event, payloadJson], reply: "", show: false }, COMMAND_CHANGES);
}

/** A line about to be relayed, as the chat hooks leave it, or null: nobody hears it. */
export function askChat(sim: Sim, hooks: ServerHooks, p: ChatProposal): Readonly<ChatProposal> | null {
  return hooks.chat.size === 0 ? p : propose(sim, hooks.chat, p, CHAT_CHANGES);
}

/** A client's ask to change its place, as the hooks leave it — the side and the watch to go on with —, or the words it is refused with. */
export function askTeamChange(sim: Sim, hooks: ServerHooks, seatId: number, soldierId: number, side: unknown, watch: boolean): { readonly side: unknown; readonly watch: boolean } | string {
  if (hooks.teamChange.size === 0) return { side, watch };
  const asked = typeof side === "number" && Number.isInteger(side) ? side : -1;
  const base: TeamChangeProposal = { seatId, soldierId, side: asked, watch, refusal: "" };
  const p = propose(sim, hooks.teamChange, base, TEAM_CHANGES);
  if (!p) return TEAM_REFUSED;
  if (p.refusal !== "") return p.refusal;
  return { side: p.side === asked ? side : p.side < 0 ? undefined : p.side, watch: p.watch };
}
