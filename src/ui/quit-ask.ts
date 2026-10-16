/**
 * The question asked before the app closes: the main menu's Quit and the pause
 * menu's ask "Quit Scrim?" first (the kit's confirm: ui/kit/modal.ts), with
 * Cancel in focus — Enter on it, Escape, Backspace or a gamepad's B keep the
 * player where it was; Quit, chosen, closes the app. Left and right (and up and
 * down) walk the answers, the pointer points and clicks them.
 *
 * The console's `quit` asks nothing: as CS's console does, a typed command is
 * meant (client/console/commands/session.ts).
 *
 * The pure half (`askQuit`, `quitNav`, `quitAnswer`, `quitPoint`, `quitView`)
 * decides; `QuitConfirm` holds the question for a screen and prints it.
 */
import { KitModal, type ModalView } from "./kit/modal";
import type { NavAction } from "./kit/nav";
import type { UiSound } from "./kit/sounds";

/** The answers, in their order on the screen. */
export const QUIT_ANSWER = { quit: 0, cancel: 1 } as const;

/** A question up: the answer in focus, and whether it is asked over a match (it says the match is left). */
export interface QuitAsk {
  readonly focus: number;
  readonly match: boolean;
}

/** What an input did: the question as it stands now (null: put away), a sound, and whether the app is to close. */
export interface QuitStep {
  readonly ask: QuitAsk | null;
  readonly sound: UiSound | null;
  readonly quit: boolean;
}

/** The question, asked: Cancel in focus. */
export const askQuit = (match = false): QuitAsk => ({ focus: QUIT_ANSWER.cancel, match });

const stay = (ask: QuitAsk | null, sound: UiSound | null = null): QuitStep => ({ ask, sound, quit: false });

/** Answer `at` is chosen: Quit closes the app, anything else puts the question away. */
export function quitAnswer(_ask: QuitAsk, at: number): QuitStep {
  return at === QUIT_ANSWER.quit ? { ask: null, sound: "confirm", quit: true } : stay(null, "back");
}

/** The pointer is over answer `at`: it takes the focus. */
export function quitPoint(ask: QuitAsk, at: number): QuitStep {
  if ((at !== QUIT_ANSWER.quit && at !== QUIT_ANSWER.cancel) || at === ask.focus) return stay(ask);
  return stay({ ...ask, focus: at }, "move");
}

/** A device's action. */
export function quitNav(ask: QuitAsk, action: NavAction): QuitStep {
  if (action === "left" || action === "right" || action === "up" || action === "down") {
    const to = action === "left" || action === "up" ? QUIT_ANSWER.quit : QUIT_ANSWER.cancel;
    return to === ask.focus ? stay(ask, "deny") : stay({ ...ask, focus: to }, "move");
  }
  if (action === "accept") return quitAnswer(ask, ask.focus);
  if (action === "back") return quitAnswer(ask, QUIT_ANSWER.cancel);
  return stay(ask);
}

/** The question as the kit prints it (null: none is asked). */
export function quitView(ask: QuitAsk | null): ModalView | null {
  if (!ask) return null;
  return {
    note: ask.match ? "Paused" : "Main",
    title: "Quit Scrim?",
    text: ask.match ? "You will leave the match, and Scrim will close." : "Scrim will close.",
    answers: [
      { id: "quit", label: "Quit" },
      { id: "cancel", label: "Cancel" },
    ],
    focus: ask.focus,
  };
}

export interface QuitConfirmOptions {
  /** Close the app. */
  quit(): void;
  sound(sound: UiSound): void;
  /** The keyboard's focus may go to the answer in focus (not while the pointer is the device in hand). */
  grab(): boolean;
  /** The question was put away without quitting: the screen under it takes the focus again. */
  closed?(): void;
  /** The screen it is asked over: `is-asking` while it is up (its rows rest behind the question). */
  readonly page?: HTMLElement;
}

/** The question, held for a screen: its modal goes in the screen's root (`modal.root`). */
export class QuitConfirm {
  readonly modal: KitModal;
  private ask: QuitAsk | null = null;

  constructor(private readonly o: QuitConfirmOptions) {
    this.modal = new KitModal({ point: (at) => this.step(this.ask && quitPoint(this.ask, at)), press: (at) => this.step(this.ask && quitAnswer(this.ask, at)) });
  }

  /** Is the question up? */
  get open(): boolean {
    return this.ask !== null;
  }

  /** What is asked now (null: nothing) — tests and debug helpers. */
  get asked(): QuitAsk | null {
    return this.ask;
  }

  /** Ask (`match`: over a match). */
  show(match = false): void {
    this.ask = askQuit(match);
    this.print();
  }

  /** Put it away without an answer (the screen under it went). */
  hide(): void {
    if (!this.ask) return;
    this.ask = null;
    this.print();
  }

  /** A device's action: true when the question took it (it is up). */
  act(action: NavAction): boolean {
    if (!this.ask) return false;
    this.step(quitNav(this.ask, action));
    return true;
  }

  private step(step: QuitStep | null): void {
    if (!step || !this.ask) return;
    const changed = step.ask !== this.ask;
    this.ask = step.ask;
    if (step.sound) this.o.sound(step.sound);
    if (changed) this.print();
    if (step.quit) this.o.quit();
    else if (!this.ask) this.o.closed?.();
  }

  private print(): void {
    this.modal.render(quitView(this.ask), this.o.grab());
    this.o.page?.classList.toggle("is-asking", this.ask !== null);
  }
}
