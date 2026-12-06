/**
 * The buy list (Strike; its rows are ui/buy-menu-model.ts, its state
 * client/strike/buy-control.ts), in the UI kit's style (ui/kit/), as the
 * build menu is: down the left of the screen on a wash of ink, the play going
 * on behind it. Over the list the money and what is left of buy time; the
 * groups as tabs; a group's entries as a list with one in focus — the
 * keyboard and the pointer move the same focus —, each with its price; under
 * it one line that says why the entry in focus cannot be bought, or that it
 * may be given back, and the keys.
 *
 * The plain list: correct and unadorned (docs/plan M6 — the real buy menu,
 * with its pictures and its wheel, is another track's). A DOM element built
 * once; `render` fills it only when what it shows has changed.
 */
import { el, escapeHtml, show } from "./dom";
import { BUY_GROUPS, killRewardFor, priceText, refusalText, rewardText, rowState, type BuyListModel, type BuyRow, type TeamEconomyModel } from "./buy-menu-model";
import { keyHint } from "./kit/button";
import { KitList, type ListHandlers } from "./kit/list";
import type { NavDevice } from "./kit/nav";
import { KitTabs } from "./kit/tabs";
import { clockText } from "./mode-hud";

export interface BuyMenuHandlers extends ListHandlers {
  /** A click on group `tab`'s tab. */
  tab(tab: number): void;
  /** A click on "Refund": the row in focus is given back. */
  refund(): void;
}

const two = (n: number): string => String(n).padStart(2, "0");

/** What a row's end prints: its price — nothing where money does not count, a dash for what is not to be had. */
export function rowPrice(row: BuyRow, free: boolean): string {
  if (row.refused === "none") return "—";
  return free ? "" : priceText(row.price);
}

/** What is left of buy time, beside the money ("": it does not run out, or it has). */
export const timeText = (left: number): string => (Number.isFinite(left) && left > 0 ? `${clockText(left)} left` : "");

/**
 * The line under the list: what the server last answered, else why the list is shut, else what the row in focus says
 * of itself — that it was bought this round (what Refund gives back), and why it cannot be bought (again) now. One
 * that is carried because it was just bought says only the first.
 */
export function noteText(model: BuyListModel, row: BuyRow | undefined, said: string): string {
  if (said !== "") return said;
  if (model.shut !== "") return refusalText(model.shut);
  if (!row) return "";
  const why = row.bought > 0 && row.refused === "room" ? "" : refusalText(row.refused);
  return [row.bought > 0 ? "Bought this round" : "", why].filter((part) => part !== "").join(" · ");
}

/** Is that line a warning (something asked for cannot be had), not a plain word? */
export const noteWarns = (model: BuyListModel, row: BuyRow | undefined, said: string): boolean =>
  said !== "" || model.shut !== "" || (row !== undefined && row.refused !== "" && !(row.bought > 0 && row.refused === "room"));

/** Team economy summary markup rendered inside the buy menu during freeze/buy time. */
export function teamEconomyHtml(team: TeamEconomyModel): string {
  const head =
    `<div class="buymenu-team-head">` +
    `<span class="buymenu-team-stat">Team bank <strong>${escapeHtml(priceText(team.bank))}</strong></span>` +
    `<span class="buymenu-team-stat">Next loss <strong>+${escapeHtml(priceText(team.nextLoss))}</strong></span>` +
    `</div>`;
  const rows = team.mates
    .map((m) => {
      const gear: string[] = [];
      if (m.armour > 0) gear.push(m.helmet ? "K+H" : "K");
      if (m.kit) gear.push("KIT");
      if (m.bomb) gear.push("C4");
      const tags = gear.length > 0 ? `<span class="buymenu-team-gear">${escapeHtml(gear.join(" · "))}</span>` : "";
      const cash = m.money !== null ? `<span class="buymenu-team-cash">${escapeHtml(priceText(m.money))}</span>` : "";
      return (
        `<li class="buymenu-team-row${m.mine ? " is-mine" : ""}${m.alive ? "" : " is-dead"}">` +
        `<span class="buymenu-team-name">${escapeHtml(m.name)}</span>` +
        `<span class="buymenu-team-gun">${escapeHtml(m.weapon || "—")}</span>` +
        `${tags}${cash}</li>`
      );
    })
    .join("");
  return `${head}<ul class="buymenu-team-list">${rows}</ul>`;
}

export class BuyMenuView {
  readonly root: HTMLElement;
  private readonly tabs: KitTabs;
  private readonly list: KitList;
  private readonly money: HTMLElement;
  private readonly time: HTMLElement;
  private readonly note: HTMLElement;
  private readonly reward: HTMLElement;
  private readonly refund: HTMLButtonElement;
  private readonly teamPanel: HTMLElement;
  /** What the list was last filled with, the team summary key, and the group whose tab is open. */
  private filled = "";
  private teamFilled = "";
  private group = -1;

  constructor(mount: HTMLElement, handlers: BuyMenuHandlers) {
    this.root = el("div", "kit buymenu");
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-label", "Buy");
    const head = el("div", "buymenu-head");
    this.money = el("span", "buymenu-money");
    this.time = el("span", "k-label buymenu-time");
    head.append(el("span", "buymenu-title", "Buy"), this.money, this.time);
    this.tabs = new KitTabs({ press: (tab) => handlers.tab(tab) });
    this.tabs.setTabs(BUY_GROUPS.map((g, i) => ({ index: two(i + 1), label: g.name })));
    this.tabs.setKeys("Q", "E");
    this.list = new KitList("buymenu-list", handlers);
    const foot = el("div", "buymenu-foot");
    const meta = el("div", "buymenu-meta");
    this.note = el("p", "buymenu-note");
    this.note.setAttribute("aria-live", "polite");
    this.reward = el("p", "buymenu-reward-line");
    meta.append(this.note, this.reward);
    this.refund = el("button", "k-plate buymenu-refund", "Refund");
    this.refund.type = "button";
    this.refund.tabIndex = -1;
    this.refund.addEventListener("click", () => handlers.refund());
    foot.append(meta, this.refund);
    this.teamPanel = el("section", "buymenu-team");
    this.teamPanel.setAttribute("aria-label", "Team economy");
    this.teamPanel.hidden = true;
    const hints = el("div", "buymenu-hints");
    hints.append(keyHint(["up", "down"], "Select"), keyHint(["Enter"], "Buy"), keyHint(["R"], "Rebuy"), keyHint(["Del"], "Refund"), keyHint(["B"], "Close"));
    this.root.append(head, this.tabs.root, this.list.root, foot, this.teamPanel, hints);
    mount.append(this.root);
  }

  /**
   * Show the list for `model` — group `group` open, its row `focus` in focus, the device in hand `device`, and what the
   * server last answered (`said`: "" for nothing) — or hide it (null).
   */
  render(model: BuyListModel | null, group: number, focus: number, device: NavDevice, said: string): void {
    show(this.root, model !== null);
    // The layer knows the list is up: what stands where it lies steps back (css/strike.css `has-buymenu`).
    const layer = this.root.parentElement;
    if (layer && layer.classList.contains("has-buymenu") !== (model !== null)) layer.classList.toggle("has-buymenu", model !== null);
    if (!model) {
      this.filled = "";
      this.teamFilled = "";
      this.group = -1;
      return;
    }
    if (this.root.dataset.nav !== device) this.root.dataset.nav = device;
    const rows = model.groups[group] ?? [];
    this.setText(this.money, model.free ? "Practice" : priceText(model.money));
    this.setText(this.time, timeText(model.left));
    if (group !== this.group) {
      this.group = group;
      this.tabs.setActive(group, false);
    }
    const key = `${group}|${model.free}|${rows.map((r) => `${r.id}:${r.price}:${r.refused}:${r.bought}`).join("|")}`;
    if (key !== this.filled) {
      this.filled = key;
      this.list.setItems(rows.map((r, i) => ({ index: String(i + 1), label: r.name })));
      this.list.root.querySelectorAll<HTMLButtonElement>(".k-entry").forEach((b, i) => {
        const r = rows[i]!;
        const state = rowState(r);
        if (r.bought > 0) b.append(el("span", "buymenu-bought", r.bought > 1 ? `× ${r.bought}` : "bought"));
        else if (state === "owned") b.append(el("span", "buymenu-owned", "owned"));
        const bonus = !model.free ? rewardText(killRewardFor(r.id), true) : "";
        if (bonus !== "") b.append(el("span", "buymenu-reward", bonus));
        b.append(el("span", "buymenu-price", rowPrice(r, model.free)));
        b.classList.toggle("is-off", r.refused !== "");
        b.classList.toggle("is-dear", state === "dear");
        b.classList.toggle("is-owned", state === "owned");
        b.classList.toggle("is-ok", state === "ok");
      });
    }
    this.list.setFocus(Math.min(focus, Math.max(0, rows.length - 1)), false);
    const row = rows[focus];
    const note = noteText(model, row, said);
    this.setText(this.note, note);
    this.note.classList.toggle("is-warn", noteWarns(model, row, said));
    const reward = row && !model.free ? rewardText(killRewardFor(row.id)) : "";
    show(this.reward, reward !== "");
    this.setText(this.reward, reward !== "" ? `Kill reward ${reward}` : "");
    show(this.refund, (row?.bought ?? 0) > 0 && model.shut === "");
    const showTeam = !model.free && !!model.team && model.team.mates.length > 0;
    show(this.teamPanel, showTeam);
    if (showTeam && model.team) {
      const t = model.team;
      const tKey = `${t.bank}|${t.nextLoss}|${t.mates.map((m) => `${m.id}:${m.alive}:${m.weapon}:${m.armour}:${m.helmet}:${m.kit}:${m.bomb}:${m.money}`).join("|")}`;
      if (tKey !== this.teamFilled) {
        this.teamFilled = tKey;
        this.teamPanel.innerHTML = teamEconomyHtml(t);
      }
    }
  }

  dispose(): void {
    this.root.parentElement?.classList.remove("has-buymenu");
    this.root.remove();
  }

  private setText(node: HTMLElement, text: string): void {
    if (node.textContent !== text) node.textContent = text;
  }
}
