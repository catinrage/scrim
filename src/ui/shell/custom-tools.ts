/**
 * Search + 10-per-page pagination toolbar for Play → Custom and Host → Custom (`src/ui/shell/view.ts`).
 */
import { el } from "../dom";
import type { CustomPageInfo } from "./model";

export interface CustomToolsHandlers {
  readonly search: (text: string) => void;
  readonly page: (dir: 1 | -1) => void;
}

export class CustomToolsBar {
  readonly root: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly clearBtn: HTMLButtonElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly pageLabel: HTMLElement;

  constructor(private readonly handlers: CustomToolsHandlers) {
    this.root = el("div", "shell-custom-tools");
    this.root.hidden = true;

    const searchWrap = el("div", "shell-search");
    this.input = document.createElement("input");
    this.input.type = "search";
    this.input.className = "shell-search-input";
    this.input.placeholder = "Search custom games…";
    this.input.maxLength = 64;
    this.input.autocomplete = "off";
    this.input.spellcheck = false;
    this.input.setAttribute("aria-label", "Search custom games");
    this.input.addEventListener("input", () => this.handlers.search(this.input.value));
    this.input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.code === "Escape") {
        e.preventDefault();
        if (this.input.value !== "") this.handlers.search("");
        else this.input.blur();
      } else if (e.code === "ArrowDown" || e.code === "ArrowUp" || e.code === "Enter") {
        e.preventDefault();
        this.input.blur();
      }
    });
    this.input.addEventListener("keyup", (e) => e.stopPropagation());

    this.clearBtn = el("button", "shell-search-clear", "×");
    this.clearBtn.type = "button";
    this.clearBtn.tabIndex = -1;
    this.clearBtn.hidden = true;
    this.clearBtn.setAttribute("aria-label", "Clear search");
    this.clearBtn.addEventListener("click", () => {
      this.handlers.search("");
      this.input.focus();
    });
    searchWrap.append(this.input, this.clearBtn);

    const pager = el("div", "shell-pager");
    this.prevBtn = el("button", "shell-page-btn", "‹");
    this.prevBtn.type = "button";
    this.prevBtn.tabIndex = -1;
    this.prevBtn.setAttribute("aria-label", "Previous page");
    this.prevBtn.addEventListener("click", () => this.handlers.page(-1));

    this.pageLabel = el("span", "shell-page-label k-label");

    this.nextBtn = el("button", "shell-page-btn", "›");
    this.nextBtn.type = "button";
    this.nextBtn.tabIndex = -1;
    this.nextBtn.setAttribute("aria-label", "Next page");
    this.nextBtn.addEventListener("click", () => this.handlers.page(1));

    pager.append(this.prevBtn, this.pageLabel, this.nextBtn);
    this.root.append(searchWrap, pager);
  }

  get typing(): boolean {
    return typeof document !== "undefined" && document.activeElement === this.input;
  }

  blur(): void {
    if (this.typing) this.input.blur();
  }

  render(visible: boolean, info: CustomPageInfo): void {
    this.root.hidden = !visible;
    if (!visible) {
      this.blur();
      return;
    }
    if (this.input.value !== info.query) this.input.value = info.query;
    this.clearBtn.hidden = info.query === "";
    this.prevBtn.disabled = info.page <= 0;
    this.nextBtn.disabled = info.page >= info.pageCount - 1;
    this.pageLabel.textContent = info.pageCount > 1 ? `${info.page + 1} / ${info.pageCount}` : `${info.total}`;
    this.pageLabel.title = `${info.total} custom game${info.total === 1 ? "" : "s"}`;
  }
}
