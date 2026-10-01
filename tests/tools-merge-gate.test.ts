/**
 * The merge gate (tools/merge-gate.sh), run against a throwaway repository
 * with stand-ins for `bun` and `bunx`: it lands a `track/*` branch on `main`
 * only as a tested merge — built in a scratch worktree, type-checked, the
 * suite run with the 20 s timeout and one retry, `main` fast-forwarded — and
 * holds or waits otherwise. Nothing here touches the real repository.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const GATE = join(import.meta.dir, "../tools/merge-gate.sh");
/** The gate is a bash script driving git: skipped where either is missing (Windows without a POSIX shell). */
const CAN_RUN = process.platform !== "win32" && Bun.which("bash") !== null && Bun.which("git") !== null;
/** Each test runs git some forty times: well under a second, but a loaded machine needs more than bun's 5 s. */
const TIMEOUT = 30_000;

/** `bunx tsc`: fails when the merged tree holds TSC_FAIL. Says what it was asked, and whether node_modules is linked. */
const BUNX = `#!/usr/bin/env bash
echo "bunx $* $([[ -L node_modules ]] && echo linked)" >>"$GATE_STATE/calls"
if [[ -e TSC_FAIL ]]; then echo "src/a.ts(1,1): error TS2322: nope"; exit 2; fi
`;
/** `bun test`: fails when the merged tree holds TEST_FAIL, and on the first run only when it holds TEST_FLAKY. */
const BUN = `#!/usr/bin/env bash
echo "bun $*" >>"$GATE_STATE/calls"
runs=$(grep -c '^bun test' "$GATE_STATE/calls")
if [[ -e TEST_FAIL ]]; then echo "(fail) a test that never passes"; exit 1; fi
if [[ -e TEST_FLAKY && $runs -lt 2 ]]; then echo "(fail) a test that passes the second time"; exit 1; fi
echo " 1 pass"
`;

interface Box {
  root: string;
  /** The main checkout. */
  repo: string;
  env: Record<string, string>;
  git(cwd: string, ...args: string[]): string;
  /** A branch off `main` with one commit that adds `file`. */
  branch(name: string, file: string): void;
  gate(script?: string, env?: Record<string, string>): { code: number; out: string };
  log(dir?: string): string;
  calls(): string[];
}

const boxes: string[] = [];
afterEach(() => {
  for (const dir of boxes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function box(): Box {
  const root = mkdtempSync(join(tmpdir(), "scrim-gate-"));
  boxes.push(root);
  const repo = join(root, "repo");
  for (const dir of ["repo/tools", "repo/node_modules", "bin", "state"]) mkdirSync(join(root, dir), { recursive: true });
  for (const [name, text] of [["bun", BUN], ["bunx", BUNX]] as const) {
    writeFileSync(join(root, "bin", name), text);
    chmodSync(join(root, "bin", name), 0o755);
  }
  const env: Record<string, string> = {
    PATH: `${join(root, "bin")}:${process.env.PATH ?? ""}`,
    HOME: root,
    GATE_STATE: join(root, "state"),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Gate Test",
    GIT_AUTHOR_EMAIL: "gate@example.invalid",
    GIT_COMMITTER_NAME: "Gate Test",
    GIT_COMMITTER_EMAIL: "gate@example.invalid",
  };
  const run = (cmd: string[], cwd: string, extra: Record<string, string> = {}) => {
    const r = Bun.spawnSync(cmd, { cwd, env: { ...env, ...extra }, stdout: "pipe", stderr: "pipe" });
    return { code: r.exitCode, out: `${r.stdout.toString()}${r.stderr.toString()}` };
  };
  const git = (cwd: string, ...args: string[]): string => {
    const r = run(["git", ...args], cwd);
    if (r.code !== 0) throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${r.out}`);
    return r.out.trim();
  };
  cpSync(GATE, join(repo, "tools/merge-gate.sh"));
  writeFileSync(join(repo, ".gitignore"), "node_modules\n");
  writeFileSync(join(repo, "a.txt"), "0\n");
  git(repo, "init", "-q");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "first");
  git(repo, "branch", "-M", "main");
  return {
    root,
    repo,
    env,
    git,
    branch(name, file) {
      git(repo, "checkout", "-q", "-b", name, "main");
      writeFileSync(join(repo, file), `${name}\n`);
      git(repo, "add", "-A");
      git(repo, "commit", "-q", "-m", `add ${file}`);
      git(repo, "checkout", "-q", "main");
    },
    gate: (script = join(repo, "tools/merge-gate.sh"), extra = {}) => run(["bash", script], root, extra),
    log: (dir = join(root, ".scrim-wt")) => (existsSync(join(dir, "merge-gate.log")) ? readFileSync(join(dir, "merge-gate.log"), "utf8") : ""),
    calls: () => (existsSync(join(root, "state/calls")) ? readFileSync(join(root, "state/calls"), "utf8").trim().split("\n") : []),
  };
}

describe.skipIf(!CAN_RUN)("the merge gate (tools/merge-gate.sh; needs bash and git)", () => {
  test("a green track branch lands as a tested merge that main fast-forwards to; other prefixes are left alone", () => {
    const b = box();
    b.branch("track/a", "a-file");
    b.branch("spike/x", "x-file");
    const before = b.git(b.repo, "rev-parse", "main");
    const r = b.gate();
    expect(r).toMatchObject({ code: 0 });
    // main is the merge commit: its first parent the old main, its second the branch; the gate's message and trailer.
    expect(b.git(b.repo, "rev-parse", "main^1", "main^2").split("\n")).toEqual([before, b.git(b.repo, "rev-parse", "track/a")]);
    expect(b.git(b.repo, "log", "-1", "--format=%B", "main")).toBe("chore: merge track/a into main (1 commits)\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>");
    expect([existsSync(join(b.repo, "a-file")), existsSync(join(b.repo, "x-file"))]).toEqual([true, false]);
    // What it ran, in the scratch worktree (main's node_modules linked in): the type check, then the suite once.
    expect(b.calls()).toEqual(["bunx tsc --noEmit linked", "bun test --parallel=8 --timeout 20000"]);
    // The default directory (no SCRIM_WT_DIR, no .echo-strike-wt beside the checkout): <parent>/.scrim-wt.
    expect(b.log()).toMatch(/^\d\d-\d\d \d\d:\d\d:\d\d MERGED track\/a \(1 commits\) -> main [0-9a-f]{7,}\n$/);
    // Nothing is left behind: no scratch worktree, no lock.
    expect(b.git(b.repo, "worktree", "list").split("\n")).toHaveLength(1);
    expect(existsSync(join(b.root, ".scrim-wt/_gate.lock"))).toBe(false);
    // A second round has nothing to do.
    expect(b.gate()).toMatchObject({ code: 0 });
    expect(b.calls()).toHaveLength(2);
  }, TIMEOUT);

  test("a branch that conflicts, fails the type check or fails the suite twice is held; one that passes on the retry lands", () => {
    const b = box();
    // track/conflict and main both change a.txt.
    b.git(b.repo, "checkout", "-q", "-b", "track/conflict");
    writeFileSync(join(b.repo, "a.txt"), "branch\n");
    b.git(b.repo, "commit", "-q", "-am", "branch");
    b.git(b.repo, "checkout", "-q", "main");
    writeFileSync(join(b.repo, "a.txt"), "main\n");
    b.git(b.repo, "commit", "-q", "-am", "main");
    b.branch("track/red", "TEST_FAIL");
    b.branch("track/types", "TSC_FAIL");
    const before = b.git(b.repo, "rev-parse", "main");
    expect(b.gate()).toMatchObject({ code: 0 });
    expect(b.git(b.repo, "rev-parse", "main")).toBe(before);
    expect(b.log().split("\n").map((l) => l.slice(15))).toEqual([
      "HOLD track/conflict: conflicts with main — the branch must merge main",
      "HOLD track/red: tests fail after merge ((fail) a test that never passes)",
      "HOLD track/types: tsc fails after merge (src/a.ts(1,1): error TS2322: nope)",
      "",
    ]);
    // The suite ran twice for track/red (one retry), and not at all for the branch the type check stopped.
    expect(b.calls().filter((c) => c.startsWith("bun test"))).toHaveLength(2);
    expect(b.git(b.repo, "worktree", "list").split("\n")).toHaveLength(1);

    const flaky = box();
    flaky.branch("track/flaky", "TEST_FLAKY");
    expect(flaky.gate()).toMatchObject({ code: 0 });
    expect(flaky.calls().filter((c) => c.startsWith("bun test"))).toHaveLength(2);
    expect(flaky.log()).toContain("MERGED track/flaky (1 commits) -> main");
    expect(existsSync(join(flaky.repo, "TEST_FLAKY"))).toBe(true);
  }, TIMEOUT);

  test("it waits while the main checkout has uncommitted changes or is not on main", () => {
    const b = box();
    b.branch("track/a", "a-file");
    const before = b.git(b.repo, "rev-parse", "main");
    writeFileSync(join(b.repo, "a.txt"), "the owner is editing\n");
    expect(b.gate()).toMatchObject({ code: 0 });
    b.git(b.repo, "checkout", "-q", "a.txt");
    b.git(b.repo, "checkout", "-q", "-b", "codex/elsewhere");
    expect(b.gate()).toMatchObject({ code: 0 });
    expect(b.git(b.repo, "rev-parse", "main")).toBe(before);
    expect(b.log().split("\n").map((l) => l.slice(15))).toEqual(["wait track/a: main checkout has uncommitted changes", "wait track/a: main checkout has uncommitted changes", ""]);
    expect(b.calls()).toEqual([]);
  }, TIMEOUT);

  test("the main checkout is found from any worktree; SCRIM_WT_DIR, else .echo-strike-wt beside it, holds the scratch and the log", () => {
    const b = box();
    b.branch("track/a", "a-file");
    // Run from a linked worktree, with .echo-strike-wt beside the main checkout: that is the directory.
    const beside = join(b.root, ".echo-strike-wt");
    mkdirSync(beside);
    b.git(b.repo, "worktree", "add", "-q", "-b", "track/dev", join(beside, "dev"), "main");
    expect(b.gate(join(beside, "dev/tools/merge-gate.sh"))).toMatchObject({ code: 0 });
    expect(b.log(beside)).toContain("MERGED track/a (1 commits) -> main");
    expect(existsSync(join(b.repo, "a-file"))).toBe(true);
    expect(existsSync(join(b.root, ".scrim-wt"))).toBe(false);
    // SCRIM_WT_DIR wins over both.
    b.branch("track/b", "b-file");
    const own = join(b.root, "own");
    expect(b.gate(undefined, { SCRIM_WT_DIR: own })).toMatchObject({ code: 0 });
    expect(b.log(own)).toContain("MERGED track/b (1 commits) -> main");
  }, TIMEOUT);

  test("one gate per directory: a second one refuses to start; a lock whose process is gone is taken over", () => {
    const b = box();
    b.branch("track/a", "a-file");
    const lock = join(b.root, ".scrim-wt/_gate.lock");
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, "pid"), `${process.pid}\n`);
    const refused = b.gate();
    expect(refused.code).toBe(1);
    expect(refused.out).toMatch(new RegExp(`already running in .*\\.scrim-wt \\(pid ${process.pid};`));
    expect([existsSync(join(b.repo, "a-file")), existsSync(lock)]).toEqual([false, true]);
    // A process that has ended: its lock is stale.
    const gone = Bun.spawnSync(["bash", "-c", "echo $$"], { stdout: "pipe" }).stdout.toString().trim();
    writeFileSync(join(lock, "pid"), `${gone}\n`);
    expect(b.gate()).toMatchObject({ code: 0 });
    expect([existsSync(join(b.repo, "a-file")), existsSync(lock)]).toEqual([true, false]);
  }, TIMEOUT);
});
