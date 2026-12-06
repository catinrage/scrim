/**
 * Discovered LAN servers list inside the Join a server menu panel
 * (ui/shell/view.ts, desktop/lan-discover.ts): renders a "Local Network (LAN)"
 * section right below recent servers with one-click Join and full keyboard /
 * gamepad focus integration. Hidden in browser builds where UDP isn't available.
 */
import type { LanServerInfo } from "../../client/desktop-api";
import { MAPS } from "../../maps";
import { modes } from "../../sim/teams/modes";
import { el } from "../dom";
import { setFocusMark } from "../kit/button";
import { focusQuietly } from "../kit/nav";

export interface LanListHandlers {
  point(index: number): void;
  press(index: number): void;
}

/** Friendly display address (`host:port`, with IPv6 bracketed). */
export const lanDisplayAddress = (server: Pick<LanServerInfo, "address" | "port">): string =>
  server.address.includes(":") ? `[${server.address}]:${server.port}` : `${server.address}:${server.port}`;

/** WebSocket URL for connecting to a discovered LAN server. */
export const lanServerUrl = (server: Pick<LanServerInfo, "address" | "port">): string =>
  `ws://${lanDisplayAddress(server)}`;

const modeLabel = (id: string): string => modes()[id]?.name ?? id;
const mapLabel = (id: string): string => MAPS.find((m) => m.id === id)?.name ?? id;

const keyOf = (servers: readonly LanServerInfo[]): string =>
  servers.map((s) => `${s.id}|${s.name}|${s.mode}|${s.map}|${s.players}/${s.maxPlayers}|${s.passworded ? 1 : 0}`).join("\n");

export class LanServerList {
  readonly root: HTMLElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;
  private rows: HTMLButtonElement[] = [];
  private lastKey = "\0";

  constructor(private readonly handlers: LanListHandlers) {
    this.root = el("div", "shell-lan");
    this.root.dataset.ui = "lan-servers";
    this.root.hidden = true;
    const title = el("p", "shell-lan-title k-label k-label--dim", "Local Network (LAN)");
    this.empty = el("p", "shell-lan-empty k-label k-label--dim", "Searching local network…");
    this.list = el("div", "shell-lan-list");
    this.root.append(title, this.empty, this.list);
  }

  /** Number of rendered LAN server buttons. */
  get count(): number {
    return this.rows.length;
  }

  /** Render visibility and discovered LAN servers (rebuilds DOM only when the list changes). */
  render(available: boolean, servers: readonly LanServerInfo[]): void {
    this.root.hidden = !available;
    if (!available) return;
    const key = keyOf(servers);
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.empty.hidden = servers.length > 0;
    this.rows = servers.map((server, i) => {
      const btn = el("button", "shell-lan-row");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.dataset.lanId = server.id;
      btn.dataset.address = lanDisplayAddress(server);

      const top = el("span", "shell-lan-top");
      const nameWrap = el("span", "shell-lan-head");
      nameWrap.append(el("span", "shell-lan-name", server.name));
      if (server.passworded) nameWrap.append(el("span", "shell-lan-lock k-label", "Locked"));

      const right = el("span", "shell-lan-right");
      right.append(
        el("span", "shell-lan-players k-label", `${server.players}/${server.maxPlayers}`),
        el("span", "shell-lan-join k-label k-label--gold", "Join"),
      );
      top.append(nameWrap, right);

      const meta = el(
        "span",
        "shell-lan-meta k-label k-label--dim",
        `${modeLabel(server.mode)} · ${mapLabel(server.map)} · ${lanDisplayAddress(server)}`,
      );

      btn.append(top, meta);
      btn.addEventListener("pointermove", () => this.handlers.point(i));
      btn.addEventListener("click", () => this.handlers.press(i));
      return btn;
    });
    this.list.replaceChildren(...this.rows);
  }

  /** Highlight focused row `index` (`-1`: none); `grab`: move DOM focus for keyboard/gamepad nav. */
  setFocus(index: number, grab: boolean): void {
    this.rows.forEach((btn, i) => setFocusMark(btn, i === index));
    if (grab && index >= 0) focusQuietly(this.rows[index]);
  }
}
