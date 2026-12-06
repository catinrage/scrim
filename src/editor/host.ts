/**
 * Bridges Scrim Hammer (Live WebGL2 Map Editor) with the page's `Session`
 * (`src/main.ts`): supports booting directly into a live lit WebGL2 map via
 * `?editor` or `?editor=<mapId>`, opening from Main Menu, launching one-click
 * `F5` Test Play, and returning seamlessly (`F9`) to the exact Hammer state.
 */
import type { Game, GameOptions } from "../client/game";
import type { Session } from "../client/session/session";
import type { MatchPlan } from "../client/session/spec";
import type { MapDef } from "../sim/map-types";
import type { KitToasts } from "../ui/kit/toast";
import { MapEditor } from "./editor";
import { resolveEditorMap } from "./palette";

/** Optional target passed when opening Scrim Hammer (a built-in map id, or a Custom Game package + its map). */
export type EditorOpenTarget = string | null | undefined | { readonly pkgName?: string | null; readonly map?: MapDef; readonly mapId?: string | null };
export class EditorHost {
  private editor: MapEditor | null = null;
  private session: Session | null = null;
  private toasts: KitToasts | null = null;
  private pendingShowAfterReady = false;
  private reopeningFromTestPlay = false;

  get isOpen(): boolean {
    return this.editor?.open === true;
  }

  /**
   * Prepare the editor before `Session.boot()` when launched via `?editor` or
   * `?editor=<mapId>`. Returns the initial editor backdrop spec for `Session`.
   */
  prepareBoot(mapId?: string | null): { readonly options: GameOptions; readonly prepare: (game: Game) => void } {
    const ed = this.ensureEditor(mapId);
    this.pendingShowAfterReady = true;
    return ed.bootWorldSpec();
  }

  /** Attach the live Session and Toasts once created. */
  attach(session: Session, toasts: KitToasts): void {
    this.session = session;
    this.toasts = toasts;
    this.editor?.attachSession(session);
  }

  /** Called by `Session.onReady(first)` once the first WebGL2 frame has landed. */
  onSessionReady(first: boolean): void {
    if (!first || !this.pendingShowAfterReady || !this.editor) return;
    this.pendingShowAfterReady = false;
    this.editor.show(false);
  }

  /** Notify when a new world starts (clears Test Play bar or reopens Hammer seamlessly after `F9`). */
  onMatch(game: Game): void {
    if (game.backdrop && this.reopeningFromTestPlay && this.editor) {
      this.reopeningFromTestPlay = false;
      this.editor.show(false);
      return;
    }
    if (game.backdrop && this.editor?.inTestPlay) {
      this.editor.clearTestPlay();
    }
  }

  /** Open Scrim Hammer over the live WebGL2 session (e.g. from Main Menu -> Custom -> Map Editor). */
  open(target?: EditorOpenTarget): void {
    const isObj = target !== null && typeof target === "object";
    const mapId = isObj ? target.mapId : target;
    const mapDef = isObj ? target.map : undefined;
    const pkgName = isObj ? (target.pkgName ?? null) : null;
    const ed = this.ensureEditor(mapId);
    ed.bindPackage(pkgName);
    if (mapDef) ed.loadMapDef(mapDef);
    else if (mapId) ed.loadMapDef(resolveEditorMap(mapId));
    ed.show(true);
  }

  private ensureEditor(mapId?: string | null): MapEditor {
    if (this.editor) return this.editor;
    const initialMap: MapDef = resolveEditorMap(mapId);
    this.editor = new MapEditor({
      initialMap,
      onTestPlay: (def, mode, bots) => this.launchTestPlay(def, mode, bots),
      onReturnFromTestPlay: (options, prepare) => this.returnFromTestPlay(options, prepare),
      onExitToMenu: () => this.exitToMenu(),
      onToast: (title, text) => this.toasts?.show({ title, text, seconds: 4 }),
    });
    if (this.session) this.editor.attachSession(this.session);
    return this.editor;
  }

  private launchTestPlay(def: MapDef, mode: string, bots: readonly number[]): void {
    const plan: MatchPlan = {
      map: def,
      mode,
      bots: [...bots],
      settings: { botsAi: true },
      record: false,
    };
    this.session?.play(plan);
  }

  private returnFromTestPlay(options: GameOptions, prepare: (game: Game) => void): void {
    if (!this.session) return;
    this.reopeningFromTestPlay = true;
    if (!this.session.leaveToEditor(options, prepare)) {
      this.reopeningFromTestPlay = false;
      this.editor?.show(true);
    }
  }

  private exitToMenu(): void {
    if (!this.session) return;
    if (this.session.screen !== "menu") {
      this.session.leave();
      return;
    }
    this.session.exitEditor();
  }
}
