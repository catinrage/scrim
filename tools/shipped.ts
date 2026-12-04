/**
 * What a build may hold, file by file — a list of what ships, so that nothing else does: the minified bundle, its
 * assets and the app's own code; no source, no test, no tool, no doc, no source map, no `.env`, no module folder. A
 * build checks itself against it and fails on a file the list does not name (tools/build-game.ts: dist/;
 * desktop/stage.ts: what goes into the app's asar; desktop/build.ts: the packaged folder), and a test holds the lists
 * to what a build makes today (tests/shipped-files.test.ts).
 *
 * A file that is meant to ship and is new — another kind of asset, a file a new Electron brings — is added here, on
 * purpose, by whoever adds it.
 */
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";

/** The game's build (dist/; the app's asar holds it as game/). */
export const GAME_FILES: readonly RegExp[] = [
  // The page, and the bundle it loads: one script, one stylesheet, named after their content.
  /^index\.html$/,
  /^chunk-[a-z0-9]{8}\.(?:js|css)$/,
  // What the page and the stylesheet name that is not inlined: an image, by its content's hash (the faces are inlined).
  /^[\w.-]+-[a-z0-9]{8}\.(?:png|jpg|webp|svg|woff2|mp3)$/,
  // The script engine (src/script/engine/wasm.ts: QuickJS in WebAssembly), fetched only by a match that hosts scripts.
  /^emscripten-module-[a-z0-9]{8}\.wasm$/,
  // The build's number (tools/build-info.ts) and the third-party notices (tools/notices.ts).
  /^build\.json$/,
  /^THIRD-PARTY-NOTICES\.md$/,
];

/** `list`, each under the folder `dir`. */
const under = (dir: string, list: readonly RegExp[]): RegExp[] => list.map((r) => new RegExp(`^${dir}/${r.source.replace(/^\^/, "")}`));

/** The app's own files (desktop/stage.ts: the asar's content): the main process, the preload, what Electron starts from, the game. */
export const APP_FILES: readonly RegExp[] = [/^main\.js$/, /^preload\.js$/, /^package\.json$/, ...under("game", GAME_FILES)];

/** The packaged folder (release/Scrim-win32-x64): Electron for Windows as it is downloaded, the app in its resources. */
export const PACKAGE_FILES: readonly RegExp[] = [
  /^Scrim\.exe$/,
  // Electron's and Chromium's licences (THIRD-PARTY-NOTICES.md says where they are), and Electron's version.
  /^LICENSE$/,
  /^LICENSES\.chromium\.html$/,
  /^version$/,
  // Electron's runtime: its libraries (ffmpeg, the Vulkan loader, SwiftShader, the D3D compilers), Chromium's
  // resources and locales, V8's snapshots, ICU's data.
  /^[\w.-]+\.dll$/,
  /^(?:chrome_100_percent|chrome_200_percent|resources)\.pak$/,
  /^locales\/[\w-]+\.pak$/,
  /^(?:snapshot_blob|v8_context_snapshot)\.bin$/,
  /^icudtl\.dat$/,
  /^vk_swiftshader_icd\.json$/,
  // The app: its asar, its icon (the window's and the shortcuts'), the notices.
  /^resources\/app\.asar$/,
  /^resources\/scrim\.ico$/,
  /^resources\/THIRD-PARTY-NOTICES\.md$/,
  // The server program (tools/server-build.ts; server/program.ts SERVER_EXE): what the app hosts a game with — the
  // game's server and Bun's runtime in one file, started as the app's child (desktop/host.ts).
  /^resources\/scrim-server\.exe$/,
];

/** What the packaged folder cannot go without: the app, the server it hosts with, and the licences of what it is built on. */
export const PACKAGE_REQUIRED: readonly string[] = ["Scrim.exe", "LICENSE", "LICENSES.chromium.html", "resources/app.asar", "resources/THIRD-PARTY-NOTICES.md", "resources/scrim-server.exe"];

/**
 * What the Linux app may hold (desktop/build.ts `--linux`): the same parts, as Linux has them — the launcher script
 * (Scrim) and the Electron binary it starts (scrim-app), Electron's shared libraries and helpers, the window's PNG icon,
 * the Linux server program.
 */
export const LINUX_PACKAGE_FILES: readonly RegExp[] = [
  /^Scrim$/,
  /^scrim-app$/,
  /^LICENSE$/,
  /^LICENSES\.chromium\.html$/,
  /^version$/,
  // Electron's runtime: its shared libraries (ffmpeg, ANGLE's EGL and GLES, the Vulkan loader, SwiftShader), its
  // helpers (the crash handler, the sandbox's, unused: the launcher starts it without), Chromium's resources and
  // locales, V8's snapshots, ICU's data.
  /^lib[\w.-]+\.so(?:\.\d+)*$/,
  /^(?:chrome-sandbox|chrome_crashpad_handler)$/,
  /^(?:chrome_100_percent|chrome_200_percent|resources)\.pak$/,
  /^locales\/[\w-]+\.pak$/,
  /^(?:snapshot_blob|v8_context_snapshot)\.bin$/,
  /^icudtl\.dat$/,
  /^vk_swiftshader_icd\.json$/,
  /^resources\/app\.asar$/,
  /^resources\/scrim\.png$/,
  /^resources\/THIRD-PARTY-NOTICES\.md$/,
  /^resources\/scrim-server$/,
];

/** What the Linux app cannot go without. */
export const LINUX_PACKAGE_REQUIRED: readonly string[] = ["Scrim", "scrim-app", "LICENSE", "LICENSES.chromium.html", "resources/app.asar", "resources/THIRD-PARTY-NOTICES.md", "resources/scrim-server"];

/** Options selecting the shipped-file allowlist and required list for a desktop package. */
export interface PackageListOptions {
  readonly linux?: boolean;
  /** The demo (`desktop/build.ts --demo`: src/core/demo-gate.ts) ships no standalone server binary. */
  readonly demo?: boolean;
}

const serverResource = (linux?: boolean): string => (linux ? "resources/scrim-server" : "resources/scrim-server.exe");

/** What the packaged folder may hold for `o.linux` and `o.demo` (the demo omits the server binary). */
export function packageFiles(o: PackageListOptions = {}): readonly RegExp[] {
  const base = o.linux ? LINUX_PACKAGE_FILES : PACKAGE_FILES;
  if (!o.demo) return base;
  const server = serverResource(o.linux);
  return base.filter((r) => !r.test(server));
}

/** What the packaged folder cannot go without for `o.linux` and `o.demo` (the demo omits the server binary). */
export function packageRequired(o: PackageListOptions = {}): readonly string[] {
  const base = o.linux ? LINUX_PACKAGE_REQUIRED : PACKAGE_REQUIRED;
  if (!o.demo) return base;
  const server = serverResource(o.linux);
  return base.filter((f) => f !== server);
}

/** The files of `files` that `allowed` does not name: what must not ship. */
export const strangers = (files: readonly string[], allowed: readonly RegExp[]): string[] => files.filter((f) => !allowed.some((r) => r.test(f)));

/** What `files` lacks of `required`. */
export const lacking = (files: readonly string[], required: readonly string[]): string[] => required.filter((f) => !files.includes(f));

/** Every file under `dir`, by its path from it (forward slashes), sorted. */
export async function filesUnder(dir: string): Promise<string[]> {
  const root = resolve(dir);
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => !e.isDirectory())
    .map((e) => `${e.parentPath}/${e.name}`.slice(root.length + 1).replaceAll("\\", "/"))
    .sort();
}

/** Fail on a file of `files` that `allowed` does not name, saying which (`what`: the build it was found in). */
export function refuseStrangers(what: string, files: readonly string[], allowed: readonly RegExp[]): void {
  const odd = strangers(files, allowed);
  if (odd.length > 0) throw new Error(`${what} holds ${odd.length === 1 ? "a file" : "files"} no build ships: ${odd.join(", ")} (tools/shipped.ts lists what may; a file meant to ship is added there)`);
}
