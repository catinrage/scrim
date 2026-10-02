/**
 * The third-party notices as a build ships them. THIRD-PARTY-NOTICES.md, at the repository's root, is kept by hand
 * (tests/third-party-notices.test.ts checks it against what a build bundles: the fdlibm port, each bundled font,
 * Electron, every runtime dependency); its header holds a mark where the game's own copyright line goes, and a build
 * writes the line in (tools/copyright.ts) — into dist/ (tools/build-game.ts) and the desktop app's resources
 * (desktop/build.ts).
 */
import { readPackage, ROOT } from "./build-info";
import { copyrightLine } from "./copyright";

export const NOTICES_FILE = "THIRD-PARTY-NOTICES.md";

/** Where the copyright line goes in the file's header: once ("Scrim — {{copyright}}"). */
export const COPYRIGHT_MARK = "{{copyright}}";

/** The notices with `line` written in at the mark; the file's notes to whoever keeps it (HTML comments) left out. */
export function stampNotices(text: string, line: string): string {
  // (The notes go first: a mark inside one is no place for the line.)
  const shipped = text.replace(/<!--[\s\S]*?-->\n?/g, "");
  const marks = shipped.split(COPYRIGHT_MARK).length - 1;
  if (marks !== 1) throw new Error(`${NOTICES_FILE} must hold ${COPYRIGHT_MARK} once, where its header's copyright line goes: it holds it ${marks} times`);
  return shipped.replace(COPYRIGHT_MARK, () => line);
}

/** The notices a build of the tree at `root` ships: the file, with the copyright line of its package.json. */
export async function shippedNotices(root = ROOT): Promise<string> {
  const { author } = await readPackage(root);
  return stampNotices(await Bun.file(`${root}/${NOTICES_FILE}`).text(), copyrightLine(author));
}
