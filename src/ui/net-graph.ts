/**
 * The net graph (docs/plan M8.9): a small card that says how a link that
 * takes time is doing, as its client knows it (client/net/timeline.ts
 * `NetStats`) — the round trip, the states that arrive, how far behind the
 * server's clock the world is drawn and how much of it is known ahead, how
 * far ahead of it the player's commands are stamped and how many ticks the
 * server made without them, the last correction of the player's own
 * soldier, and what the link's unreliable lane travels on — datagrams of its
 * own, with what was lost each way, or the stream — with a trace of the
 * play-out buffer over the last seconds.
 *
 * It shows only on such a link (alone, nothing waits and there is nothing to
 * say), when the page asks for it (`?netgraph=1`; on by itself with `?ping`)
 * or the frame stats are on.
 */
import type { NetStats } from "../client/net/timeline";
import { el, show } from "./dom";

/** Seconds between rewrites of the card's numbers (a readout that changes every frame cannot be read), and between the trace's samples. */
const CARD_EVERY = 0.25;
const TRACE_EVERY = 1 / 30;
/** The trace: its samples (four seconds), and its canvas in its own pixels (CSS stretches it to the card's width). */
const TRACE = 120;
const TRACE_W = 240;
const TRACE_H = 40;
/** The trace's top, in ticks known ahead of what is drawn. */
const ROOM_TOP = 4;

const ms = (v: number): string => (Number.isFinite(v) ? `${Math.round(v)} ms` : "…");

/** A correction's size, as it reads: nothing, millimetres, or metres. */
const fix = (metres: number): string => (metres === 0 ? "0" : metres < 1 ? `${(metres * 1000).toFixed(metres < 0.01 ? 1 : 0)} mm` : `${metres.toFixed(2)} m`);

/** The card's lines (pure: tests read them). */
export function netLines(n: NetStats): string[] {
  return [
    `ping   ${ms(n.ping).padEnd(7)} jitter ${n.jitter.toFixed(0).padStart(2)}   ${String(n.states).padStart(3)} states/s`,
    `world  ${ms(n.behind).padEnd(7)} behind      buffer ${n.room.toFixed(1)}  ×${n.rate.toFixed(2)}`,
    `you    ${ms(n.lead).padEnd(7)} ahead       held ${n.held}/s`,
    `fix    ${fix(n.correction).padEnd(7)} exact ${(n.exact * 100).toFixed(1)} %  replay ${n.replayed}`,
    // (What carries the unreliable lane: datagrams of its own — UDP — with what the lane lost each way, or the WebSocket.)
    n.lane === "datagram" ? `lane   UDP · lost ${lost(n.lossIn)} in, ${lost(n.lossOut)} out · stood ${n.stood}/s` : `lane   WebSocket · stood ${n.stood}/s`,
  ];
}

/** A share lost, as it reads: a whole per cent, or nothing known yet. */
const lost = (share: number): string => (Number.isFinite(share) ? `${Math.round(share * 100)} %` : "…");

export class NetGraphView {
  private readonly card: HTMLElement;
  private readonly text: HTMLElement;
  private readonly trace: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  /** The buffer's room at each sample, and what marked it: 1 a correction, 2 a tick the server held. */
  private readonly rooms = new Float32Array(TRACE);
  private readonly marks = new Uint8Array(TRACE);
  private head = 0;
  private cardAge = Infinity;
  private traceAge = Infinity;
  private heldThen = 0;
  /** The card is up (the page is asked only when that changes). */
  private up = false;

  constructor(mount: HTMLElement) {
    this.card = el("div", "debug-card net-graph");
    this.card.hidden = true;
    this.text = el("pre", "debug-card-text");
    this.trace = el("canvas", "debug-trace");
    this.trace.width = TRACE_W;
    this.trace.height = TRACE_H;
    this.card.append(this.text, this.trace);
    mount.append(this.card);
    this.g = this.trace.getContext("2d");
  }

  /** Is it time to read the link again (`dt` real seconds on)? Asked every frame, so the link is read only as often as the card shows it. */
  due(dt: number): boolean {
    this.cardAge += dt;
    this.traceAge += dt;
    return this.traceAge >= TRACE_EVERY;
  }

  /** The link now (null: none to show — the card goes). */
  render(net: NetStats | null): void {
    if (!net) {
      if (!this.up) return;
      this.up = false;
      show(this.card, false);
      this.cardAge = this.traceAge = Infinity;
      return;
    }
    if (!this.up) show(this.card, (this.up = true));
    this.traceAge = 0;
    this.rooms[this.head] = net.room;
    this.marks[this.head] = net.held > this.heldThen ? 2 : net.correction > 0 ? 1 : 0;
    this.heldThen = net.held;
    this.head = (this.head + 1) % TRACE;
    if (this.cardAge >= CARD_EVERY) {
      this.cardAge = 0;
      this.text.textContent = netLines(net).join("\n");
    }
    this.draw();
  }

  /** The buffer over the last seconds, newest on the right: the line is what is known ahead of what is drawn (the faint one: where it eases), a mark where a correction came (amber) or the server held a tick (red). */
  private draw(): void {
    const g = this.g;
    if (!g) return;
    g.clearRect(0, 0, TRACE_W, TRACE_H);
    const y = (room: number): number => TRACE_H - 2 - (Math.min(ROOM_TOP, Math.max(0, room)) / ROOM_TOP) * (TRACE_H - 6);
    g.strokeStyle = "rgba(255, 214, 160, 0.22)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, y(0.5));
    g.lineTo(TRACE_W, y(0.5));
    g.stroke();
    g.strokeStyle = "rgba(255, 179, 92, 0.95)";
    g.lineWidth = 1.5;
    g.beginPath();
    for (let i = 0; i < TRACE; i++) {
      const x = (i / (TRACE - 1)) * TRACE_W;
      const v = y(this.rooms[(this.head + i) % TRACE]!);
      if (i === 0) g.moveTo(x, v);
      else g.lineTo(x, v);
    }
    g.stroke();
    for (let i = 0; i < TRACE; i++) {
      const mark = this.marks[(this.head + i) % TRACE]!;
      if (mark === 0) continue;
      g.fillStyle = mark === 2 ? "rgba(255, 86, 72, 0.95)" : "rgba(255, 220, 170, 0.9)";
      g.fillRect((i / (TRACE - 1)) * TRACE_W - 1, 0, 2, mark === 2 ? 8 : 4);
    }
  }
}
