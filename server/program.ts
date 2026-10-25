/**
 * The server as a program of its own (docs/plan M9, D21): what `bun run server:build` makes of server/main.ts
 * (tools/server-build.ts), and where — named here once, for the build, for the desktop app that ships the Windows one
 * in its resources and starts it (desktop/build.ts, desktop/main.ts), and for the list of what a build may hold
 * (tools/shipped.ts). It imports nothing.
 */

/** Where the programs are built (beside the packaged app: release/ is not tracked). */
export const SERVER_DIR = "release/server";
/** The Windows program: what the desktop app hosts a game with. */
export const SERVER_EXE = "scrim-server.exe";
/** The Linux program: for whoever runs a server on a machine of theirs. */
export const SERVER_BIN = "scrim-server";

/** The program a desktop app on `platform` (process.platform) hosts with: the Windows one, else the Linux one. */
export const serverProgramFor = (platform: string): string => (platform === "win32" ? SERVER_EXE : SERVER_BIN);

/** The programs built, each for the machine it runs on (Bun's compile targets). */
export const SERVER_PROGRAMS = [
  { target: "bun-windows-x64", file: SERVER_EXE, what: "Windows x64" },
  { target: "bun-linux-x64", file: SERVER_BIN, what: "Linux x64" },
] as const;
