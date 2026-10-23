/**
 * The page of the game window's own title bar (title-bar.ts shows it above the game while the window is a window):
 * the app's name, and minimize, maximize (restore) and close. The window is frameless (screen-fill.ts says why), so
 * the bar is the window's caption — Windows drags it, snaps it, and maximizes it on a double click.
 *
 * The page has no bridge and no Node: a button says what it asks for on the page's console (`scrim-title:minimize`),
 * which the app hears (`titleAction`; a data: page may not navigate itself, not even to a fragment). The app tells
 * it the window's state by the body's data attributes (`TITLE_STATE`).
 *
 * No Electron in here, so it is tested without the app.
 */

/** The bar's height (px): Windows 11's caption. */
export const TITLE_HEIGHT = 32;

export type TitleAction = "minimize" | "maximize" | "close";

const ACTIONS: readonly TitleAction[] = ["minimize", "maximize", "close"];

/** What a button says on the page's console before its action. */
const SAID = "scrim-title:";

/** What a button asked for, read off a line of the page's console; null: nothing. */
export function titleAction(line: string): TitleAction | null {
  if (!line.startsWith(SAID)) return null;
  const name = line.slice(SAID.length);
  return ACTIONS.find((a) => a === name) ?? null;
}

/** The script that shows the window's state in the bar: maximized (the restore icon), and whether it has the focus. */
export function TITLE_STATE(maximized: boolean, focused: boolean): string {
  return `document.body.dataset.max = "${maximized ? 1 : 0}"; document.body.dataset.focus = "${focused ? 1 : 0}";`;
}

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ICON = (paths: string, cls = ""): string =>
  `<svg${cls ? ` class="${cls}"` : ""} width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1">${paths}</svg>`;

/** The bar's page, for the window titled `title` on the page's own background colour. */
export function titleBarHtml(title: string, background: string): string {
  const button = (action: TitleAction, label: string, icon: string): string =>
    `<button data-act="${action}" title="${label}" aria-label="${label}"${action === "close" ? ' class="close"' : ""}>${icon}</button>`;
  return (
    `<!doctype html><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">` +
    `<title>${escapeHtml(title)}</title><style>` +
    `html,body{margin:0;height:100%;overflow:hidden;background:${background};user-select:none;cursor:default}` +
    `body{display:flex;align-items:stretch;color:#e9dcc6;font:11px/1 system-ui,"Segoe UI",sans-serif;-webkit-app-region:drag;box-shadow:inset 0 -1px rgba(255,179,92,.10)}` +
    `.name{flex:1;display:flex;align-items:center;padding-left:14px;color:#ffb35c;letter-spacing:.2em;text-transform:uppercase;font-weight:600;transition:opacity .15s}` +
    `body[data-focus="0"] .name,body[data-focus="0"] button{opacity:.45}` +
    `button{-webkit-app-region:no-drag;width:46px;border:0;padding:0;margin:0;background:transparent;color:inherit;display:grid;place-items:center;outline:none}` +
    `button:hover{background:rgba(233,220,198,.10)}button:active{background:rgba(233,220,198,.18)}` +
    `button.close:hover{background:#c42b1c;color:#fff}button.close:active{background:#b22a1b}` +
    `body[data-max="1"] .max,body:not([data-max="1"]) .restore{display:none}` +
    `</style><body data-max="0" data-focus="1"><div class="name">${escapeHtml(title)}</div>` +
    button("minimize", "Minimize", ICON(`<path d="M0 5.5h10"/>`)) +
    button("maximize", "Maximize", ICON(`<rect x=".5" y=".5" width="9" height="9"/>`, "max") + ICON(`<path d="M2.5 2.5V.5h7v7h-2"/><rect x=".5" y="2.5" width="7" height="7"/>`, "restore")) +
    button("close", "Close", ICON(`<path d="M.5.5l9 9M9.5.5l-9 9"/>`)) +
    `<script>for (const b of document.querySelectorAll("button")) b.addEventListener("click", () => console.log("${SAID}" + b.dataset.act));</script>`
  );
}
