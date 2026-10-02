/**
 * The game's copyright line, in one place: "© 2026 <holder>", the holder being package.json's `author` — the one
 * line to edit — and "the Scrim authors" until it names someone. Everything that carries a copyright line takes it
 * from here as a build is made: the exe's details (desktop/build.ts: its company name and legal copyright), the
 * header of the third-party notices a build ships (tools/notices.ts). Nothing here grants anything: the project's
 * licence is package.json's ("UNLICENSED": none given).
 */
import type { PackageInfo } from "./build-info";

/** The year the game first went out under its name. */
export const COPYRIGHT_YEAR = 2026;

/** Who holds it while package.json's `author` names nobody. */
export const DEFAULT_HOLDER = "the Scrim authors";

/**
 * The holder package.json's `author` names — a name, "Name <mail> (site)" (the name is kept), or `{ name }` — else
 * DEFAULT_HOLDER.
 */
export function copyrightHolder(author: PackageInfo["author"]): string {
  const raw = typeof author === "string" ? author : (author?.name ?? "");
  const name = raw.replace(/<[^>]*>|\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  return name || DEFAULT_HOLDER;
}

/** The copyright line: "© 2026 the Scrim authors". */
export const copyrightLine = (author: PackageInfo["author"]): string => `© ${COPYRIGHT_YEAR} ${copyrightHolder(author)}`;
