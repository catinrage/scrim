/**
 * The page's content security policy: what the game's page may load and run, and from where — its own files, and
 * nothing a server, a map or a player's name could bring in. The desktop app sends it with every response of
 * app://scrim (desktop/bundle.ts), the production server with the page (index.ts), and a production build writes it
 * into dist/index.html as a `<meta>` (tools/build-game.ts), so the page is held to it wherever it is served from. The
 * dev server sends none: Bun's dev bundle runs a script of its own in the page.
 *
 * Whoever makes the page need more — a worker, an image from a blob, a frame — adds it here, with why: a page that
 * breaks its policy is refused the thing in silence (the console says so, nothing else does).
 */

/** Each directive, with what it is for. */
export const PAGE_POLICY: readonly (readonly [directive: string, ...sources: string[]])[] = [
  // Everything not named below: the page's own origin only.
  ["default-src", "'self'"],
  // The bundle's own script: no inline script, no eval. WebAssembly may be compiled — the script engine single player
  // hosts its scripts in (src/script/engine/wasm.ts: QuickJS, the bundle's own .wasm) —, which JS's eval still is not.
  ["script-src", "'self'", "'wasm-unsafe-eval'"],
  // The bundle's stylesheet; no `<style>` written into the page.
  ["style-src", "'self'"],
  // `style="--team: …"` on the HUD's markup (ui/mode-hud.ts, ui/killfeed.ts, ui/hud-view.ts: a team's colour;
  // ui/stealth-hud.ts: a facet's tone): a custom property an element is born with. (A style set through
  // `element.style` needs no leave.)
  ["style-src-attr", "'unsafe-inline'"],
  // The logo and the icons; `data:` for the grain the menu's ink is printed with (ui/css/shell.css).
  ["img-src", "'self'", "data:"],
  // The faces are inlined in the stylesheet as `data:` (the bundler does it: tests/ui-fonts.test.ts).
  ["font-src", "'self'", "data:"],
  // A game server's socket and hash-addressed map data, fetched over HTTP(S) from that same server (join/map-download.ts).
  ["connect-src", "'self'", "ws:", "wss:", "http:", "https:"],
  // None is started today; one would be the bundle's own file.
  ["worker-src", "'self'"],
  ["object-src", "'none'"],
  ["base-uri", "'none'"],
  // Sandboxed Panorama custom game UI iframe (`src/ui/panorama/host.ts`: `sandbox="allow-scripts"`, `/__panorama` shell with its own locked-down CSP).
  ["frame-src", "'self'"],
  ["form-action", "'none'"],
];

/** The policy as a header's (or a `<meta>`'s) text. */
export const CONTENT_SECURITY_POLICY = PAGE_POLICY.map((directive) => directive.join(" ")).join("; ");

/** What goes with every response the page's files are served in: the policy, and no guessing at a file's type. */
export const PAGE_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy": CONTENT_SECURITY_POLICY,
  "x-content-type-options": "nosniff",
};
