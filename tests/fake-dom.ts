/**
 * A small fake DOM (not a test file itself), for tests of what the page's UI
 * leaves behind without a browser: the real HUD, menus, panels and shell are
 * built in it, and a test counts what is still there afterwards — the
 * elements under the document, the listeners on the window, the document and
 * those elements (`census`).
 *
 * It does what the game's UI asks of a DOM and no more: elements and text in
 * a tree (append, remove, replace), attributes, classes, `data-*`, inline
 * styles, `hidden`; markup parsed from the game's own templates (`innerHTML`:
 * tags, attributes, text, the few entities it writes); the selectors its code
 * uses (a tag, a class, an id, an attribute, descendants, a list of them);
 * events that bubble (`click`), the focus, and a 2D canvas context that draws
 * nothing. Nothing is laid out and nothing is painted.
 *
 * `installFakeDom()` puts it on the globals (`document`, `window`, the
 * element classes `instanceof` asks for) and `restore()` takes it off again,
 * leaving them exactly as they were.
 */

type Handler = (event: unknown) => void;

interface Listener {
  readonly type: string;
  readonly handler: Handler;
  readonly capture: boolean;
}

const captureOf = (options: unknown): boolean => (typeof options === "boolean" ? options : !!(options as { capture?: boolean } | undefined)?.capture);

export class FakeEventTarget {
  readonly listeners: Listener[] = [];

  addEventListener(type: string, handler: Handler, options?: unknown): void {
    const capture = captureOf(options);
    if (this.listeners.some((l) => l.type === type && l.handler === handler && l.capture === capture)) return;
    this.listeners.push({ type, handler, capture });
  }

  removeEventListener(type: string, handler: Handler, options?: unknown): void {
    const capture = captureOf(options);
    const at = this.listeners.findIndex((l) => l.type === type && l.handler === handler && l.capture === capture);
    if (at >= 0) this.listeners.splice(at, 1);
  }

  /** Call this target's own listeners for `event` (no bubbling: see FakeNode.dispatchEvent). */
  fire(event: { type: string }): void {
    for (const l of [...this.listeners]) if (l.type === event.type) l.handler(event);
  }

  dispatchEvent(event: { type: string }): boolean {
    this.fire(event);
    return true;
  }
}

/** An event as a handler sees it: its type, whether it bubbles, and the calls a handler may make on it (they do nothing). */
export function fakeEvent(type: string, fields: Record<string, unknown> = {}): { type: string; bubbles: boolean } & Record<string, unknown> {
  return { type, bubbles: true, repeat: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...fields };
}

/** A canvas context, an animation, anything asked of and never looked at: every method does nothing, every value reads 0. */
function inert(): unknown {
  const kept = new Map<PropertyKey, unknown>();
  return new Proxy(function () {}, {
    get(_target, key) {
      if (kept.has(key)) return kept.get(key);
      if (key === "then" || typeof key === "symbol") return undefined;
      if (key === "width" || key === "height" || key === "data") return key === "data" ? new Uint8ClampedArray(4) : 0;
      const made = inert();
      kept.set(key, made);
      return made;
    },
    set(_target, key, value) {
      kept.set(key, value);
      return true;
    },
    apply: () => inert(),
  });
}

export class FakeNode extends FakeEventTarget {
  parentNode: FakeElement | null = null;
  readonly childNodes: FakeNode[] = [];
  /** The document it was made by (set as it is created). */
  ownerDocument: FakeDocument | null = null;

  get parentElement(): FakeElement | null {
    return this.parentNode;
  }

  get isConnected(): boolean {
    for (let n: FakeNode | null = this; n; n = n.parentNode) if (n === n.ownerDocument?.documentElement) return true;
    return false;
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }

  set textContent(value: string) {
    this.clear();
    if (value !== "") this.insert(new FakeText(String(value)), null);
  }

  remove(): void {
    const parent = this.parentNode;
    if (!parent) return;
    parent.childNodes.splice(parent.childNodes.indexOf(this), 1);
    this.parentNode = null;
    this.ownerDocument?.left(this);
  }

  contains(other: FakeNode | null): boolean {
    for (let n = other; n; n = n.parentNode) if (n === this) return true;
    return false;
  }

  /** Put `node` in before `before` (null: at the end), out of wherever it was. */
  protected insert(node: FakeNode, before: FakeNode | null): void {
    node.remove();
    node.parentNode = this as unknown as FakeElement;
    node.ownerDocument ??= this.ownerDocument;
    const at = before ? this.childNodes.indexOf(before) : -1;
    if (at >= 0) this.childNodes.splice(at, 0, node);
    else this.childNodes.push(node);
  }

  protected clear(): void {
    for (const c of this.childNodes) {
      c.parentNode = null;
      this.ownerDocument?.left(c);
    }
    this.childNodes.length = 0;
  }

  /** An event that bubbles goes up the tree, its `target` this node. */
  override dispatchEvent(given: { type: string; bubbles?: boolean }): boolean {
    // (A real event — the game's own `CustomEvent` — is read down to what a handler looks at: its getters are its own.)
    const event =
      typeof Event !== "undefined" && given instanceof Event
        ? { type: given.type, bubbles: given.bubbles, detail: (given as CustomEvent<unknown>).detail, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }
        : given;
    const shown = Object.create(event, { target: { value: this } }) as { type: string };
    this.fire(shown);
    if (event.bubbles) for (let n = this.parentNode; n; n = n.parentNode) n.fire(shown);
    if (event.bubbles && this.isConnected) {
      this.ownerDocument?.fire(shown);
      this.ownerDocument?.window.fire(shown);
    }
    return true;
  }
}

export class FakeText extends FakeNode {
  constructor(public data: string) {
    super();
  }

  override get textContent(): string {
    return this.data;
  }

  override set textContent(value: string) {
    this.data = String(value);
  }
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", middot: "·", times: "×", minus: "−", ndash: "–", mdash: "—" };
const decode = (text: string): string => text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, name: string) => (name[0] === "#" ? String.fromCodePoint(name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : (ENTITIES[name] ?? all)));
const VOID = new Set(["input", "img", "br", "hr", "meta", "link"]);

/** Parse the game's own markup into `parent` (its templates: well formed, attributes quoted or bare). */
function parseInto(doc: FakeDocument, parent: FakeElement, html: string): void {
  const stack: FakeElement[] = [parent];
  const token = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*(\/?)>|([^<]+)/g;
  for (let m = token.exec(html); m; m = token.exec(html)) {
    const top = stack[stack.length - 1]!;
    if (m[1] !== undefined) {
      // A closing tag: back to its element's parent (the templates are well formed).
      if (stack.length > 1) stack.pop();
    } else if (m[2] !== undefined) {
      const el = doc.createElement(m[2]);
      const attr = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g;
      for (let a = attr.exec(m[3] ?? ""); a; a = attr.exec(m[3] ?? "")) el.setAttribute(a[1]!, decode(a[2] ?? a[3] ?? a[4] ?? ""));
      top.append(el);
      if (m[4] !== "/" && !VOID.has(el.localName)) stack.push(el);
    } else if (m[5] !== undefined) {
      top.append(decode(m[5]));
    }
  }
}

/** A simple selector's parts: `tag.class#id[attr=value]`. */
interface Simple {
  tag: string | null;
  classes: string[];
  id: string | null;
  attrs: { name: string; value: string | null }[];
}

function parseCompound(text: string): Simple {
  const s: Simple = { tag: null, classes: [], id: null, attrs: [] };
  const part = /([a-zA-Z][\w-]*|\*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
  for (let m = part.exec(text); m; m = part.exec(text)) {
    if (m[1] !== undefined) s.tag = m[1] === "*" ? null : m[1].toLowerCase();
    else if (m[2] !== undefined) s.classes.push(m[2]);
    else if (m[3] !== undefined) s.id = m[3];
    else if (m[4] !== undefined) s.attrs.push({ name: m[4], value: m[5] ?? m[6] ?? m[7] ?? null });
  }
  return s;
}

/** A selector list as its code uses them: compounds joined by descendants, lists by commas. */
const parseSelector = (text: string): Simple[][] => text.split(",").map((one) => one.trim().split(/\s+/).map(parseCompound));

function matchesSimple(el: FakeElement, s: Simple): boolean {
  if (s.tag !== null && el.localName !== s.tag) return false;
  if (s.id !== null && el.id !== s.id) return false;
  for (const c of s.classes) if (!el.classList.contains(c)) return false;
  for (const a of s.attrs) {
    const v = el.getAttribute(a.name);
    if (v === null || (a.value !== null && v !== a.value)) return false;
  }
  return true;
}

function matchesChain(el: FakeElement, chain: readonly Simple[]): boolean {
  if (!matchesSimple(el, chain[chain.length - 1]!)) return false;
  let at = chain.length - 2;
  for (let n = el.parentNode; n && at >= 0; n = n.parentNode) if (matchesSimple(n, chain[at]!)) at--;
  return at < 0;
}

/** `class` as a set that the element's `className` reads. */
class ClassList {
  private readonly names = new Set<string>();
  get length(): number {
    return this.names.size;
  }
  get value(): string {
    return [...this.names].join(" ");
  }
  set value(text: string) {
    this.names.clear();
    for (const n of text.split(/\s+/)) if (n) this.names.add(n);
  }
  add(...names: string[]): void {
    for (const n of names) this.names.add(n);
  }
  remove(...names: string[]): void {
    for (const n of names) this.names.delete(n);
  }
  contains(name: string): boolean {
    return this.names.has(name);
  }
  toggle(name: string, force?: boolean): boolean {
    const on = force ?? !this.names.has(name);
    if (on) this.names.add(name);
    else this.names.delete(name);
    return on;
  }
}

/** Inline styles: the properties set, by name; anything assigned is kept. */
function styles(): Record<string, unknown> {
  const props = new Map<string, string>();
  const own: Record<string, unknown> = {
    setProperty: (name: string, value: string) => void props.set(name, String(value)),
    getPropertyValue: (name: string) => props.get(name) ?? "",
    removeProperty: (name: string) => void props.delete(name),
  };
  return new Proxy(own, {
    get: (t, key) => (typeof key === "string" && !(key in t) ? (props.get(key) ?? "") : t[key as string]),
    set: (_t, key, value) => {
      if (typeof key === "string") props.set(key, String(value));
      return true;
    },
  });
}

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Attributes that are the element's own properties, read where no attribute was set (`input.type = "checkbox"`). */
const REFLECTED = new Set(["type", "value", "min", "max", "step", "src", "alt", "title", "role", "href"]);

export class FakeElement extends FakeNode {
  readonly localName: string;
  readonly classList = new ClassList();
  readonly style = styles();
  readonly dataset: Record<string, string>;
  private readonly attributes = new Map<string, string>();
  /** A canvas' size (and anything else laid out: nothing is, here). */
  width = 0;
  height = 0;
  clientWidth = 1280;
  clientHeight = 720;
  offsetWidth = 0;
  tabIndex = -1;
  disabled = false;
  checked = false;
  inert = false;
  draggable = false;
  type = "";
  value = "";
  min = "";
  max = "";
  step = "";
  src = "";
  alt = "";
  title = "";
  htmlFor = "";
  loop = false;

  constructor(tag: string) {
    super();
    this.localName = tag.toLowerCase();
    const attrs = this.attributes;
    this.dataset = new Proxy({} as Record<string, string>, {
      get: (_t, key) => (typeof key === "string" ? attrs.get(`data-${kebab(key)}`) : undefined),
      set: (_t, key, value) => {
        if (typeof key === "string") attrs.set(`data-${kebab(key)}`, String(value));
        return true;
      },
      deleteProperty: (_t, key) => {
        if (typeof key === "string") attrs.delete(`data-${kebab(key)}`);
        return true;
      },
      has: (_t, key) => typeof key === "string" && attrs.has(`data-${kebab(key)}`),
    });
  }

  get tagName(): string {
    return this.localName.toUpperCase();
  }

  get id(): string {
    return this.attributes.get("id") ?? "";
  }

  set id(value: string) {
    this.attributes.set("id", value);
  }

  get className(): string {
    return this.classList.value;
  }

  set className(value: string) {
    this.classList.value = value;
  }

  get hidden(): boolean {
    return this.attributes.has("hidden");
  }

  set hidden(on: boolean) {
    if (on) this.attributes.set("hidden", "");
    else this.attributes.delete("hidden");
  }

  setAttribute(name: string, value: string): void {
    if (name === "class") this.classList.value = String(value);
    else if (REFLECTED.has(name)) (this as unknown as Record<string, string>)[name] = String(value);
    else this.attributes.set(name, String(value));
  }

  getAttribute(name: string): string | null {
    if (name === "class") return this.classList.length > 0 ? this.classList.value : null;
    if (REFLECTED.has(name)) return (this as unknown as Record<string, string>)[name] || null;
    return this.attributes.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.getAttribute(name) !== null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.attributes.has(name);
    if (on) this.attributes.set(name, "");
    else this.attributes.delete(name);
    return on;
  }

  get children(): FakeElement[] {
    return this.childNodes.filter((c): c is FakeElement => c instanceof FakeElement);
  }

  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  get lastElementChild(): FakeElement | null {
    return this.children.at(-1) ?? null;
  }

  /** A template's parsed content is the template itself here (`content.firstElementChild`). */
  get content(): FakeElement {
    return this;
  }

  /** Laid out: connected, and neither it nor anything above it hidden. */
  get offsetParent(): FakeElement | null {
    if (!this.isConnected) return null;
    for (let n: FakeElement | null = this; n; n = n.parentNode) if (n.hidden) return null;
    return this.parentNode;
  }

  private asNodes(items: readonly (FakeNode | string)[]): FakeNode[] {
    return items.map((i) => (typeof i === "string" ? Object.assign(new FakeText(i), { ownerDocument: this.ownerDocument }) : i));
  }

  append(...items: (FakeNode | string)[]): void {
    for (const n of this.asNodes(items)) this.insert(n, null);
  }

  prepend(...items: (FakeNode | string)[]): void {
    const first = this.childNodes[0] ?? null;
    for (const n of this.asNodes(items)) this.insert(n, first);
  }

  appendChild<T extends FakeNode>(node: T): T {
    this.insert(node, null);
    return node;
  }

  insertBefore<T extends FakeNode>(node: T, before: FakeNode | null): T {
    this.insert(node, before);
    return node;
  }

  removeChild<T extends FakeNode>(node: T): T {
    if (node.parentNode === this) node.remove();
    return node;
  }

  replaceChildren(...items: (FakeNode | string)[]): void {
    this.clear();
    this.append(...items);
  }

  after(...items: (FakeNode | string)[]): void {
    const parent = this.parentNode;
    if (!parent) return;
    const next = parent.childNodes[parent.childNodes.indexOf(this) + 1] ?? null;
    for (const n of this.asNodes(items)) parent.insertBefore(n, next);
  }

  get innerHTML(): string {
    return this.textContent;
  }

  set innerHTML(html: string) {
    this.clear();
    if (this.ownerDocument) parseInto(this.ownerDocument, this, html);
  }

  matches(selector: string): boolean {
    return parseSelector(selector).some((chain) => matchesChain(this, chain));
  }

  closest<T = FakeElement>(selector: string): T | null {
    for (let n: FakeElement | null = this; n; n = n.parentNode) if (n.matches(selector)) return n as unknown as T;
    return null;
  }

  querySelectorAll<T = FakeElement>(selector: string): T[] {
    const chains = parseSelector(selector);
    const out: FakeElement[] = [];
    const walk = (el: FakeElement): void => {
      for (const c of el.children) {
        if (chains.some((chain) => matchesChain(c, chain))) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out as unknown as T[];
  }

  querySelector<T = FakeElement>(selector: string): T | null {
    return this.querySelectorAll<T>(selector)[0] ?? null;
  }

  /** As a browser: nothing that is not laid out — hidden itself, or under something hidden — takes the focus. */
  focus(): void {
    if (this.ownerDocument && this.offsetParent !== null) this.ownerDocument.activeElement = this;
  }

  blur(): void {
    if (this.ownerDocument?.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
  }

  click(): void {
    if (!this.disabled) this.dispatchEvent(fakeEvent("click"));
  }

  scrollIntoView(): void {}

  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number; x: number; y: number } {
    return { left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight, x: 0, y: 0 };
  }

  /** A canvas' context: it draws nothing. */
  getContext(): unknown {
    return inert();
  }
}

/** The element classes the game's code asks `instanceof` of. */
export class FakeInputElement extends FakeElement {
  /** (An input and a button take the keyboard's focus unless told otherwise.) */
  override tabIndex = 0;
}
export class FakeButtonElement extends FakeElement {
  override tabIndex = 0;
}
export class FakeCanvasElement extends FakeElement {}

export class FakeWindow extends FakeEventTarget {
  devicePixelRatio = 1;
  innerWidth = 1280;
  innerHeight = 720;
  closed = 0;
  close(): void {
    this.closed++;
  }
}

export class FakeDocument extends FakeNode {
  readonly window = new FakeWindow();
  readonly documentElement: FakeElement;
  readonly body: FakeElement;
  activeElement: FakeElement;

  constructor() {
    super();
    this.documentElement = this.createElement("html");
    this.body = this.createElement("body");
    this.documentElement.append(this.body);
    this.activeElement = this.body;
  }

  /** `gone` was taken out of its parent: as in a browser, the focus does not stay on anything in it. */
  left(gone: FakeNode): void {
    if (this.activeElement !== this.body && gone.contains(this.activeElement)) this.activeElement = this.body;
  }

  createElement(tag: string): FakeElement {
    const name = tag.toLowerCase();
    const el = name === "input" ? new FakeInputElement(name) : name === "button" ? new FakeButtonElement(name) : name === "canvas" ? new FakeCanvasElement(name) : new FakeElement(name);
    el.ownerDocument = this;
    return el;
  }

  getElementById(id: string): FakeElement | null {
    return this.documentElement.querySelector(`#${id}`);
  }

  querySelector<T = FakeElement>(selector: string): T | null {
    return this.documentElement.querySelector<T>(selector);
  }

  querySelectorAll<T = FakeElement>(selector: string): T[] {
    return this.documentElement.querySelectorAll<T>(selector);
  }
}

/** What a test counts of the page. */
export interface DomCensus {
  /** Elements under the document. */
  readonly nodes: number;
  /** Listeners on the window and on the document: the ones that outlive whoever added them unless taken off. */
  readonly page: number;
  /** Listeners on elements under the document. */
  readonly elements: number;
}

export interface FakeDom {
  readonly document: FakeDocument;
  readonly window: FakeWindow;
  census(): DomCensus;
  /** Put the globals back exactly as they were. */
  restore(): void;
}

const GLOBALS = ["document", "window", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "HTMLCanvasElement", "Element", "Node", "Path2D", "location", "devicePixelRatio", "innerWidth", "innerHeight"] as const;

/**
 * Put a fake page on the globals: the page's own markup (src/index.html: the canvas, the HUD's layer, the loading
 * screen, the error screen) under a fresh document, at address `search`.
 */
export function installFakeDom(search = ""): FakeDom {
  const g = globalThis as Record<string, unknown>;
  const before = GLOBALS.map((name) => [name, name in g, g[name]] as const);
  const document = new FakeDocument();
  const canvas = document.createElement("canvas");
  canvas.id = "view";
  const ui = document.createElement("div");
  ui.id = "ui";
  const loading = document.createElement("div");
  loading.id = "loading";
  loading.innerHTML = `<div class="loading-brand"><img class="loading-logo" src="scrim-256.png" alt=""><p class="loading-wordmark">Scrim</p></div><div class="loading-card"><p class="loading-title">Loading</p><div class="loading-bar"><span></span></div><p class="loading-note"></p><p class="loading-detail"></p><p class="loading-first" hidden></p></div>`;
  const fatal = document.createElement("section");
  fatal.id = "fatal";
  fatal.hidden = true;
  document.body.append(canvas, ui, loading, fatal);
  Object.assign(g, {
    document,
    window: document.window,
    HTMLElement: FakeElement,
    HTMLInputElement: FakeInputElement,
    HTMLButtonElement: FakeButtonElement,
    HTMLCanvasElement: FakeCanvasElement,
    Element: FakeElement,
    Node: FakeNode,
    Path2D: class {},
    location: { search, href: `http://scrim.test/${search}`, assign() {} },
    devicePixelRatio: 1,
    innerWidth: document.window.innerWidth,
    innerHeight: document.window.innerHeight,
  });
  return {
    document,
    window: document.window,
    census() {
      let nodes = 0;
      let elements = 0;
      const walk = (el: FakeElement): void => {
        nodes++;
        elements += el.listeners.length;
        for (const c of el.children) walk(c);
      };
      walk(document.documentElement);
      return { nodes, page: document.window.listeners.length + document.listeners.length, elements };
    },
    restore() {
      for (const [name, had, value] of before) {
        if (had) g[name] = value;
        else delete g[name];
      }
    },
  };
}
