/**
 * The watch bar's view (docs/plan D23; ui/css/viewer.css): what a viewer
 * has in the place of a player's controls, in the kit's print, along the
 * foot of the screen. It prints what it is told (`render`) with the kit's
 * parts and reports the pointer; it decides nothing (model.ts does).
 *
 *   line      play or hold · the time at the head · the timeline, its marks · the length
 *   controls  what is watched · the keys of the head · the paces · whom the camera follows · whose eyes the fog is
 *   list      over the bar's right end, while it is up: the players by their number keys, and the free camera
 *
 * Every control carries its own key, as the kit's tabs do: there is no line
 * of hints to look away to.
 */
import { el, safeCssColor, Writer } from "../dom";
import { keyCap, setFocusMark } from "../kit/button";
import { KitChoice } from "../kit/choice";
import type { NavDevice } from "../kit/nav";
import type { BarIntent, TrackTick } from "./model";
import { Timeline, type DragPhase } from "./timeline";

export interface BarHandlers {
  act(intent: BarIntent): void;
  /** The pointer on the timeline (ui/viewer/timeline.ts). */
  drag(fraction: number, phase: DragPhase): void;
  tip(fraction: number): string;
}

/** A row of the list: someone to follow. */
export interface ListRow {
  readonly id: number;
  /** Its number key ("": past the tenth). */
  readonly key: string;
  readonly name: string;
  /** Its side's name, and colour (null: none). */
  readonly side: string;
  readonly color: string | null;
  readonly alive: boolean;
}

export interface BarPrint {
  /** What is watched: "Replay", "Live". */
  readonly tag: string;
  readonly now: string;
  /** The length as print (null: what is watched has none — the timeline is not shown). */
  readonly length: string | null;
  readonly fraction: number;
  readonly seeking: boolean;
  readonly held: boolean;
  /** The paces as print, and which runs ([]: the pace is not the viewer's). */
  readonly paces: readonly string[];
  readonly pace: number;
  /** The soldier followed (-1: the free camera), its name ("Free camera") and its side's colour. */
  readonly follow: number;
  readonly following: string;
  readonly color: string | null;
  /** Whose eyes the fog is, in words: "Viper's eyes", "None". */
  readonly fog: string;
  /** The fog is somebody's eyes now. */
  readonly eyes: boolean;
  /** Something the viewer should know (the alarm's colour): the replay parted from what was recorded. "": nothing. */
  readonly warn: string;
  /** The list of whom to follow (null: it is not up), and whether the pointer opened it. */
  readonly rows: readonly ListRow[] | null;
  readonly pinned: boolean;
  // appended (rounds: a mode that plays in them)
  /** What is watched plays in rounds: their keys are shown (the round before, the next). */
  readonly rounds?: boolean;
}

/** The caps a device prints on the controls. */
const CAPS: Readonly<Record<"keys" | "pad", { readonly play: string; readonly slower: string; readonly faster: string; readonly fog: string; readonly free: string }>> = {
  keys: { play: "Space", slower: "Q", faster: "E", fog: "V", free: "F" },
  pad: { play: "A", slower: "LB", faster: "RB", fog: "X", free: "Y" },
};

export class BarView {
  readonly root: HTMLElement;
  readonly timeline: Timeline;
  private readonly play: HTMLButtonElement;
  /** What the play key does now, in a word: "Play", "Pause". */
  private readonly playWord: HTMLElement;
  private readonly now: HTMLElement;
  private readonly length: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly warn: HTMLElement;
  /** The keys of the rounds (shown where there are rounds). */
  private readonly roundKey: HTMLElement;
  private readonly pace: HTMLElement;
  private readonly paces: KitChoice;
  private readonly follow: HTMLButtonElement;
  private readonly followName: HTMLElement;
  private readonly followSwatch: HTMLElement;
  private readonly fog: HTMLButtonElement;
  private readonly fogValue: HTMLElement;
  private readonly list: HTMLElement;
  private readonly rows: HTMLElement;
  private readonly free: HTMLButtonElement;
  /** The caps that follow the device in hand, each with what it prints for the keyboard and for a gamepad. */
  private readonly caps: { readonly node: HTMLElement; readonly what: keyof (typeof CAPS)["keys"] }[] = [];
  private readonly writer = new Writer();
  private built: HTMLButtonElement[] = [];
  private listed = "";
  private device: NavDevice = "keys";

  constructor(
    parent: HTMLElement,
    private readonly handlers: BarHandlers,
  ) {
    const root = (this.root = el("section", "kit spectate"));
    root.dataset.ui = "viewer";
    root.dataset.nav = this.device;
    root.setAttribute("aria-label", "Watching");
    const act = (intent: BarIntent): void => this.handlers.act(intent);
    const cap = (what: keyof (typeof CAPS)["keys"]): HTMLElement => {
      const node = keyCap(CAPS.keys[what]);
      this.caps.push({ node, what });
      return node;
    };

    // The line: play or hold, the time at the head, the timeline, the length.
    this.play = el("button", "spectate-play");
    this.play.type = "button";
    this.play.tabIndex = -1;
    this.play.dataset.action = "toggle";
    this.play.append(el("i", "spectate-play-glyph"));
    this.play.addEventListener("click", () => act({ type: "toggle" }));
    this.now = el("span", "spectate-now");
    this.timeline = new Timeline({ drag: (fraction, phase) => this.handlers.drag(fraction, phase), tip: (fraction) => this.handlers.tip(fraction) });
    this.length = el("span", "spectate-length k-label");
    const line = el("div", "spectate-line");
    line.append(this.play, this.now, this.timeline.root, this.length);

    // The controls, each with its key.
    this.tag = el("span", "spectate-tag k-label k-label--gold");
    const keys = el("span", "spectate-keys");
    const playKey = el("span", "k-hint");
    this.playWord = el("span", "k-label spectate-play-word", "Pause");
    playKey.append(cap("play"), this.playWord);
    const skipKey = el("span", "k-hint spectate-skip");
    skipKey.append(keyCap("left"), keyCap("right"), el("span", "k-label", "5 s"));
    this.roundKey = el("span", "k-hint spectate-round");
    this.roundKey.append(keyCap("["), keyCap("]"), el("span", "k-label", "Round"));
    this.roundKey.hidden = true;
    keys.append(playKey, skipKey, this.roundKey);
    this.warn = el("p", "spectate-warn k-label");
    this.warn.hidden = true;

    this.paces = new KitChoice({ point: () => {}, pick: (i) => act({ type: "speed", speed: this.speeds[i] ?? 1 }) });
    this.pace = el("div", "spectate-pace");
    this.pace.append(cap("slower"), this.paces.root, cap("faster"));

    this.follow = el("button", "spectate-follow");
    this.follow.type = "button";
    this.follow.tabIndex = -1;
    this.follow.dataset.action = "list";
    this.followSwatch = el("i", "spectate-swatch");
    this.followName = el("span", "spectate-follow-name");
    this.follow.append(keyCap("up"), keyCap("down"), el("span", "k-label", "Following"), this.followSwatch, this.followName, el("i", "spectate-chevron"));
    this.follow.addEventListener("click", () => act({ type: "list" }));

    this.fog = el("button", "spectate-fog");
    this.fog.type = "button";
    this.fog.tabIndex = -1;
    this.fog.dataset.action = "eyes";
    this.fogValue = el("span", "spectate-fog-value");
    this.fog.append(cap("fog"), el("span", "k-label", "Fog"), this.fogValue);
    this.fog.addEventListener("click", () => act({ type: "eyes" }));

    const controls = el("div", "spectate-controls");
    const right = el("div", "spectate-right");
    right.append(this.pace, this.follow, this.fog);
    controls.append(this.tag, keys, this.warn, right);

    // The list: who is in the match, each by its number key, and the free camera after them.
    this.list = el("div", "spectate-list");
    this.list.hidden = true;
    this.list.setAttribute("role", "listbox");
    this.list.setAttribute("aria-label", "Follow");
    this.rows = el("div", "spectate-rows");
    this.free = el("button", "spectate-row spectate-row--free");
    this.free.type = "button";
    this.free.tabIndex = -1;
    this.free.dataset.id = "-1";
    this.free.append(cap("free"), el("span", "spectate-row-name", "Free camera"), el("span", "spectate-row-side k-label k-label--dim", "Yours to move"));
    this.list.append(el("p", "spectate-list-title k-label k-label--gold", "Follow"), this.rows, this.free);
    this.list.addEventListener("click", (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>(".spectate-row") : null;
      const id = Number(row?.dataset.id ?? Number.NaN);
      if (row && Number.isInteger(id)) act({ type: "pick", id });
    });

    const bar = el("div", "spectate-bar");
    bar.append(line, controls);
    root.append(el("i", "spectate-shade"), this.list, bar);
    parent.append(root);
  }

  /** The paces the choice was last printed with (a click on one names it). */
  private speeds: readonly number[] = [];

  /** The paces a viewer may ask for (the port's own: their print is `BarPrint.paces`). */
  setSpeeds(speeds: readonly number[]): void {
    this.speeds = speeds;
  }

  /** The marks of what is watched, as the timeline's ticks. */
  setTicks(ticks: readonly TrackTick[]): void {
    this.timeline.setTicks(ticks);
  }

  /** The device in hand: its ring, and the caps on the controls. */
  setDevice(device: NavDevice): void {
    if (device === this.device) return;
    this.device = device;
    this.root.dataset.nav = device;
    const caps = CAPS[device === "pad" ? "pad" : "keys"];
    for (const { node, what } of this.caps) node.textContent = caps[what];
  }

  /** Is `target` inside the bar or its list (a press elsewhere closes the list)? */
  holds(target: unknown): boolean {
    return target instanceof Node && this.root.contains(target) && target !== this.root;
  }

  render(p: BarPrint): void {
    const w = this.writer;
    w.text(this.tag, p.tag);
    w.text(this.now, p.now);
    w.data(this.root, "held", p.held ? "1" : "0");
    // (The glyph and the word say what a press does: let it run, or hold it.)
    const label = p.held ? "Play" : "Pause";
    if (this.play.getAttribute("aria-label") !== label) this.play.setAttribute("aria-label", label);
    w.text(this.playWord, label);
    // (With no length there is no timeline: a live match has only its clock.)
    const timed = p.length !== null;
    if (this.timeline.root.hidden === timed) this.timeline.root.hidden = !timed;
    if (this.length.hidden === timed) this.length.hidden = !timed;
    if (timed) {
      w.text(this.length, p.length);
      this.timeline.render({ fraction: p.fraction, seeking: p.seeking, text: `${p.now} of ${p.length}` });
    }
    const paced = p.paces.length > 0;
    if (this.pace.hidden === paced) this.pace.hidden = !paced;
    if (paced) this.paces.render({ options: p.paces, at: p.pace, label: "Pace" });
    w.text(this.followName, p.following);
    w.prop(this.followSwatch, "--side", p.color ?? "transparent");
    if (this.followSwatch.hidden !== (p.follow < 0)) this.followSwatch.hidden = p.follow < 0;
    w.text(this.fogValue, p.fog);
    if (this.fog.classList.contains("is-on") !== p.eyes) this.fog.classList.toggle("is-on", p.eyes);
    if (this.fog.disabled !== p.follow < 0) this.fog.disabled = p.follow < 0;
    const rounds = p.rounds === true && timed;
    if (this.roundKey.hidden === rounds) this.roundKey.hidden = !rounds;
    if (this.warn.hidden !== (p.warn === "")) this.warn.hidden = p.warn === "";
    w.text(this.warn, p.warn);
    this.printList(p);
  }

  dispose(): void {
    this.root.remove();
  }

  private printList(p: BarPrint): void {
    const shown = p.rows !== null;
    if (this.list.hidden === shown) this.list.hidden = !shown;
    setFocusMark(this.follow, shown && p.pinned);
    if (!p.rows) return;
    // (Rows are built when who is in the match changes, and only lit after.)
    const key = p.rows.map((r) => `${r.id}\u0001${r.key}\u0001${r.name}\u0001${r.side}\u0001${r.color ?? ""}`).join("\u0000");
    if (key !== this.listed) {
      this.listed = key;
      this.built = p.rows.map((r) => {
        const b = el("button", "spectate-row");
        b.type = "button";
        b.tabIndex = -1;
        b.dataset.id = String(r.id);
        b.setAttribute("role", "option");
        const swatch = el("i", "spectate-swatch");
        swatch.style.setProperty("--side", safeCssColor(r.color) ?? "transparent");
        const cap = r.key === "" ? el("span", "k-key spectate-nokey") : keyCap(r.key);
        b.append(cap, swatch, el("span", "spectate-row-name", r.name), el("span", "spectate-row-side k-label k-label--dim", r.side));
        return b;
      });
      this.rows.replaceChildren(...this.built);
    }
    p.rows.forEach((r, i) => {
      const b = this.built[i]!;
      setFocusMark(b, r.id === p.follow);
      if (b.classList.contains("is-down") === r.alive) b.classList.toggle("is-down", !r.alive);
      b.setAttribute("aria-selected", String(r.id === p.follow));
    });
    setFocusMark(this.free, p.follow < 0);
  }
}
