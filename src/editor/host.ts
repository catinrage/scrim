/**
 * Bridges Scrim's In-Game Map Editor with the page's Session (src/main.ts):
 * supports opening instantly via `?editor` (lazy-booting WebGL on Test Play or
 * Main Menu) as well as opening over the Main Menu from Play -> Custom.
 */
import type { Game } from "../client/game";
import type { Session } from "../client/session/session";
import type { MatchPlan } from "../client/session/spec";
import { MAPS } from "../maps";
import type { MapDef } from "../sim/map-types";
import type { KitToasts } from "../ui/kit/toast";
import { MapEditor } from "./editor";

export interface EditorHostOptions {
  /** Boot the WebGL renderer and Session on demand (used when launched directly via `?editor`). */
  bootSession(plan: MatchPlan | null): Promise<void>;
}

export class EditorHost {
  private editor: MapEditor | null = null;
  private session: Session | null = null;
  private toasts: KitToasts | null = null;
  private booting = false;

  constructor(private readonly opts: EditorHostOptions) {}

  get isOpen(): boolean {
    return this.editor?.open === true;
  }

  /** Attach the live Session and Toasts once booted. */
  attach(session: Session, toasts: KitToasts): void {
    this.session = session;
    this.toasts = toasts;
  }

  /** Notify when a new world starts (clears Test Play return bar if player returned to menu via pause). */
  onMatch(game: Game): void {
    if (game.backdrop && this.editor?.inTestPlay) this.editor.clearTestPlay();
  }

  /** Open the editor overlay, optionally loading a shipped map by id (`?editor=dust-yard`). */
  open(mapId?: string | null): void {
    const initialMap: MapDef | undefined = mapId ? MAPS.find((m) => m.id === mapId) : undefined;
    if (!this.editor) {
      this.editor = new MapEditor({
        ...(initialMap ? { initialMap } : {}),
        onTestPlay: (def, mode, bots) => this.launchTestPlay(def, mode, bots),
        onReturnFromTestPlay: () => {
          this.session?.leave();
        },
        onExitToMenu: () => this.exitToMenu(),
        onToast: (title, text) => this.toasts?.show({ title, text, seconds: 4 }),
      });
    } else if (initialMap) {
      this.editor.state.loadFromMapDef(initialMap);
    }
    this.editor.show();
  }

  private launchTestPlay(def: MapDef, mode: string, bots: readonly number[]): void {
    const plan: MatchPlan = {
      map: def,
      mode,
      bots: [...bots],
      settings: { botsAi: true },
      record: false,
    };
    if (this.session) {
      this.session.play(plan);
      return;
    }
    if (this.booting) return;
    this.booting = true;
    document.getElementById("loading")?.removeAttribute("hidden");
    void this.opts.bootSession(plan).finally(() => {
      this.booting = false;
    });
  }

  private exitToMenu(): void {
    if (this.session) {
      if (this.session.screen !== "menu") this.session.leave();
      return;
    }
    if (this.booting) return;
    this.booting = true;
    document.getElementById("loading")?.removeAttribute("hidden");
    void this.opts.bootSession(null).finally(() => {
      this.booting = false;
    });
  }
}
