/**
 * Check the desktop app's sound, on Windows, from WSL (`bun run desktop:sound`): one test run of the app
 * (desktop/boot-run.ts) that boots, plays a scripted minute of sound to nobody — muted, its window off the screen —
 * and posts what its page's meter kept of the buses and the master chain (desktop/sound-report.ts). The shot
 * harness's browser is not the app's: the fault that once silenced the app (a looped buffer that did not loop whole:
 * src/audio/buffers.ts) does not happen in it, and no scenario could have seen it. This check would have.
 *
 * It prints the minute phase by phase — each weather with the bots fighting, the roof, the pause, the second match —
 * and fails (exit 1) unless the sound was finite throughout, nothing went over full scale, the rain was heard on the
 * ambience bus wherever it rains, the fight was heard, the pause held the sound, and the engine's guard never fired
 * (desktop/sound-summary.ts). The whole report goes to out/desktop/sound-report.json.
 *
 *   bun desktop/sound-check.ts [--old-rain] [--cold] [--on-screen] [--dev[=URL|PORT]] [--query=mode=tdm&bots=3v3]
 *                              [<Chromium switches, the app's own options>]
 *
 * `--old-rain` plays the fault on purpose — the rain's texture at its first length — and is judged the other way
 * round: it fails unless the meter heard the fault where it rains, the guard fired for it and named the ambience bus,
 * and the sound came back. That is the proof that this check hears such a fault, and that the guard heals it.
 *
 * Which app: as desktop/boot-check.ts — the installed one, or `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64` right
 * after `bun run desktop:build`; an app built before the sound stage posts none, and the check says so. `--dev` has
 * the app load the dev server's page (`bun run dev` in WSL) instead of its bundled build: a change to the audio is
 * heard in the app's own browser without building the app again. The profile is a throwaway one of its own
 * (C:\Temp\scrim-sound-check: SCRIM_BOOT_SCRATCH names another), its name marks the run's processes, and whatever is
 * left of them is stopped at the end. The report's port is SCRIM_BOOT_PORT (default 4469).
 */
import { mkdir } from "node:fs/promises";
import { locateApp, runApp, scratchOf, stageApp, unstageApp, type Post } from "./boot-run";
import { faultProblems, guardLine, soundLines, soundProblems } from "./sound-summary";
import { EXE_NAME } from "./windows";

const args = process.argv.slice(2);
const cold = args.includes("--cold");
const oldRain = args.includes("--old-rain");
const onScreen = args.includes("--on-screen");
const OWN = new Set(["--cold", "--old-rain", "--on-screen", "--"]);
const given = args.filter((a) => !OWN.has(a));
/** The match the minute is played in, unless the command line names one: Team Deathmatch on Dust Yard, three bots a side, nobody winning it. */
const QUERY = "mode=tdm&map=dust-yard&bots=3v3&limit=0&minutes=0";
/**
 * What the app is started with: the minute (and how), its window off the screen unless asked otherwise, no sound out
 * of the machine and none waiting for a key (the app adds the two itself; an app from before the sound stage would
 * not), the match — then whatever the command line gave.
 */
const appArgs = [
  `--boot-sound${oldRain ? "=old-rain" : ""}`,
  ...(onScreen ? [] : ["--boot-offscreen"]),
  "--mute-audio",
  "--autoplay-policy=no-user-gesture-required",
  ...(given.some((a) => a.startsWith("--query=")) ? [] : [`--query=${QUERY}`]),
  ...given,
];
const port = Number(process.env.SCRIM_BOOT_PORT ?? 4469);
const timeoutS = Number(process.env.SCRIM_BOOT_TIMEOUT ?? 420);
const scratch = scratchOf(process.env.SCRIM_BOOT_SCRATCH ?? "scrim-sound-check");
const REPORTS = "out/desktop/sound-report.json";

const secs = (ms: number | null | undefined): string => (ms === null || ms === undefined ? "—" : `${(ms / 1000).toFixed(2)} s`);

function print(p: Post): void {
  const r = p.report;
  if (p.stage === "fatal") console.log(`the app stopped on its error screen:\n${(p.fatal ?? "").trim()}`);
  else if (p.stage === "first-frame" && r) {
    console.log(`app: ${p.mode === "dev" ? `the dev server (${p.url})` : "the bundled build"}, build ${p.build}, Electron ${p.electron} (Chromium ${p.chrome}) on ${r.gl.renderer}`);
    console.log(`first frame ${secs(p.sinceLaunchMs)} after the app's start; the minute starts once every program is built`);
  } else if (p.stage === "all" && r) console.log(`all programs built: ${r.programs.ready}/${r.programs.total}, ${secs(p.sinceLaunchMs)} after the app's start`);
  else if (p.stage === "timeout") console.log(`the app gave up waiting: ${r?.programs.ready ?? 0}/${r?.programs.total ?? 0} programs built`);
}

const target = await locateApp(process.env.SCRIM_BOOT_APP_DIR, scratch);
if (typeof target === "string") {
  console.error(target);
  process.exit(1);
}
await mkdir("out/desktop", { recursive: true });
await stageApp(target, scratch);
if (target.copyOf) console.log(`${target.copyOf} is on WSL's file system: copied to ${scratch.appCopy.win}, where it runs from`);
console.log(`${oldRain ? "the minute with the fault played on purpose" : "the minute"}: ${target.dir.win}\\${EXE_NAME} ${appArgs.join(" ")}`);
const run = await runApp({ app: target.dir, scratch, cold, port, timeoutS, args: appArgs, window: null, onPost: print });
if (run.ended) console.log(run.ended);
const left = await unstageApp(target, scratch);
if (left) console.log(left);

const said = run.log.filter((l) => !l.includes(`start ${EXE_NAME.replace(/\.exe$/, "")}`) && !l.includes("GPU:") && !l.includes("window:"));
if (said.length > 0) console.log(`the app logged:\n${said.map((l) => `  ${l}`).join("\n")}`);
await Bun.write(REPORTS, `${JSON.stringify(run.posts, null, 2)}\n`);

const sound = run.posts.find((p) => p.stage === "sound")?.sound;
const wrong: string[] = [];
if (!run.posts.some((p) => p.stage === "first-frame")) wrong.push("the app drew no first frame");
if (!sound) wrong.push("the app posted no sound report: one built before the sound stage plays no minute (`bun run desktop:build`, then SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64 — or install it)");
else {
  for (const note of sound.notes) console.log(`note: ${note}`);
  if (sound.report) {
    console.log(`the page's audio: ${sound.report.rate} Hz, ${sound.report.state}; ${sound.stats ? `${sound.stats.cues} cues played, ${sound.stats.sources} sources started` : "no stats"}`);
    for (const l of soundLines(sound)) console.log(l);
    console.log(guardLine(sound.report));
  }
  wrong.push(...(oldRain ? faultProblems(sound) : soundProblems(sound)));
}
if (wrong.length > 0) {
  console.log(`FAILED: ${wrong.join("; ")}`);
  process.exitCode = 1;
} else if (oldRain) console.log("ok: the fault was heard where it rains, the guard fired for it and named the ambience bus, and the sound came back");
else console.log("ok: finite throughout, nothing over full scale, the rain heard on the ambience bus, the fight on the effects', the pause held — and the guard never fired");
process.exit();
