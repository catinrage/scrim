/**
 * `bun run server:build`: the server as a program of its own (docs/plan M9, D21) — server/main.ts and everything it
 * imports (the sim, the maps, the modes, the content) with Bun's runtime, as one file that needs nothing beside it:
 *
 *   release/server/scrim-server.exe   Windows x64: the desktop app ships it and hosts a game with it (desktop/host.ts)
 *   release/server/scrim-server       Linux x64: for whoever runs a server on a machine of theirs
 *
 * Bun compiles for another system by fetching that system's runtime once (into its cache): a machine that cannot
 * reach it builds what it can, and says which it could not. `bun tools/server-build.ts windows` (or `linux`) builds
 * the one. Each program is stamped with the build's number, as the game's bundle and the app are (tools/build-info.ts),
 * and reads no `.env` and no `bunfig.toml` of the folder it is started in: what it does is what it is told. The
 * third-party notices go beside them (a program carries Bun's runtime: whoever passes it on passes them on too).
 */
import { mkdir, rm } from "node:fs/promises";
import { buildLabel } from "../src/core/build-info";
import { SERVER_DIR, SERVER_PROGRAMS } from "../server/program";
import { buildDefine, readBuildInfo, ROOT } from "./build-info";
import { NOTICES_FILE, shippedNotices } from "./notices";

const reason = (err: unknown): string => (err instanceof AggregateError ? err.errors.map(String).join("; ") : err instanceof Error ? err.message : String(err));

const wanted = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const programs = SERVER_PROGRAMS.filter((p) => wanted.length === 0 || wanted.some((w) => p.what.toLowerCase().startsWith(w.toLowerCase())));
if (programs.length === 0) {
  console.error(`server:build: ${wanted.join(", ")} names none of ${SERVER_PROGRAMS.map((p) => p.what).join(", ")}`);
  process.exit(1);
}
const info = await readBuildInfo();
await mkdir(`${ROOT}/${SERVER_DIR}`, { recursive: true });
const failed: string[] = [];
for (const program of programs) {
  const outfile = `${ROOT}/${SERVER_DIR}/${program.file}`;
  await rm(outfile, { force: true });
  try {
    const built = await Bun.build({
      entrypoints: [`${ROOT}/server/main.ts`],
      compile: { target: program.target, outfile, autoloadDotenv: false, autoloadBunfig: false },
      minify: true,
      define: buildDefine(info),
    });
    if (!built.success) throw new AggregateError(built.logs, "the bundle failed");
    console.log(`  ${String(Bun.file(outfile).size).padStart(10)}  ${SERVER_DIR}/${program.file}  (${program.what})`);
  } catch (err) {
    failed.push(program.what);
    console.error(`  not built: ${SERVER_DIR}/${program.file} (${program.what}): ${reason(err)}`);
    console.error("    (Building for another system needs that system's Bun runtime, fetched once: a machine with no way to the network builds only its own.)");
  }
}
await Bun.write(`${ROOT}/${SERVER_DIR}/${NOTICES_FILE}`, await shippedNotices());
console.log(`\n  server ${buildLabel(info, true)}: ${programs.length - failed.length} of ${programs.length} programs in ${SERVER_DIR}/`);
if (failed.length > 0) process.exit(1);
