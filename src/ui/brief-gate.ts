/**
 * When a game's brief comes up by itself (ui/mode-brief.ts; the owner, 2026-10-24: "when the player first plays
 * them"): the first time the player plays the game — its brief not yet shown (client/brief-memory.ts) —, once the
 * match is on screen and nothing else is up over it, a moment after the curtain has lifted. Only on a page a player
 * came to through its main menu (`auto`): a page that names its match in its address (a harness's, a developer's)
 * opens on the match as it is, as the shot harness's does; there, as everywhere, its key shows it.
 *
 * `MatchBriefs` is a match's: its brief, its gate and its key, for the screens over the match (ui/match-screens.ts).
 */
import { BriefMemory } from "../client/brief-memory";
import { browserStorage } from "../client/config/store";
import { briefOf, type ModeBrief } from "../client/looks/mode-briefs";
import { isBindable, type Bindings } from "../core/bindings";
import { actionKey } from "./key-labels";
import { nextLayer, type Layer } from "./layers";
import type { BriefScreen } from "./mode-brief";
import { menuRequested } from "./shell/gate";

/** Seconds of the match on screen, with nothing over it, before the brief comes up by itself (the curtain's fade first). */
export const BRIEF_AFTER = 0.8;

export class BriefGate {
  /** It is still to come up by itself. */
  private due: boolean;
  private waited = 0;

  constructor(
    private readonly brief: ModeBrief | null,
    private readonly memory: BriefMemory,
    auto: boolean,
  ) {
    this.due = auto && brief !== null && !memory.has(brief.id);
  }

  /** Once a frame: does the brief come up by itself now? `clear`: the match is on screen, nothing over it. */
  update(clear: boolean, realDt: number): boolean {
    if (!this.due) return false;
    this.waited = clear ? this.waited + realDt : 0;
    return this.waited >= BRIEF_AFTER;
  }

  /** The brief was shown (by itself, or by its key): it is not to come up by itself again. */
  shown(): void {
    this.due = false;
    if (this.brief) this.memory.add(this.brief.id);
  }
}

/** What the briefs of a match ask of the screens that show them (ui/match-screens.ts). */
export interface BriefsHost {
  /** The screen it is shown on. */
  readonly screen: BriefScreen;
  /** The player's bindings now: what a note's key caps print. */
  bindings(): Bindings;
  /** The layer up, and the one after its key (ui/layers.ts `nextLayer`), given as the HUD would. */
  layer(): Layer;
  toggle(): void;
}

/**
 * A match's brief: which (null: its mode has none, or the match is watched, not played), when it comes up by itself
 * (`BriefGate`, remembered in the page's storage — never on the shot harness's page), and its key.
 */
export class MatchBriefs {
  readonly brief: ModeBrief | null;
  private readonly gate: BriefGate;

  constructor(
    mode: string | null,
    o: { readonly still: boolean },
    private readonly host: BriefsHost,
  ) {
    this.brief = mode === null ? null : briefOf(mode);
    const memory = new BriefMemory(o.still ? null : browserStorage());
    this.gate = new BriefGate(this.brief, memory, !o.still && typeof location !== "undefined" && menuRequested(new URLSearchParams(location.search)));
  }

  /** The match has a brief to show (its key is on the HUD's reminder). */
  get has(): boolean {
    return this.brief !== null;
  }

  /** Once a frame: its key (`pressed`) puts it up or away; else it comes up by itself once (`playing`: the match on screen). */
  update(pressed: boolean, playing: boolean, realDt: number): void {
    if (pressed) this.toggle(false);
    else if (this.gate.update(playing && this.host.layer() === "none", realDt)) this.toggle(true);
  }

  /** Up over play and over the results (`first`: by itself), and away again if it is up. Nothing in a mode with none. */
  private toggle(first: boolean): void {
    if (!this.brief) return;
    const layer = this.host.layer();
    if (layer !== "brief" && nextLayer(layer, "brief") === "brief") {
      const bindings = this.host.bindings();
      this.host.screen.show(this.brief, { first, key: (k) => (isBindable(k) ? actionKey(bindings, k) : k) });
      this.gate.shown();
    }
    this.host.toggle();
  }
}
