/**
 * The server program as a child of the app (desktop/host.ts runs the flow; desktop/main.ts hands it this): started
 * by Node's `spawn` with a list of arguments — no shell reads them —, its window hidden (it is a console program),
 * its folder the app's profile (it writes nothing there), and its three streams the app's own: its output read, its
 * input held open for as long as the app lives — which is how it knows when the app is gone (server/parent.ts).
 */
import { spawn } from "node:child_process";
import type { HostChild } from "./host";
import type { ToolsClientChild } from "./tools-launch";

/** Start `program` with `args`, `env` over the app's own environment, in folder `cwd`. */
export function startChild(program: string, args: readonly string[], env: Readonly<Record<string, string>>, cwd: string): HostChild {
  const child = spawn(program, [...args], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, shell: false, cwd, env: { ...process.env, ...env } });
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  // (Its input closed, or itself gone: a write to it has nobody to reach, and is no error of the app's.)
  child.stdin.on("error", () => {});
  let told = false;
  return {
    onOutput(listener) {
      child.stdout.on("data", (chunk: string) => listener(chunk, "out"));
      child.stderr.on("data", (chunk: string) => listener(chunk, "err"));
    },
    onExit(listener) {
      // (A program that is not there says so by `error` and never exits: one of the two is heard, once.)
      child.once("error", (err: NodeJS.ErrnoException) => {
        if (told) return;
        told = true;
        listener(null, { ...(err.code ? { code: err.code } : {}), message: err.message });
      });
      child.once("exit", (code) => {
        if (told) return;
        told = true;
        listener(code);
      });
    },
    say(text) {
      if (child.stdin.writable) child.stdin.write(text);
    },
    kill() {
      child.kill();
    },
  };
}

/** Start a visible GUI child process (e.g. `Scrim.exe` spawned from Scrim Tools to test a Custom Game). */
export function startGuiChild(program: string, args: readonly string[], env: Readonly<Record<string, string>>, cwd: string): ToolsClientChild {
  const child = spawn(program, [...args], { stdio: "ignore", windowsHide: false, shell: false, cwd, env: { ...process.env, ...env } });
  let told = false;
  return {
    pid: child.pid ?? 0,
    onExit(listener) {
      child.once("error", (err: NodeJS.ErrnoException) => {
        if (told) return;
        told = true;
        listener(null, { ...(err.code ? { code: err.code } : {}), message: err.message });
      });
      child.once("exit", (code) => {
        if (told) return;
        told = true;
        listener(code);
      });
    },
    kill() {
      child.kill();
    },
  };
}
