/**
 * The join screen (docs/plan M8a; the session's `JoinPort.show`,
 * client/session/session.ts): what stands over the page while a server
 * elsewhere is asked for its match, and when that failed — the kit's confirm
 * (ui/kit/modal.ts), the page stepping back behind its sheet of ink:
 *
 *   connecting   "Connecting" over the address, and the way to give up
 *   starting     a game this page hosts is being started (the desktop app
 *                starts its server): the same, under "Host a game"
 *   failed       what went wrong in a few words, why in a sentence the
 *                player can act on, and the ways on: again, or the menu
 *   pick         the server's match is shown, and has sides: which the
 *                player plays for (ui/shell/pick-screen.ts: its own tiles)
 *
 * It is the page's (one element for its life, over everything but the error
 * screen), and while it is up it has its own devices: the keyboard (heard
 * before anything else on the page: ui/kit/nav.ts), the pointer, and a
 * gamepad read off the pad itself — whatever runs behind it has no input
 * meanwhile, and there may be nothing behind it at all (a page that opened
 * with a server's address).
 *
 * While it waits (connecting, starting) a tip shows in the page's margin, a
 * general one: the server's mode is not known yet (ui/tips/tip-line.ts).
 *
 * `joinView` is the pure half: what the session says, as the modal prints it.
 */
import type { Action } from "../../core/input";
import type { JoinView } from "../../client/session/session";
import { el } from "../dom";
import { KitModal, type ModalView } from "../kit/modal";
import { firstPad, NavDevices, type NavAction } from "../kit/nav";
import type { UiSound } from "../kit/sounds";
import { TipLine, type TipLineOptions } from "../tips/tip-line";
import { pickModal, pickOptions, PickPanel, pickStep } from "./pick-screen";

/** An answer of the join screen: give up, try again, or go to the menu. */
export type JoinAnswer = "cancel" | "retry" | "leave";

/** What the modal prints for `view` (null: nothing), with the answer `focus` in focus. */
export function joinView(view: JoinView | null, focus: number): ModalView | null {
  if (!view) return null;
  if (view.kind === "connecting") return { note: "Join a server", title: "Connecting", text: view.message ?? `Asking ${view.address} for its match.`, answers: [{ id: "cancel", label: "Cancel" }], focus: 0 };
  if (view.kind === "starting") return { note: "Host a game", title: "Starting", text: "Starting the server for your game.", answers: [{ id: "cancel", label: "Cancel" }], focus: 0 };
  // (The pick has tiles of its own: this is what it says, for whoever reads the screen and not the page.)
  if (view.kind === "pick") return pickModal(view, focus);
  const retryLabel = view.canReconnect ? "Reconnect" : "Try again";
  const answers = [{ id: "retry", label: retryLabel }, ...(view.leave ? [{ id: "leave", label: "Main menu" }] : [])];
  const text = view.canReconnect ? `${view.failure.message} Your seat is held on the server — click Reconnect to reclaim it.` : view.failure.message;
  return { note: view.hosting ? "Host a game" : `Join a server · ${view.address}`, title: view.failure.title, text, answers, focus: Math.min(answers.length - 1, Math.max(0, focus)), alarm: true };
}

/** A gamepad's d-pad, A and B as a menu's buttons, read off the pad itself (the standard mapping): each as it goes down. */
const PAD: Readonly<Partial<Record<Action, number>>> = { menuUp: 12, menuDown: 13, menuLeft: 14, menuRight: 15, menuAccept: 0, menuBack: 1 };

class PadButtons {
  private held = new Set<number>();
  private down = new Set<number>();

  /** Read the pad: what went down since the last read is `pressed` until the next. */
  poll(): void {
    const pad = firstPad();
    const now = new Set<number>();
    const down = new Set<number>();
    if (pad) {
      for (const button of Object.values(PAD)) {
        if (button === undefined || !pad.buttons[button]?.pressed) continue;
        now.add(button);
        if (!this.held.has(button)) down.add(button);
      }
    }
    this.held = now;
    this.down = down;
  }

  pressed(action: Action): boolean {
    const button = PAD[action];
    return button !== undefined && this.down.has(button);
  }
}

export interface JoinScreenOptions {
  /** The interface's sounds (none: silent). */
  readonly sound?: (sound: UiSound) => void;
  /** The tips shown while it waits (none: no tips). */
  readonly tips?: TipLineOptions;
}

export class JoinScreen {
  readonly root: HTMLElement;
  private readonly modal: KitModal;
  /** The team pick's tiles (in the place of the confirm, while a side is to be picked). */
  private readonly pick: PickPanel;
  private readonly nav: NavDevices;
  private readonly pad = new PadButtons();
  private readonly tip: TipLine | null;
  private view: JoinView | null = null;
  private focus = 0;
  private polling = false;
  private last = 0;

  constructor(
    parent: HTMLElement,
    private readonly o: JoinScreenOptions = {},
  ) {
    this.root = el("div", "kit join-screen");
    this.root.id = "join";
    this.root.dataset.nav = "keys";
    this.root.hidden = true;
    this.modal = new KitModal({ point: (answer) => this.point(answer), press: (answer) => this.press(answer) });
    this.pick = new PickPanel({ point: (option) => this.point(option), press: (option) => this.press(option) });
    this.root.append(this.modal.root, this.pick.root);
    this.tip = o.tips ? new TipLine(this.root, o.tips) : null;
    parent.append(this.root);
    this.nav = new NavDevices({
      act: (action) => this.act(action),
      device: (device) => {
        this.root.dataset.nav = device;
        if (this.view?.kind === "pick") this.render();
      },
      live: () => this.view !== null,
    });
  }

  /** Is it up? */
  get open(): boolean {
    return this.view !== null;
  }

  /** What it says now, as the modal prints it (scenarios, tests). */
  get shown(): ModalView | null {
    return joinView(this.view, this.focus);
  }

  /** Say `view` (null: it goes). */
  show(view: JoinView | null): void {
    const was = this.view;
    this.view = view;
    // (A new question starts on its first answer: "Try again".)
    if (view?.kind !== was?.kind) this.focus = 0;
    this.root.hidden = view === null;
    if (view?.kind === "connecting" || view?.kind === "starting") this.tip?.start(null);
    else this.tip?.stop();
    this.render();
    if (view && !this.polling && typeof requestAnimationFrame === "function") {
      this.polling = true;
      this.last = performance.now();
      requestAnimationFrame(this.frame);
    }
  }

  /** A device's action, as the keyboard or a gamepad gives it. */
  act(action: NavAction): void {
    const view = this.view;
    const shown = this.shown;
    if (!view || !shown) return;
    const n = shown.answers.length;
    if (action === "left" || action === "up" || action === "right" || action === "down") {
      const dir = action === "left" || action === "up" ? -1 : 1;
      // (A side that is full is passed over.)
      const to = view.kind === "pick" ? pickStep(pickOptions(view), this.focus, dir) : Math.min(n - 1, Math.max(0, this.focus + dir));
      if (to === this.focus) return this.o.sound?.("deny");
      this.focus = to;
      this.o.sound?.("move");
      this.render();
    } else if (action === "accept") this.press(this.focus);
    else if (action === "back") {
      if (view.kind === "pick") this.leavePick(view);
      else this.answer(view.kind === "connecting" || view.kind === "starting" ? "cancel" : view.leave ? "leave" : "retry");
    }
  }

  dispose(): void {
    this.view = null;
    this.tip?.stop();
    this.nav.dispose();
    this.root.remove();
  }

  private render(): void {
    const view = this.view;
    const grab = this.root.dataset.nav !== "pointer";
    const picking = view?.kind === "pick";
    this.modal.render(picking ? null : this.shown, grab);
    this.pick.render(picking ? view : null, this.focus, grab, (this.root.dataset.nav ?? "keys") as "keys" | "pad" | "pointer");
  }

  private point(answer: number): void {
    if (answer === this.focus || !this.view) return;
    this.focus = answer;
    this.o.sound?.("move");
    this.render();
  }

  private press(answer: number): void {
    const view = this.view;
    if (view?.kind === "pick") {
      const option = pickOptions(view)[answer];
      if (!option || view.pending) return;
      if (option.full) return this.o.sound?.("deny");
      this.focus = answer;
      this.o.sound?.("start");
      return view.choose(option.side, option.watch === true);
    }
    const id = this.shown?.answers[answer]?.id as JoinAnswer | undefined;
    if (id) this.answer(id);
  }

  /** Escape, B over the pick: the way out is the menu (nothing on a page that has none). */
  private leavePick(view: Extract<JoinView, { kind: "pick" }>): void {
    if (!view.leave) return this.o.sound?.("deny");
    this.o.sound?.("back");
    view.leave();
  }

  /** What an answer does is the session's (the view's own ways on). */
  private answer(id: JoinAnswer): void {
    const view = this.view;
    if (!view || view.kind === "pick") return;
    this.o.sound?.(id === "retry" ? "confirm" : "back");
    if (view.kind === "connecting" || view.kind === "starting") return view.cancel();
    if (id === "retry") view.retry();
    else view.leave?.();
  }

  /** While it is up: a gamepad's buttons and stick, once a frame. */
  private frame = (now: number): void => {
    if (!this.view) {
      this.polling = false;
      return;
    }
    this.pad.poll();
    this.nav.update(this.pad, Math.min(0.25, Math.max(0, (now - this.last) / 1000)));
    this.last = now;
    requestAnimationFrame(this.frame);
  };
}
