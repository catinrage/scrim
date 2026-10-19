/** The reusable script HUD and quartermaster. Plain data in, authenticated chat commands out. */
import { ITEMS } from "../sim/content";
import { iconOf } from "../client/looks";
import { glyphSvg } from "./glyphs";
import { el } from "./dom";
import { screenSeconds, type ScreenModel } from "./script-screen-model";
import type { ScreenOffer } from "../script/guest/screen";

const text = (node: HTMLElement, value: string): void => { if (node.textContent !== value) node.textContent = value; };
const money = (n: number): string => Math.floor(n).toLocaleString("en-US");
export class ScriptScreen {
  readonly root = el("section", "script-screen kit");
  readonly shop = el("section", "sg-shop");
  private readonly brand = el("strong", "sg-brand");
  private readonly wave = el("strong", "sg-wave");
  private readonly phase = el("span", "sg-phase");
  private readonly count = el("strong", "sg-count");
  private readonly progress = el("div", "sg-progress-fill");
  private readonly wallet = el("strong", "sg-wallet");
  private readonly cue = el("div", "sg-notice");
  private readonly shopTitle = el("h2");
  private readonly shopClock = el("span", "sg-shop-clock");
  private readonly tabs = el("nav", "sg-tabs");
  private readonly rows = el("div", "sg-offers");
  private readonly picture = el("div", "sg-picture");
  private readonly name = el("h3");
  private readonly detail = el("p", "sg-detail");
  private readonly purchase = el("button", "sg-purchase");
  private readonly feedback = el("div", "sg-feedback");
  private readonly shopFoot = el("footer", "sg-shop-foot");
  private readonly actions = el("div", "sg-actions");
  private readonly summary = el("div", "sg-summary");
  private readonly summaryTitle = el("h2", "", "Run ended");
  private readonly summaryFacts = el("dl", "sg-summary-facts");
  private readonly openButton = el("button", "sg-uplink", "B · Quartermaster");
  private model: ScreenModel | null = null;
  private group = "";
  private selected = "";
  private signature = "";
  private notice = -1;
  private left = -1;
  private rowButtons: HTMLButtonElement[] = [];
  private offers: readonly ScreenOffer[] = [];
  open = false;

  constructor(mount: HTMLElement, private readonly send: (command: string) => void, private readonly toggle: (open: boolean) => void) {
    const hud = el("div", "sg-hud");
    const mark = el("div", "sg-mark"); mark.append(this.brand, this.wave);
    const status = el("div", "sg-status"); status.append(this.phase, this.count);
    const progress = el("div", "sg-progress"); progress.append(this.progress); hud.append(mark, status, progress);
    const purse = el("div", "sg-purse"); purse.append(this.wallet, this.openButton);
    this.openButton.onclick = () => this.toggle(!this.open);
    this.purchase.onclick = () => this.buy();
    this.shop.setAttribute("aria-label", "Quartermaster");
    const header = el("header", "sg-shop-head"); const close = el("button", "sg-close", "Close · B");
    close.onclick = () => this.toggle(false); header.append(this.shopTitle, this.shopClock, close);
    const inspect = el("div", "sg-inspect"); inspect.append(this.picture, this.name, this.detail, this.purchase);
    const body = el("div", "sg-shop-body"); body.append(this.rows, inspect);
    this.shopFoot.append(this.feedback, el("span", "sg-keyhelp", "↑ ↓ Select   ·   Enter Buy   ·   B Close"));
    this.shop.append(header, this.tabs, body, this.shopFoot);
    this.summary.append(this.summaryTitle, this.summaryFacts);
    this.cue.setAttribute("role", "status"); this.feedback.setAttribute("aria-live", "polite");
    this.actions.setAttribute("aria-label", "Run actions");
    this.root.append(hud, purse, this.cue, this.shop, this.summary, this.actions); mount.append(this.root);
    this.setOpen(false);
  }
  setOpen(open: boolean): void {
    this.open = open && this.model?.phase === "prepare";
    this.shop.hidden = !this.open;
    this.root.classList.toggle("sg-open", this.open);
    this.placeActions();
    if (this.open) this.rowButtons.find((b) => b.dataset.id === this.selected)?.focus({ preventScroll: true });
  }
  render(view: ScreenModel, tick: number): void {
    this.model = view;
    this.root.dataset.phase = view.phase;
    text(this.brand, view.title);
    text(this.wave, `${view.stageLabel} ${String(view.stage).padStart(2, "0")}`);
    text(this.wallet, `${money(view.balance)} ${view.currency}`);
    text(this.phase, view.phase === "prepare" ? "Next breach" : view.phase === "over" ? "Signal lost" : "Breach active");
    text(this.count, view.phase === "active" ? `${view.remaining} infected` : view.phase === "over" ? "Run ended" : `${screenSeconds(view, tick)}s`);
    this.progress.style.width = `${view.phase === "active" ? Math.max(0, 1 - view.remaining / Math.max(1, view.total)) * 100 : 100}%`;
    this.openButton.disabled = view.phase !== "prepare";
    text(this.openButton, view.phase === "prepare" ? "B · Quartermaster" : "Uplink offline");
    this.summary.hidden = view.phase !== "over";
    if (this.open && view.phase !== "prepare") this.setOpen(false);
    this.placeActions();
    if (view.notice && view.notice.serial !== this.notice) {
      this.notice = view.notice.serial; text(this.cue, view.notice.text); this.cue.dataset.tone = view.notice.tone;
      this.cue.classList.remove("sg-announce"); void this.cue.offsetWidth; this.cue.classList.add("sg-announce");
      text(this.feedback, view.notice.text);
    }
    const signature = JSON.stringify([view.shop, view.actions, view.summary]);
    if (signature !== this.signature) {
      this.signature = signature;
      this.offers = view.shop?.offers ?? [];
      text(this.shopTitle, view.shop?.title ?? "Supplies");
      this.renderGroups(); this.renderRows(); this.renderActions();
      this.summaryFacts.replaceChildren(...(view.summary ?? []).flatMap((f) => [el("dt", "", f.label), el("dd", "", f.value)]));
    }
    this.clock(tick);
  }
  clock(tick: number): void {
    if (!this.model || this.model.phase !== "prepare") return;
    const left = screenSeconds(this.model, tick);
    if (left === this.left) return;
    this.left = left; text(this.count, `${left}s`); text(this.shopClock, `Next breach in ${left}s`);
    this.shopClock.classList.toggle("sg-urgent", left <= 5);
  }
  private renderGroups(): void {
    const groups = [...new Set(this.offers.map((o) => o.group))];
    if (!groups.includes(this.group)) this.group = groups[0] ?? "";
    this.tabs.replaceChildren(...groups.map((g) => {
      const button = el("button", g === this.group ? "sg-current" : "", g);
      button.setAttribute("aria-pressed", String(g === this.group));
      button.onclick = () => { this.group = g; this.selected = ""; this.renderGroups(); this.renderRows(); };
      return button;
    }));
  }
  private renderRows(): void {
    const offers = this.offers.filter((o) => o.group === this.group);
    if (!offers.some((o) => o.id === this.selected)) this.selected = offers[0]?.id ?? "";
    this.rowButtons = offers.map((o) => {
      const button = el("button", "sg-offer"); button.dataset.id = o.id;
      const label = el("span", "sg-offer-name", o.name), price = el("span", "sg-price", money(o.price));
      button.append(label, price); button.classList.toggle("sg-unavailable", !!o.locked);
      button.onclick = () => this.select(o.id); button.onfocus = () => this.select(o.id);
      button.setAttribute("aria-label", `${o.name}, ${o.price} salvage${o.locked ? `, ${o.locked}` : ""}`);
      return button;
    });
    this.rows.replaceChildren(...this.rowButtons); this.select(this.selected);
  }
  private select(id: string): void {
    this.selected = id;
    const o = this.offers.find((o) => o.id === id);
    for (const button of this.rowButtons) { button.classList.toggle("sg-selected", button.dataset.id === id); button.setAttribute("aria-pressed", String(button.dataset.id === id)); }
    if (!o) { text(this.name, "No supplies available"); this.purchase.disabled = true; this.picture.replaceChildren(); return; }
    text(this.name, o.name); text(this.detail, o.detail);
    this.purchase.disabled = !!o.locked;
    text(this.purchase, o.locked || `Acquire · ${money(o.price)} salvage`);
    if (o.item && ITEMS.find(o.item)) this.picture.innerHTML = glyphSvg(iconOf(o.item), "sg-glyph");
    else this.picture.innerHTML = '<svg viewBox="0 0 120 70" aria-hidden="true"><path d="M49 12h22v12h13v22H71v13H49V46H36V24h13z" fill="none" stroke="currentColor" stroke-width="3"/><path d="M12 35h16m64 0h16" stroke="currentColor" stroke-width="2"/></svg>';
  }
  private renderActions(): void {
    this.actions.replaceChildren(...(this.model?.actions ?? []).map((a) => {
      const button = el("button", "sg-action", a.label);
      button.onclick = () => { this.toggle(false); this.send(a.command); };
      return button;
    }));
  }
  private placeActions(): void {
    const target = this.open ? this.shopFoot : this.model?.phase === "over" ? this.summary : this.root;
    if (this.actions.parentElement !== target) target.append(this.actions);
  }
  move(step: number): void {
    const i = this.rowButtons.findIndex((b) => b.dataset.id === this.selected);
    const button = this.rowButtons[(i + step + this.rowButtons.length) % this.rowButtons.length];
    if (button) { this.select(button.dataset.id!); button.focus({ preventScroll: true }); button.scrollIntoView({ block: "nearest" }); }
  }
  buy(): void {
    const offer = this.offers.find((o) => o.id === this.selected);
    if (!offer || offer.locked || !this.model?.shop || this.model.phase !== "prepare") return;
    text(this.feedback, `Requesting ${offer.name}…`);
    this.send(`${this.model.shop.command} ${offer.id}`);
  }
  dispose(): void { this.root.remove(); }
}
