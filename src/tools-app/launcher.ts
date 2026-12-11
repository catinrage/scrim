/**
 * Workshop Project Launcher Screen (Dota 2 Workshop Tools hub).
 *
 * Displays:
 * - Your Custom Games (`addons/` folder packages + browser-session projects)
 *   with Open Studio, Open Folder, and Launch in Scrim buttons.
 * - `+ Create New Custom Game` modal with auto-slugified Package ID, Author,
 *   Base Mode, and Starting Map (including Blank Arena).
 * - Shipped Starter Templates (Gun Game, One in the Chamber, Knife Arena,
 *   Infection, VIP Escort, Hyper Arena) with Clone into Addons.
 * - Quick Open Hammer strip to inspect/tweak any built-in map without a package.
 */
import type { AddonMeta } from "../client/addon-meta";
import { STARTER_CUSTOM_GAMES, type StarterCustomGame } from "../custom-games/catalog";
import { templateMaps } from "../editor/palette";
import { el } from "../ui/dom";
import { PACKAGE_ID_RE, slugifyPackageId } from "./bridge";
import {
  BASE_MODE_OPTIONS,
  STUDIO_TEMPLATE_OPTIONS,
  startingMapOptions,
  type NewProjectSpec,
  type StudioStarterTemplate,
} from "./project-factory";

export interface LauncherHooks {
  onRefresh(): Promise<void>;
  onOpenProject(id: string): Promise<void>;
  onRevealProject(id: string): Promise<void>;
  onRevealAddonsRoot(): Promise<void>;
  onLaunchProject(meta: AddonMeta): Promise<void>;
  onCreateProject(spec: NewProjectSpec): Promise<string | null>;
  onCloneStarter(starter: StarterCustomGame): Promise<void>;
  onQuickOpenHammer(mapId: string): void;
  canRevealFolder(): boolean;
}

export class WorkshopLauncher {
  readonly root: HTMLElement;
  private readonly projectsGrid: HTMLElement;
  private readonly projectCount: HTMLElement;
  private readonly revealRootBtn: HTMLButtonElement;
  private readonly modalBackdrop: HTMLElement;
  private readonly titleInput: HTMLInputElement;
  private readonly idInput: HTMLInputElement;
  private readonly authorInput: HTMLInputElement;
  private readonly templateSelect: HTMLSelectElement;
  private readonly modeSelect: HTMLSelectElement;
  private readonly mapSelect: HTMLSelectElement;
  private readonly modalError: HTMLElement;
  private readonly modalSubmit: HTMLButtonElement;
  private idManuallyEdited = false;

  constructor(private readonly hooks: LauncherHooks) {
    this.root = el("div", "st-launcher");

    // --------------------------------------------------------- Top Header
    const header = el("header", "st-launch-head");
    const brand = el("div", "st-brand");
    brand.append(
      el("span", "st-brand-eyebrow k-label k-label--gold", "SCRIM TOOLS"),
      el("h1", "st-brand-title", "WORKSHOP STUDIO"),
    );

    const actions = el("div", "st-launch-actions");
    const refreshBtn = el("button", "ed-btn", "Refresh");
    refreshBtn.type = "button";
    refreshBtn.addEventListener("click", () => void this.hooks.onRefresh());

    this.revealRootBtn = el("button", "ed-btn", "Open addons/");
    this.revealRootBtn.type = "button";
    this.revealRootBtn.addEventListener("click", () => void this.hooks.onRevealAddonsRoot());

    const quickHammerBtn = el("button", "ed-btn", "Quick Open Hammer");
    quickHammerBtn.type = "button";
    quickHammerBtn.addEventListener("click", () => this.hooks.onQuickOpenHammer("dust-yard"));

    const createBtn = el("button", "ed-btn ed-btn--gold", "+ Create New Custom Game");
    createBtn.type = "button";
    createBtn.addEventListener("click", () => this.openCreateModal());

    actions.append(refreshBtn, this.revealRootBtn, quickHammerBtn, createBtn);
    header.append(brand, actions);

    // --------------------------------------------------------- Body Scroll
    const body = el("div", "st-launch-body");

    // Section 1: Your Custom Games
    const yoursSec = el("section", "st-launch-sec");
    const yoursHead = el("div", "st-sec-head");
    const yoursTitle = el("div", "st-sec-title-wrap");
    yoursTitle.append(
      el("span", "k-label k-label--gold", "YOUR CUSTOM GAMES"),
      el("span", "st-sec-sub", "Folder packages in addons/"),
    );
    this.projectCount = el("span", "st-count-pill k-label k-label--dim", "0 PACKAGES");
    yoursHead.append(yoursTitle, this.projectCount);
    this.projectsGrid = el("div", "st-card-grid");
    yoursSec.append(yoursHead, this.projectsGrid);

    // Section 2: Shipped Starter Templates
    const startersSec = el("section", "st-launch-sec");
    const startersHead = el("div", "st-sec-head");
    const startersTitle = el("div", "st-sec-title-wrap");
    startersTitle.append(
      el("span", "k-label k-label--gold", "SHIPPED STARTER TEMPLATES"),
      el("span", "st-sec-sub", "Clone any example into a full editable addon package"),
    );
    startersHead.append(startersTitle);
    const startersGrid = el("div", "st-card-grid st-card-grid--starters");
    for (const starter of STARTER_CUSTOM_GAMES) {
      startersGrid.append(this.buildStarterCard(starter));
    }
    startersSec.append(startersHead, startersGrid);

    // Section 3: Quick Open Hammer on Built-in Maps
    const mapsSec = el("section", "st-launch-sec");
    const mapsHead = el("div", "st-sec-head");
    const mapsTitle = el("div", "st-sec-title-wrap");
    mapsTitle.append(
      el("span", "k-label k-label--gold", "QUICK OPEN HAMMER"),
      el("span", "st-sec-sub", "Inspect or tweak any built-in map live in WebGL2"),
    );
    mapsHead.append(mapsTitle);
    const mapsStrip = el("div", "st-map-strip");
    for (const m of templateMaps()) {
      const btn = el("button", "st-map-chip");
      btn.type = "button";
      btn.append(
        el("span", "st-map-chip-name", m.name),
        el("span", "st-map-chip-id", m.id),
      );
      btn.addEventListener("click", () => this.hooks.onQuickOpenHammer(m.id));
      mapsStrip.append(btn);
    }
    mapsSec.append(mapsHead, mapsStrip);

    body.append(yoursSec, startersSec, mapsSec);

    // --------------------------------------------------------- Create Modal
    this.modalBackdrop = el("div", "ed-modal-backdrop");
    this.modalBackdrop.hidden = true;
    const modal = el("form", "ed-modal st-create-modal");
    modal.append(el("h2", "ed-modal-title", "Create New Custom Game"));

    this.titleInput = el("input", "st-input");
    this.titleInput.type = "text";
    this.titleInput.maxLength = 40;
    this.titleInput.required = true;
    this.titleInput.placeholder = "e.g. Desert Showdown";

    this.idInput = el("input", "st-input st-input--mono");
    this.idInput.type = "text";
    this.idInput.maxLength = 32;
    this.idInput.required = true;
    this.idInput.placeholder = "desert-showdown";

    this.authorInput = el("input", "st-input");
    this.authorInput.type = "text";
    this.authorInput.maxLength = 40;
    this.authorInput.placeholder = "Optional author name";

    this.templateSelect = el("select", "st-select");
    for (const t of STUDIO_TEMPLATE_OPTIONS) {
      const opt = el("option", "", t.label);
      opt.value = t.id;
      this.templateSelect.append(opt);
    }

    this.modeSelect = el("select", "st-select");
    for (const m of BASE_MODE_OPTIONS) {
      const opt = el("option", "", m.label);
      opt.value = m.id;
      this.modeSelect.append(opt);
    }

    this.mapSelect = el("select", "st-select");
    for (const m of startingMapOptions()) {
      const opt = el("option", "", m.label);
      opt.value = m.id;
      this.mapSelect.append(opt);
    }

    this.modalError = el("div", "st-modal-error");
    this.modalError.hidden = true;

    const modalActions = el("div", "ed-modal-actions");
    const cancelBtn = el("button", "ed-btn", "Cancel");
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => this.closeCreateModal());
    this.modalSubmit = el("button", "ed-btn ed-btn--gold", "Create & Open Studio");
    this.modalSubmit.type = "submit";
    modalActions.append(cancelBtn, this.modalSubmit);

    modal.append(
      this.modalField("Title", this.titleInput),
      this.modalField("Package ID (folder name)", this.idInput),
      this.modalField("Author", this.authorInput),
      this.modalField("Starter Template", this.templateSelect),
      this.modalField("Base Mode", this.modeSelect),
      this.modalField("Starting Map", this.mapSelect),
      this.modalError,
      modalActions,
    );

    this.titleInput.addEventListener("input", () => {
      if (!this.idManuallyEdited) {
        this.idInput.value = slugifyPackageId(this.titleInput.value);
      }
      this.validateModal();
    });
    this.idInput.addEventListener("input", () => {
      this.idManuallyEdited = this.idInput.value.trim().length > 0;
      this.validateModal();
    });
    modal.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.submitCreateModal();
    });
    this.modalBackdrop.addEventListener("click", (e) => {
      if (e.target === this.modalBackdrop) this.closeCreateModal();
    });

    this.modalBackdrop.append(modal);
    this.root.append(header, body, this.modalBackdrop);
  }

  renderProjects(packages: readonly AddonMeta[]): void {
    const canReveal = this.hooks.canRevealFolder();
    this.revealRootBtn.hidden = !canReveal;
    this.projectCount.textContent = `${packages.length} ${packages.length === 1 ? "PACKAGE" : "PACKAGES"}`;
    this.projectsGrid.replaceChildren();

    if (packages.length === 0) {
      const empty = el("div", "st-empty-card");
      empty.append(
        el("div", "st-empty-title", "No Custom Game Packages Yet"),
        el(
          "p",
          "st-empty-note",
          "Create a new custom game package or clone a shipped starter template below to open Hammer, Rules, Attributes, and .scrimpack tools.",
        ),
      );
      const cta = el("button", "ed-btn ed-btn--gold", "+ Create Your First Custom Game");
      cta.type = "button";
      cta.addEventListener("click", () => this.openCreateModal());
      empty.append(cta);
      this.projectsGrid.append(empty);
      return;
    }

    for (const meta of packages) {
      this.projectsGrid.append(this.buildProjectCard(meta, canReveal));
    }
  }

  openCreateModal(): void {
    this.idManuallyEdited = false;
    this.titleInput.value = "";
    this.idInput.value = "";
    this.authorInput.value = "";
    this.templateSelect.value = "standard";
    this.modeSelect.value = "tdm";
    this.mapSelect.value = "dust-yard";
    this.modalError.hidden = true;
    this.modalSubmit.disabled = false;
    this.modalSubmit.textContent = "Create & Open Studio";
    this.modalBackdrop.hidden = false;
    this.titleInput.focus();
  }

  closeCreateModal(): void {
    this.modalBackdrop.hidden = true;
  }

  private buildProjectCard(meta: AddonMeta, canReveal: boolean): HTMLElement {
    const card = el("article", "st-project-card");

    const top = el("div", "st-proj-top");
    const titleWrap = el("div", "st-proj-title-wrap");
    titleWrap.append(
      el("h3", "st-proj-title", meta.title),
      el("span", "st-proj-id", meta.id ?? meta.file),
    );
    const ver = el("span", "st-tag", `v${meta.version ?? "1.0.0"}`);
    top.append(titleWrap, ver);

    const metaRow = el("div", "st-proj-meta");
    metaRow.append(
      el("span", "st-tag st-tag--mode", meta.mode.toUpperCase()),
      el("span", "st-tag", meta.hasCustomMap ? `Custom Map (${meta.map})` : `Map: ${meta.map ?? "default"}`),
    );
    if (meta.author) metaRow.append(el("span", "st-tag st-tag--dim", `by ${meta.author}`));

    const blurb = el("p", "st-proj-blurb", meta.blurb);

    const btns = el("div", "st-proj-actions");
    const openBtn = el("button", "ed-btn ed-btn--gold", "Open Studio");
    openBtn.type = "button";
    openBtn.addEventListener("click", () => void this.hooks.onOpenProject(meta.file));

    const folderBtn = el("button", "ed-btn", "Open Folder");
    folderBtn.type = "button";
    folderBtn.disabled = !canReveal;
    folderBtn.title = canReveal ? `Open addons/${meta.file}/` : "Available in the Scrim Desktop app";
    folderBtn.addEventListener("click", () => void this.hooks.onRevealProject(meta.file));

    const launchBtn = el("button", "ed-btn", "▶ Launch in Scrim");
    launchBtn.type = "button";
    launchBtn.addEventListener("click", () => void this.hooks.onLaunchProject(meta));

    btns.append(openBtn, folderBtn, launchBtn);
    card.append(top, metaRow, blurb, btns);
    return card;
  }

  private buildStarterCard(starter: StarterCustomGame): HTMLElement {
    const card = el("article", "st-project-card st-starter-card");
    const top = el("div", "st-proj-top");
    top.append(
      el("h3", "st-proj-title", starter.title),
      el("span", "st-tag st-tag--mode", starter.mode.toUpperCase()),
    );
    const metaRow = el("div", "st-proj-meta");
    metaRow.append(
      el("span", "st-tag", `Map: ${starter.map}`),
      el("span", "st-tag st-tag--dim", starter.file),
    );
    const blurb = el("p", "st-proj-blurb", starter.blurb);
    const btns = el("div", "st-proj-actions");
    const cloneBtn = el("button", "ed-btn ed-btn--gold", "Clone into Addons");
    cloneBtn.type = "button";
    cloneBtn.addEventListener("click", () => {
      cloneBtn.disabled = true;
      cloneBtn.textContent = "Cloning…";
      void this.hooks.onCloneStarter(starter).finally(() => {
        cloneBtn.disabled = false;
        cloneBtn.textContent = "Clone into Addons";
      });
    });
    btns.append(cloneBtn);
    card.append(top, metaRow, blurb, btns);
    return card;
  }

  private validateModal(): boolean {
    const title = this.titleInput.value.trim();
    const id = this.idInput.value.trim();
    if (!title) {
      this.showModalError("Enter a title for your custom game.");
      return false;
    }
    if (!PACKAGE_ID_RE.test(id)) {
      this.showModalError("Package ID must be 1–32 lowercase letters, digits, or hyphens (starting with letter/digit).");
      return false;
    }
    this.modalError.hidden = true;
    return true;
  }

  private showModalError(msg: string): void {
    this.modalError.textContent = msg;
    this.modalError.hidden = false;
  }

  private async submitCreateModal(): Promise<void> {
    if (!this.validateModal()) return;
    this.modalSubmit.disabled = true;
    this.modalSubmit.textContent = "Creating…";
    const err = await this.hooks.onCreateProject({
      title: this.titleInput.value.trim(),
      id: this.idInput.value.trim(),
      author: this.authorInput.value.trim() || undefined,
      template: this.templateSelect.value as StudioStarterTemplate,
      baseMode: this.modeSelect.value,
      startingMap: this.mapSelect.value,
    });
    this.modalSubmit.disabled = false;
    this.modalSubmit.textContent = "Create & Open Studio";
    if (err) {
      this.showModalError(err);
      return;
    }
    this.closeCreateModal();
  }

  private modalField(label: string, control: HTMLElement): HTMLElement {
    const wrap = el("label", "st-field");
    wrap.append(el("span", "st-field-lbl k-label k-label--dim", label), control);
    return wrap;
  }
}
