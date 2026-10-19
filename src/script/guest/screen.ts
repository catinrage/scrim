/** Safe custom-game HUD and shop. Plain text/data only; button commands are authenticated by the server's chat path. */
import type { Json } from "./types";
import type { Player } from "./players";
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
export interface GameScreen {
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
  readonly actions?: readonly ScreenAction[];
  readonly summary?: readonly { readonly label: string; readonly value: string }[];
}
export const screen = Object.freeze({
  /** One player's private HUD; null clears it. No DOM, HTML, external URLs or code crosses the wire. */
  set(who: Player, view: GameScreen | null): void {
    show("$screen", "owner");
    who.data.set("$screen", view === null ? undefined : { version: 1, ...view } as unknown as Json);
  },
});
