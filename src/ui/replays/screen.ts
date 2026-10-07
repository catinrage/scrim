/**
 * The Replays page (docs/plan D23), over the main menu's live scene: the
 * tapes the player's store keeps, newest first — watched, kept, shown in the
 * file manager or handed out, deleted — and the way to bring one in. This is
 * the glue: the model decides (model.ts), the view prints (view.ts), and
 * what is asked goes to the store (client/replays/store.ts), whose answers —
 * it reads files, and may take a moment — come back to the model as actions.
 *
 * It owns no device: whoever shows it hands it the actions of the keyboard
 * and the gamepad (`act`), and it reports the pointer itself. Built when
 * first asked for, and it ends with whoever made it (`dispose`).
 */
import { registerDebug } from "../../client/debug-ext";
import type { WatchedTape } from "../../client/replay-driver";
import type { ReplayStore } from "../../client/replays/store";
import type { NavAction, NavDevice } from "../kit/nav";
import type { UiSounds } from "../kit/sounds";
import { initialReplays, reduce, tapeRow, type ReplaysAction, type ReplaysData, type ReplaysEffect, type ReplaysState } from "./model";
import { ReplaysView } from "./view";

export interface ReplaysScreenOptions {
  /** The player's replays. */
  readonly store: ReplayStore;
  readonly sounds: UiSounds;
  /** Where the way back leads ("Main"), and the section's number there ("§ 04"). */
  readonly back: string;
  readonly mark: string;
  /** The shot harness's page: nothing animates. */
  readonly still: boolean;
  /** The page asks to be closed. */
  close(): void;
  /** Watch a tape in the place of whatever runs. False: the session has no use for it now. */
  watch(tape: WatchedTape): boolean;
}

export class ReplaysScreen {
  private state: ReplaysState = initialReplays();
  private readonly data: ReplaysData;
  private readonly view: ReplaysView;
  private readonly offDebug: () => void;
  /** Raised as the page is shown and hidden: an answer that comes for a page since taken away says nothing. */
  private showing = 0;
  private disposed = false;

  constructor(
    parent: HTMLElement,
    private readonly o: ReplaysScreenOptions,
  ) {
    const store = o.store;
    this.data = {
      ...store.can,
      get fleeting() {
        return store.fleeting;
      },
      get bound() {
        return store.bound;
      },
    };
    this.view = new ReplaysView(parent, this.data, { back: o.back, mark: o.mark }, { act: (a) => this.apply(a), back: () => this.act("back") });
    this.offDebug = registerDebug("replayList", {
      /** The page's state: its tapes by name, the row and the action in focus, a question asked, what it says. */
      state: () => ({ open: this.open, tapes: this.state.tapes?.map((t) => t.name) ?? null, focus: this.state.focus, act: this.state.act, asking: this.state.modal !== null, busy: this.state.busy, said: this.state.said?.text ?? "" }),
      /** An action, as a device would give it. */
      act: (action: NavAction) => this.act(action),
      /** An action, as a control of the page would report it. */
      dispatch: (action: ReplaysAction) => this.apply(action),
    });
  }

  get open(): boolean {
    return this.view.shown;
  }

  /** Show the page: the tapes as they were last listed at once, and as the store has them now as soon as it answers. */
  show(): void {
    if (this.disposed) return;
    this.showing++;
    this.state = { ...initialReplays(), tapes: this.o.store.known.length > 0 ? this.o.store.known : null };
    this.view.render(this.state);
    this.view.show(this.o.still);
    // (Shown: the row in focus can take the keyboard's focus.)
    this.view.render(this.state);
    void this.list();
  }

  hide(): void {
    this.showing++;
    this.view.hide();
  }

  /** A device's action. */
  act(action: NavAction): void {
    if (this.open) this.apply({ type: "nav", action });
  }

  setDevice(device: NavDevice): void {
    this.view.setDevice(device);
    if (this.open) this.view.render(this.state);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.showing++;
    this.offDebug();
    this.view.dispose();
  }

  private apply(action: ReplaysAction): void {
    if (this.disposed || !this.open) return;
    const step = reduce(this.state, action, this.data);
    this.state = step.state;
    for (const effect of step.effects) this.carryOut(effect);
    // (The page may have been closed by one of them.)
    if (this.open) this.view.render(this.state);
  }

  private carryOut(effect: ReplaysEffect): void {
    const o = this.o;
    if (effect.type === "sound") return void o.sounds.play(effect.sound);
    if (effect.type === "close") return o.close();
    void this.ask(effect);
  }

  /** The store's list, as it stands now. */
  private async list(): Promise<void> {
    const showing = this.showing;
    const tapes = await this.o.store.list().catch(() => []);
    if (showing === this.showing) this.apply({ type: "listed", tapes });
  }

  /** Something asked of the store: its answer is said, and the list read again where it changed. */
  private async ask(effect: Exclude<ReplaysEffect, { type: "sound" } | { type: "close" }>): Promise<void> {
    const showing = this.showing;
    const store = this.o.store;
    const title = (name: string): string => {
      const tape = this.state.tapes?.find((t) => t.name === name);
      return tape ? tapeRow(tape).title : "The replay";
    };
    let said = "";
    let alarm = false;
    /** The tape the focus goes to once the list is read again. */
    let at: string | undefined;
    const refuse = (text: string): void => {
      said = text;
      alarm = true;
    };
    try {
      if (effect.type === "watch") {
        const tape = await store.open(effect.name);
        if (showing !== this.showing) return;
        if (tape.refused !== undefined) refuse(tape.refused);
        // (The session takes it from here: the curtain, and the menu's end. The page stays as it is until then.)
        else if (this.o.watch(tape)) return;
        else refuse("It cannot be played right now.");
      } else if (effect.type === "keep") {
        const kept = await store.keep(effect.name, effect.kept);
        if (!kept) refuse("That replay is no longer there.");
        else {
          at = kept.name;
          said = effect.kept ? `${title(effect.name)} is kept until you delete it.` : `${title(effect.name)} is one of those kept by themselves again.`;
        }
      } else if (effect.type === "reveal") {
        if (!(await store.reveal(effect.name))) refuse("Its file could not be shown.");
      } else if (effect.type === "export") {
        if (await store.export(effect.name)) said = `Exported as ${effect.name}.`;
        else refuse("It could not be exported.");
      } else if (effect.type === "remove") {
        if (!(await store.remove(effect.name))) refuse("It could not be deleted.");
      } else {
        const brought = await store.import();
        if (brought?.refused !== undefined) refuse(brought.refused);
        else if (brought) {
          at = brought.name;
          said = `Imported: ${tapeRow(brought).title}.`;
        }
      }
    } catch (err) {
      refuse(err instanceof Error ? err.message : String(err));
    }
    if (showing !== this.showing) return;
    if (effect.type !== "watch" && effect.type !== "reveal" && effect.type !== "export") this.apply({ type: "listed", tapes: await store.list().catch(() => []), ...(at !== undefined ? { at } : {}) });
    if (showing === this.showing) this.apply({ type: "said", text: said, alarm });
  }
}
