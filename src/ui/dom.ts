/**
 * Small DOM helpers for the overlay (the ui track). Text goes in through
 * textContent; markup is built only from constants and escaped strings.
 */

/** Text made safe to place inside markup (copied from Sonic Sense's ui/html.ts). */
export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_COLOR_RE =
  /^rgba?\(\s*(?:\d{1,3}(?:\.\d+)?%?)\s*(?:,\s*|\s+)(?:\d{1,3}(?:\.\d+)?%?)\s*(?:,\s*|\s+)(?:\d{1,3}(?:\.\d+)?%?)(?:\s*[,/]\s*(?:0|1|0?\.\d+|\d{1,3}%))?\s*\)$/i;
const HSL_COLOR_RE =
  /^hsla?\(\s*(?:\d{1,3}(?:\.\d+)?(?:deg|rad|turn)?)\s*(?:,\s*|\s+)(?:\d{1,3}(?:\.\d+)?%)\s*(?:,\s*|\s+)(?:\d{1,3}(?:\.\d+)?%)(?:\s*[,/]\s*(?:0|1|0?\.\d+|\d{1,3}%))?\s*\)$/i;
const SAFE_COLOR_KEYWORDS = new Set(["transparent", "currentcolor"]);

/**
 * Validate a CSS color value before placing it in a `style` attribute or CSS custom property.
 * Accepts `#rgb`/`#rgba`/`#rrggbb`/`#rrggbbaa`, numeric `rgb()`/`rgba()`/`hsl()`/`hsla()`,
 * and `transparent`/`currentColor`. Returns null for anything else.
 */
export function safeCssColor(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (s.length === 0 || s.length > 64) return null;
  if (HEX_COLOR_RE.test(s) || RGB_COLOR_RE.test(s) || HSL_COLOR_RE.test(s)) return s;
  if (SAFE_COLOR_KEYWORDS.has(s.toLowerCase())) return s;
  return null;
}

/** Build a safe ` style="<prop>:<color>"` attribute fragment, or `""` when `color` is missing or invalid. */
export function styleColorAttr(prop: string, color: string | null | undefined): string {
  const safe = safeCssColor(color);
  return safe ? ` style="${prop}:${safe}"` : "";
}

/**
 * Hint text with [Key] tokens rendered as keycaps (Sonic Sense's formatHint). `labels`: what the bindings print
 * instead of a key's own label (ui/key-labels.ts) — a cap whose key was given away keeps its own label on it
 * (`data-key`), so it can be printed afresh.
 */
export function formatKeys(text: string, labels: ReadonlyMap<string, string> | null = null): string {
  return text
    .split(/(\[[^\]]+\])/)
    .map((piece) => {
      if (!/^\[[^\]]+\]$/.test(piece)) return escapeHtml(piece);
      const key = piece.slice(1, -1);
      const now = labels?.get(key);
      return now === undefined ? `<kbd>${escapeHtml(key)}</kbd>` : `<kbd data-key="${escapeHtml(key)}">${escapeHtml(now)}</kbd>`;
    })
    .join("");
}

/** Create an element with a class list and optional text. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Create an element from trusted markup (constants and escaped strings only). */
export function fromHtml(html: string): HTMLElement {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}

/** The descendant with `data-ui="name"` (throws when the markup lacks it). */
export function part<T extends HTMLElement = HTMLElement>(root: ParentNode, name: string): T {
  const node = root.querySelector<T>(`[data-ui="${name}"]`);
  if (!node) throw new Error(`UI: missing [data-ui="${name}"]`);
  return node;
}

/**
 * Writes that skip the DOM when nothing changed: the HUD updates every frame
 * but its numbers change a few times a second.
 */
export class Writer {
  private readonly last = new WeakMap<Node, string>();

  text(node: HTMLElement, value: string): void {
    if (this.last.get(node) === value) return;
    this.last.set(node, value);
    node.textContent = value;
  }

  html(node: HTMLElement, value: string): void {
    if (this.last.get(node) === `<${value}`) return;
    this.last.set(node, `<${value}`);
    node.innerHTML = value;
  }

  /** A data-* attribute (attribute writes restyle even when the value is the same). */
  data(node: HTMLElement, key: string, value: string): void {
    if (node.dataset[key] !== value) node.dataset[key] = value;
  }

  /** A CSS custom property (e.g. a bar's --fill). */
  prop(node: HTMLElement, name: string, value: string): void {
    const key = `${name}:${value}`;
    const store = propCache(node);
    if (store.get(name) === key) return;
    store.set(name, key);
    node.style.setProperty(name, value);
  }
}

const PROPS = new WeakMap<Node, Map<string, string>>();
function propCache(node: Node): Map<string, string> {
  let m = PROPS.get(node);
  if (!m) {
    m = new Map();
    PROPS.set(node, m);
  }
  return m;
}

/** Show or hide `node`, touching the `hidden` attribute only when it changes (setting it restyles every time). */
export function show(node: HTMLElement, on: boolean): void {
  if (node.hidden === on) node.hidden = !on;
}

/** Restart a CSS animation on `node` by toggling `cls` (a reflow in between). */
export function replay(node: HTMLElement, cls: string): void {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}

