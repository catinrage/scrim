/**
 * The team pick (docs/plan M9: "a team pick belongs to the ready step";
 * client/session/pick.ts runs it, ui/shell/join-screen.ts shows this over
 * the page): the sides of a server's match as tiles in a row — "auto" first,
 * then each side under its own colour, with who is on it: the people and the
 * bots — and under them what the server said when a side was not given.
 *
 * Like every control of the kit it shows what it is told (`render`) and
 * reports the pointer (`point`, `press`); which tile has the focus is the
 * screen's to keep. `pickOptions` and `pickModal` are the pure half: what the
 * session says, as it is printed.
 */
import { teamCss } from "../../client/looks/team-looks";
import type { PickView } from "../../client/session/pick";
import { teamDef } from "../../sim/teams/teams";
import { el } from "../dom";
import { keyHint, setFocusMark } from "../kit/button";
import type { ModalView } from "../kit/modal";
import { focusQuietly, type NavDevice } from "../kit/nav";

/** A tile of the pick. */
export interface PickOption {
  /** The side it asks for (a team in play); null: the server's choice. */
  readonly side: number | null;
  readonly title: string;
  /** Who is on it: "2 players · 1 bot" — or, for auto, what it does. */
  readonly count: string;
  /** Its colour (its team look's CSS); null: none of its own. */
  readonly color: string | null;
  /** It takes nobody more. */
  readonly full: boolean;
  // appended (M8b: watchers)
  /** It watches the match instead of playing for a side (a spectator). Absent: it plays. */
  readonly watch?: true;
}

/** Under the title while nothing was refused. */
export const PICK_TEXT = "Friends who pick the same side play together. Auto puts you on the side with fewer players.";
/** The same, where the match has no sides (its server would not seat the player: the way on is to ask again, or to leave). */
export const PICK_TEXT_FREE = "Everyone plays for themselves here.";

const count = (n: number, one: string): string => (n === 0 ? `No ${one}s` : `${n} ${one}${n === 1 ? "" : "s"}`);

/** The tiles for `view`: "auto" first, then the match's sides in their order (none where it has none to pick). */
export function pickOptions(view: PickView): PickOption[] {
  const out: PickOption[] = [{ side: null, title: "Auto", count: view.sided ? "The smaller side" : "Join the match", color: null, full: false }];
  if (!view.sided) {
    if (view.spectate) out.push(SPECTATE_TILE);
    return out;
  }
  for (const s of view.sides) {
    // (A side the client's own state does not know is not one it can print: the server's list and the match's teams agree.)
    if (!view.teams.teams[s.team]) continue;
    const full = s.people >= s.seats;
    // (A tile's line is short: a side that is full says so, and how many play for it.)
    out.push({ side: s.team, title: teamDef(view.teams, s.team).name, count: full ? `Full · ${count(s.people, "player")}` : `${count(s.people, "player")} · ${count(s.bots, "bot")}`, color: teamCss(view.teams, s.team), full });
  }
  if (view.spectate) out.push(SPECTATE_TILE);
  return out;
}

/** The last tile, where the player may watch instead of playing: everything, with no side. */
const SPECTATE_TILE: PickOption = { side: null, title: "Spectate", count: "Watch the match", color: null, full: false, watch: true };

/** A tile's mark (its `data-side`, a modal's answer): its side, "auto", or "watch". */
const markOf = (o: PickOption): string => (o.watch ? "watch" : o.side === null ? "auto" : String(o.side));

/** The small print over the pick: whose game it is. */
export const pickNote = (view: Pick<PickView, "address" | "hosting">): string => (view.hosting ? "Host a game · your side" : `Join a server · ${view.address}`);

/** The pick as the kit's confirm would say it: what a scenario and a test read of it (`JoinScreen.shown`). */
export function pickModal(view: PickView, focus: number): ModalView {
  const options = pickOptions(view);
  return {
    note: pickNote(view),
    title: "Pick a side",
    text: view.refused ?? (view.sided ? PICK_TEXT : PICK_TEXT_FREE),
    answers: options.map((o) => ({ id: markOf(o), label: `${o.title}: ${o.count}` })),
    focus: Math.min(options.length - 1, Math.max(0, focus)),
    ...(view.refused ? { alarm: true } : {}),
  };
}

/** The tile `dir` on from `from` that takes somebody (a full side is passed over); `from` itself when there is none that way. */
export function pickStep(options: readonly PickOption[], from: number, dir: 1 | -1): number {
  for (let i = from + dir; i >= 0 && i < options.length; i += dir) if (!options[i]!.full) return i;
  return from;
}

export interface PickHandlers {
  point(option: number): void;
  press(option: number): void;
}

const two = (n: number): string => String(n).padStart(2, "0");

export class PickPanel {
  readonly root: HTMLElement;
  private readonly note: HTMLElement;
  private readonly text: HTMLElement;
  private readonly row: HTMLElement;
  private readonly hints: HTMLElement;
  private tiles: HTMLButtonElement[] = [];
  private counts: HTMLElement[] = [];
  /** The tiles as they were built (their sides and names): rebuilt only when those change. */
  private built = "";
  private hinted = "";

  constructor(private readonly handlers: PickHandlers) {
    this.root = el("div", "k-modal sides");
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "Pick a side");
    const card = el("div", "k-modal-card sides-card");
    this.note = el("p", "k-modal-note k-label k-label--gold");
    this.text = el("p", "k-modal-text sides-text");
    this.row = el("div", "sides-row");
    this.hints = el("p", "sides-hints");
    card.append(this.note, el("h2", "k-modal-title", "Pick a side"), this.text, this.row, this.hints);
    this.root.append(card);
    this.row.addEventListener("pointermove", (e) => {
      const i = this.at(e.target);
      if (i >= 0) this.handlers.point(i);
    });
    this.row.addEventListener("click", (e) => {
      const i = this.at(e.target);
      if (i >= 0) this.handlers.press(i);
    });
  }

  /** Print `view` (null: nothing — it goes) with tile `focus` in focus; `grab`: that tile takes the keyboard's focus too. */
  render(view: PickView | null, focus: number, grab: boolean, device: NavDevice = "keys"): void {
    if (this.root.hidden !== (view === null)) this.root.hidden = view === null;
    if (!view) return;
    const options = pickOptions(view);
    const note = pickNote(view);
    if (this.note.textContent !== note) this.note.textContent = note;
    const text = view.refused ?? (view.sided ? PICK_TEXT : PICK_TEXT_FREE);
    if (this.text.textContent !== text) this.text.textContent = text;
    this.root.classList.toggle("is-alarm", view.refused !== null);
    this.root.classList.toggle("is-pending", view.pending);
    const built = options.map((o) => `${markOf(o)}\u0000${o.title}\u0000${o.color}`).join("\u0001");
    if (built !== this.built) {
      this.built = built;
      this.counts = [];
      this.tiles = options.map((o, i) => {
        const b = el("button", "side-tile");
        b.type = "button";
        b.tabIndex = -1;
        b.dataset.side = markOf(o);
        if (o.color) b.style.setProperty("--team", o.color);
        const counted = el("span", "side-tile-count k-label");
        this.counts.push(counted);
        b.append(el("span", "side-tile-index k-label", two(i)), el("span", "side-tile-name", o.title), counted);
        return b;
      });
      this.row.replaceChildren(...this.tiles);
    }
    options.forEach((o, i) => {
      const tile = this.tiles[i]!;
      if (this.counts[i]!.textContent !== o.count) this.counts[i]!.textContent = o.count;
      tile.disabled = o.full || view.pending;
      tile.classList.toggle("is-full", o.full);
      setFocusMark(tile, i === focus);
    });
    if (grab && !view.pending) focusQuietly(this.tiles[focus]);
    this.printHints(device, view.leave !== null);
  }

  private printHints(device: NavDevice, leave: boolean): void {
    const key = `${device}:${leave}`;
    if (key === this.hinted) return;
    this.hinted = key;
    const pad = device === "pad";
    this.hints.replaceChildren(keyHint(pad ? ["D-pad"] : ["left", "right"], "Select"), keyHint([pad ? "A" : "Enter"], "Play"), ...(leave ? [keyHint([pad ? "B" : "Esc"], "Leave")] : []));
  }

  private at(target: EventTarget | null): number {
    const b = target instanceof Element ? target.closest<HTMLButtonElement>(".side-tile") : null;
    return b && !b.disabled ? this.tiles.indexOf(b) : -1;
  }
}
