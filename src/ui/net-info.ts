/**
 * The network information (the settings' Game tab, off by default): two
 * small lines in the HUD's top right corner, as other games print them —
 *
 *   FPS / PING       165 / 42
 *   LOSS IN / OUT    0% / 0%
 *
 * - **FPS**: the frames of the last half second (`FrameRate`).
 * - **Ping**: the link's round trip, ms (client/net/timeline.ts `NetStats`);
 *   alone there is no link, and it reads as nothing.
 * - **Loss in**: on a datagram lane (the desktop app's: net/lane.ts), the
 *   share of the server's datagrams of the last second that never came — what
 *   was truly lost. On one ordered stream (the WebSocket) nothing is lost for
 *   good: there it is the share of the states the server owed in the last
 *   second that did not come — a stall reads as loss while it lasts, then the
 *   states come in a burst.
 * - **Loss out**: on a datagram lane, the share of this client's datagrams
 *   that never reached the server, as the server says. On a stream, the share
 *   of the server's ticks of the last second made without the player's
 *   commands (each held the soldier's last): what did not arrive in time.
 *
 * What is poor is amber, what is bad red. Print, not a card: it stays over
 * play all match long. `netInfo` is pure (tests/net-info.test.ts).
 */
import type { NetStats } from "../client/net/timeline";
import { TICK_RATE } from "../sim/types";
import { el, show } from "./dom";

export type NetInfoTone = "ok" | "warn" | "bad" | "none";

export interface NetInfoValue {
  readonly text: string;
  readonly tone: NetInfoTone;
}

/** A line: its label ("FPS / PING") and its two figures. */
export interface NetInfoRow {
  readonly label: string;
  readonly values: readonly [NetInfoValue, NetInfoValue];
}

/** Seconds a frame rate is counted over before it is said. */
const FPS_EVERY = 0.5;
/** Under these the frame rate is poor, and bad. */
const FPS_POOR = 50;
const FPS_BAD = 30;
/** From these on (ms) the ping is poor, and bad: the corner's own, and the scoreboard's column (ui/scoreboard.ts). */
export const PING_POOR = 120;
export const PING_BAD = 200;
/** From these shares on a loss is poor, and bad. */
const LOSS_POOR = 0.02;
const LOSS_BAD = 0.1;

const NOTHING: NetInfoValue = { text: "–", tone: "none" };
const NOT_YET: NetInfoValue = { text: "…", tone: "none" };

const tone = (poor: boolean, bad: boolean): NetInfoTone => (bad ? "bad" : poor ? "warn" : "ok");

/** How a round trip of `ms` reads: fine, poor (amber) or bad (red). */
export const pingTone = (ms: number): NetInfoTone => tone(ms >= PING_POOR, ms >= PING_BAD);

/** `count` of `of`, as a share lost: 0..100 %. */
function share(count: number, of: number): NetInfoValue {
  const lost = Math.min(1, Math.max(0, count / of));
  return { text: `${Math.round(lost * 100)}%`, tone: tone(lost >= LOSS_POOR, lost >= LOSS_BAD) };
}

/**
 * The two lines: `fps` frames a second (0: none counted yet), `net` how the link is doing (null: there is none — the
 * match is stepped in this page), `pace` the match's pace (1: real time; a slowed match is owed fewer states, a
 * paused one none), `settled` whether the link has been counted for a whole second yet (before that the last
 * second's count is short, and would read as loss).
 */
export function netInfo(fps: number, net: NetStats | null, pace: number, settled = true): readonly [NetInfoRow, NetInfoRow] {
  const frames: NetInfoValue = fps > 0 ? { text: String(Math.round(fps)), tone: tone(fps < FPS_POOR, fps < FPS_BAD) } : NOTHING;
  const ping: NetInfoValue = !net ? NOTHING : Number.isFinite(net.ping) ? { text: String(Math.max(0, Math.round(net.ping))), tone: pingTone(net.ping) } : NOT_YET;
  const owed = TICK_RATE * pace;
  // (A datagram lane counts what was lost itself; a stream is read by what came short.)
  const counted = net !== null && net.lane === "datagram";
  const lossIn = (n: NetStats): NetInfoValue => (counted && Number.isFinite(n.lossIn) ? share(n.lossIn, 1) : share(owed - n.states, owed));
  const lossOut = (n: NetStats): NetInfoValue => (counted && Number.isFinite(n.lossOut) ? share(n.lossOut, 1) : share(n.held, owed));
  const loss: readonly [NetInfoValue, NetInfoValue] = !net || owed < 1 ? [NOTHING, NOTHING] : settled ? [lossIn(net), lossOut(net)] : [NOT_YET, NOT_YET];
  return [
    { label: "FPS / PING", values: [frames, ping] },
    { label: "LOSS IN / OUT", values: loss },
  ];
}

/** The frame rate that is shown: the frames of the last half second, said when that is over (a figure that changes every frame cannot be read). */
export class FrameRate {
  /** Frames a second over the last period counted (0: none yet). */
  fps = 0;
  private frames = 0;
  private seconds = 0;

  /** A frame took `realDt` seconds. True when the figure is a new one. */
  frame(realDt: number): boolean {
    this.frames++;
    this.seconds += realDt;
    if (this.seconds < FPS_EVERY) return false;
    this.fps = this.frames / this.seconds;
    this.frames = 0;
    this.seconds = 0;
    return true;
  }
}

/** The class the match's layer wears while the lines are up (ui/css/net-info.css moves the kill feed under them). */
const SHOWN = "has-net-info";

export class NetInfoView {
  private readonly root: HTMLElement;
  /** The four figures, a line after the other, and what each last read (the page is written only on a change). */
  private readonly cells: HTMLElement[] = [];
  private readonly read: string[] = [];
  private up = false;

  constructor(private readonly mount: HTMLElement) {
    this.root = el("div", "net-info");
    this.root.hidden = true;
    for (const row of netInfo(0, null, 1)) {
      const line = el("div", "net-info-row");
      line.append(el("span", "net-info-label", row.label));
      const figures = el("span", "net-info-figures");
      for (let i = 0; i < row.values.length; i++) {
        if (i > 0) figures.append(el("span", "net-info-sep", "/"));
        const cell = el("span", "net-info-value");
        this.cells.push(cell);
        this.read.push("");
        figures.append(cell);
      }
      line.append(figures);
      this.root.append(line);
    }
    mount.append(this.root);
  }

  /** Nothing has been written into it yet. */
  get blank(): boolean {
    return this.read[0] === "";
  }

  /** Up or away. */
  show(on: boolean): void {
    if (on === this.up) return;
    this.up = on;
    show(this.root, on);
    this.mount.classList.toggle(SHOWN, on);
  }

  render(rows: readonly NetInfoRow[]): void {
    let k = 0;
    for (const row of rows) {
      for (const v of row.values) {
        const cell = this.cells[k]!;
        const now = `${v.tone}:${v.text}`;
        if (this.read[k] !== now) {
          this.read[k] = now;
          cell.textContent = v.text;
          cell.dataset.tone = v.tone;
        }
        k++;
      }
    }
  }
}
