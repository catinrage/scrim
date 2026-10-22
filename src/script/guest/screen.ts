/** Safe custom-game HUD and shop. Plain text/data only; button commands are authenticated by the server's chat path. */
import type { Json } from "./types";
import type { Player } from "./players";
import { widgets } from "./_widgets";
import { show } from "./store";

export interface ScreenOffer {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
  readonly group: string;
  readonly price: number;
  /** A bundled item id, for its existing icon. */
  readonly item?: string;
  /** Why the purchase is unavailable. Empty or absent: available. */
  readonly locked?: string;
  /** Talent node required by this offer; shown as a link into the tree. */
  readonly talent?: string;
}
export interface ScreenTalent {
 readonly id:string;readonly name:string;readonly detail:string;readonly branch:string;
 readonly tier:number;readonly lane:number;readonly rank:number;readonly max:number;readonly price:number;
 readonly requires:readonly string[];readonly any?:boolean;readonly locked:string;
 readonly talent?:string;
}
export interface ScreenTree {
 readonly points:number;readonly command:string;readonly nodes:readonly ScreenTalent[];
 readonly currency?:string;
 readonly branches:readonly {readonly id:string;readonly name:string;readonly color:string;readonly detail:string}[];
 readonly stats:readonly {readonly label:string;readonly value:string}[];
}
export interface ScreenAction {
  readonly label: string;
  /** A registered chat command, beginning ! or /. Scripts must validate its caller and phase. */
  readonly command: string;
}
export interface ScreenMarker {
  readonly x: number; readonly y: number; readonly label: string;
  readonly kind: "supply" | "breach" | "uplink";
}
export type ScreenCreature = {readonly id:string;readonly unlocked:false} | {
  readonly id:string;readonly unlocked:true;readonly name:string;readonly actor:string;readonly description:string;
  readonly firstWave:number;readonly traits:readonly string[];readonly strengths:readonly string[];readonly weaknesses:readonly string[];
  readonly stats:readonly {readonly label:string;readonly value:string}[];readonly kit:readonly string[];
};
export interface ScreenSquadItem{readonly uid:number;readonly item:string;readonly name:string;readonly mag:number;readonly reserve:number;readonly count:number;readonly held:boolean}
export interface ScreenSquad{
 readonly title:string;readonly command:string;readonly cost:number;readonly limit:number;readonly used:number;readonly losses:number;
 readonly hireLocked:string;readonly commandLocked:string;readonly owner:number;readonly x:number;readonly y:number;
 readonly inventory:readonly ScreenSquadItem[];
 readonly units:readonly {readonly id:number;readonly name:string;readonly commander:string;readonly owned:boolean;readonly hp:number;readonly hpMax:number;readonly x:number;readonly y:number;readonly order:string;readonly targetX:number;readonly targetY:number;readonly items:readonly ScreenSquadItem[]}[];
}
export interface GameScreen {
  /** A discovered creature's actual actor and authored counterplay; undiscovered entries carry only an opaque id. */
  readonly bestiary?:{readonly cleared:number;readonly entries:readonly ScreenCreature[]};
  /** World-space guidance and beacons. Never HTML or shader code. */
  readonly markers?: readonly ScreenMarker[];
  readonly title: string;
  readonly phase: "prepare" | "active" | "over";
  readonly stage: number;
  readonly stageLabel: string;
  readonly remaining: number;
  readonly total: number;
  readonly deadline: number;
  readonly balance: number;
  readonly currency: string;
  readonly objective: string;
  readonly notice?: { readonly serial: number; readonly text: string; readonly tone: "good" | "danger" | "neutral" };
  /** Known bundled cues only; unknown names are silent. Serial changes play once, including repeated cue types. */
  readonly cue?: { readonly serial: number; readonly id: string };
  readonly shop?: { readonly title: string; readonly command: string; readonly offers: readonly ScreenOffer[] };
  readonly tree?:ScreenTree;
  readonly upgrades?:ScreenTree;
  readonly actions?: readonly ScreenAction[];
  readonly summary?: readonly { readonly label: string; readonly value: string }[];
  /** Owner-scoped NPC roster, equipment and validated command controls, available during active play too. */
  readonly squad?:ScreenSquad;
}
export const screen = Object.freeze({
  ...widgets,
  /** One player's private HUD; null clears it. No DOM, HTML, external URLs or code crosses the wire. */
  set(who: Player, view: GameScreen | null): void {
    show("$screen", "owner");
    who.data.set("$screen", view === null ? undefined : { version: 1, ...view } as unknown as Json);
  },
});
