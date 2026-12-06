/**
 * Which build this is: the version (package.json's), the commit it was made from and when it was made. A production
 * build writes it into the bundle as it is made (tools/build-info.ts defines the constant SCRIM_BUILD; the desktop
 * app's main process is stamped with the same one: desktop/stage.ts); the dev server, the tests and the tools define
 * nothing, and there it is "dev".
 *
 * The menu's version line shows it (ui/shell/shell.ts), the desktop app logs it and its boot check prints it
 * (desktop/main.ts), so "which build is installed" has an answer. The sim never reads it (it may import nothing here:
 * tests/conventions.test.ts): a build's number is no part of a match.
 */

export interface BuildInfo {
  /** package.json's `version`. */
  readonly version: string;
  /** The short commit it was built from; a "+" after it when the tree held changes not committed ("2bbbe544+"). */
  readonly commit: string;
  /** When it was built, UTC, to the minute: "2026-10-02 11:08". */
  readonly built: string;
}

/** Defined by a production build as the text of its BuildInfo (JSON); not defined at all anywhere else. */
declare const SCRIM_BUILD: string | undefined;

/** The build a text names (what a build defines, what dist/build.json holds); null for anything else. */
export function parseBuild(text: string | null | undefined): BuildInfo | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const { version, commit, built } = (raw ?? {}) as Partial<Record<keyof BuildInfo, unknown>>;
  return typeof version === "string" && typeof commit === "string" && typeof built === "string" ? { version, commit, built } : null;
}

/** This build; null where none was defined (the dev server, the tests). */
export const BUILD: BuildInfo | null = parseBuild(typeof SCRIM_BUILD === "string" ? SCRIM_BUILD : null);

/** This build's semver version (stamped from package.json in packaged builds; falls back to package.json's current version). */
export const APP_VERSION: string = BUILD?.version ?? "0.3.0";

/**
 * A build's number as it is shown: "0.1.0 (2bbbe544, 2026-10-02)" — the version, the commit, the day; with `time`
 * the minute too ("… 2026-10-02 11:08 UTC": what tells two builds of a day apart). "dev" for none.
 */
export function buildLabel(build: BuildInfo | null, time = false): string {
  if (!build) return "dev";
  return `${build.version} (${build.commit}, ${time ? `${build.built} UTC` : build.built.slice(0, 10)})`;
}
