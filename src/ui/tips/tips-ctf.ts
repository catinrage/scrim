/**
 * Capture the Flag's loading tips (ui/tips/tips.ts takes them in): each true of the game as it is, the code it speaks of
 * named beside it. A tip about something that changes is changed with it.
 */
import { CTF_MODE } from "../../sim/ctf/types";
import type { Tip } from "./deck";

const CTF = [CTF_MODE] as const;

/** Capture the Flag (sim/teams/mode-ctf.ts; sim/ctf/, sim/content/ctf.ts). */
export const CTF_TIPS: readonly Tip[] = [
  // sim/ctf/flag.ts: taken by an enemy's touch at the stand; captured on its carrier's own base while his own flag is home
  { id: "ctf-capture", modes: CTF, text: "Touch the enemy's flag on its stand to take it, and bring it to your base. It only counts while your own flag is home." },
  // sim/content/ctf.ts FLAG (droppable: false) and FLAG_BURDEN (speed 0.95); sim/ctf/flag.ts: the carrier keeps its kit
  { id: "ctf-carrier", modes: CTF, text: "The flag's carrier keeps every weapon but runs 5 % slower, and cannot drop it: only a death parts them." },
  // sim/content/ctf.ts FLAG.returnTime (20 s); sim/ctf/flag.ts: its own side's touch returns it, an enemy's takes it again
  { id: "ctf-return", modes: CTF, text: "A dropped flag goes home after 20 s, or at once when one of its own side touches it. An enemy's touch takes it again." },
  // sim/content/ctf.ts CTF_OPTIONS (respawn 5, overtime 180); sim/teams/modes.ts `hurry`; sim/ctf/spawn.ts
  { id: "ctf-respawn", modes: CTF, text: "The dead wait 5 s, and {respawn} cannot hurry it. They come back at the spawn point farthest from any enemy." },
  // sim/ctf/match.ts: level at the clock, overtime until the next capture, else a draw
  { id: "ctf-overtime", modes: CTF, text: "Level when the clock runs out, the match goes to three minutes of overtime: the next capture wins it." },
];
