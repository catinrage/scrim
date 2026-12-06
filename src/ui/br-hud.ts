/**
 * Battle Royale in-match HUD (M17 / R7):
 * - Top-right compact tactical pills: Alive count, Kills, Zone phase & timer, `[M] Map` cue.
 * - Storm danger banner when standing outside the shrinking safe zone.
 * - Plane / canopy-glide prompt with altitude readout while airborne.
 */
import * as smath from "../core/smath";
import { brStateOf } from "../sim/br/types";
import type { KnownSoldier } from "../sim/known";
import type { SimView } from "../sim/view";
import { escapeHtml, fromHtml, part, show, Writer } from "./dom";
import { clockText } from "./mode-hud";

export class BrHud {
  readonly root: HTMLElement;
  private readonly statsEl: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly w = new Writer();

  constructor(mount: HTMLElement) {
    this.root = fromHtml(
      `<section class="br-hud" data-ui="br-hud" aria-label="Battle Royale" hidden>` +
        `<div class="br-stats" data-ui="br-stats"></div>` +
        `<div class="br-prompt" data-ui="br-prompt" hidden></div>` +
      `</section>`,
    );
    this.statsEl = part(this.root, "br-stats");
    this.promptEl = part(this.root, "br-prompt");
    mount.append(this.root);
  }

  render(sim: SimView, me: KnownSoldier | undefined, mapOpen: boolean): void {
    const st = brStateOf(sim.state);
    show(this.root, st !== null);
    if (!st) return;

    const z = st.zone;
    const outside = me !== undefined && me.alive && !me.hidden && (me.lift ?? 0) < 5 && smath.hypot(me.x - z.x, me.y - z.y) > z.radius;
    const zoneLabel =
      z.stage === "shrink"
        ? `SHRINKING · P${z.phase}`
        : z.stage === "closed"
          ? "FINAL ZONE"
          : `ZONE P${z.phase}`;
    const timerStr = z.stage === "closed" ? "0:00" : clockText(z.timer);
    const urgent = z.stage === "shrink" || z.timer <= 15 || outside;

    const html =
      `<div class="br-pill"><span class="br-k">ALIVE</span><span class="br-v br-v--gold">${st.alive}</span><span class="br-sub">/${Math.max(1, st.total)}</span></div>` +
      `<div class="br-pill"><span class="br-k">KILLS</span><span class="br-v">${me?.kills ?? 0}</span></div>` +
      `<div class="br-pill${urgent ? " is-urgent" : ""}"><span class="br-k">${escapeHtml(zoneLabel)}</span><span class="br-v">${escapeHtml(timerStr)}</span></div>` +
      `<div class="br-pill br-pill--key"><span class="br-k">MAP</span><span class="br-v">${mapOpen ? "OPEN" : "M"}</span></div>`;
    this.w.html(this.statsEl, html);

    let prompt = "";
    let tone = "";
    const drop = me ? st.drops[String(me.id)] : undefined;
    if (st.phase !== "over" && me?.alive && drop?.phase === "plane") {
      prompt = `ABOARD TRANSPORT · PRESS <b>SPACE</b> OR <b>E</b> TO JUMP · <b>M</b> FULL MAP`;
      tone = "plane";
    } else if (st.phase !== "over" && me?.alive && drop?.phase === "glide") {
      prompt = `GLIDING · STEER WITH <b>WASD</b> · ALT ${Math.ceil(drop.altitude)} m`;
      tone = "glide";
    } else if (outside && st.phase !== "over") {
      prompt = `OUTSIDE SAFE ZONE · MOVE INSIDE (${Math.round(z.dps)} HP/s)`;
      tone = "danger";
    }
    show(this.promptEl, prompt.length > 0);
    if (prompt.length > 0) {
      this.w.data(this.promptEl, "tone", tone);
      this.w.html(this.promptEl, prompt);
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
