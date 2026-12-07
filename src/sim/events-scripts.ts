/**
 * The events of scripts (M10 SC3: src/script/), part of the sim's event map (sim/events.ts: `SimEventMap` extends
 * this — that file is as long as a module may be).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface ScriptEvents {
  /**
   * Words a script says (src/script/guest/chat.ts, `Player.tell`, `centerPrint`): `kind` — a line of chat ("chat"),
   * words in the middle of the screen ("center"), a line of the feed ("feed") —, to the player of soldier `to` alone
   * (-1: not one), else to team `team`'s (-1: everyone). An event of the tick, so a replay says it again; the client
   * shows it (ui/script-words.ts). `script` is the script's id.
   */
  scriptSay: { script: string; kind: string; text: string; to: number; team: number };
  /** Bounded cosmetic presentation, with explicit script-selected recipients. */
  scriptMedia: { script:string;kind:string;id:string;x:number;y:number;z:number;volume:number;scale:number;to:number;team:number;
    // appended (hero games): an effect's colour (0xrrggbb, sRGB; absent: its recipe's own) and the far end of a line (a trail, a beam)
    color?:number;tx?:number;ty?:number;
    // appended (Track 3: data-driven custom VFX): far end height (m) and orientation angle (rad)
    tz?:number;angle?:number };
}
