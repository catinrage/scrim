/**
 * The server's scripts at its console (M10 SC3; server/scripts.ts, src/script/host/): `scripts` lists them,
 * `script.load` and `script.unload` add and take one away while the match runs (a `script` action: its replay plays
 * it) — and a script's own commands and rules are run where no built-in command or variable has the name
 * (`scriptNamed`): a command (`gg.reset`) runs inside the match, a rule (`gg.levels`) is printed alone, set with a value.
 */
import type { ScriptHost } from "../../src/script/host/host";
import type { Word } from "../../src/server/admin/words";
import type { AdminContext, AdminRun } from "./console";
import { OPERATOR_ONLY } from "./console";

const scripts: AdminRun = (c) => {
  const host = c.host.scripts;
  if (!host || host.sources.length === 0) return c.say("This server runs no script (script.load <file> loads one; --script=FILE at its start).");
  const status = new Map(host.status().map((s) => [s.id, s]));
  for (const src of host.sources) {
    const s = status.get(src.id);
    c.row(src.id, `${src.file} · ${!s ? "not loaded in this match" : s.running ? "runs" : `stopped: ${s.why}`}${s && s.errors > 0 ? ` · ${s.errors} failure${s.errors === 1 ? "" : "s"}` : ""}`);
  }
  const commands = [...host.book.commands.values()];
  if (commands.length > 0) {
    c.head("Their commands");
    for (const k of commands) c.row(k.chat ? `!${k.word}` : k.word, `${k.help || "(no help)"} · ${k.script.id}${k.chat ? ", in chat" : ""}`);
  }
  const rules = [...host.book.rules.values()];
  if (rules.length > 0) {
    c.head("Their rules");
    for (const r of rules) c.row(r.name, `${JSON.stringify(host.ruleNow(r.name))} · ${r.spec.help ?? ""} · ${r.script.id}`);
  }
};

function escapesFolder(name: string): boolean {
  if (name === "" || name !== name.trim() || name.includes("\0") || name.includes("\\")) return true;
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return false;
  let depth = 0;
  for (const seg of name.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (--depth < 0) return true;
    } else depth++;
  }
  return false;
}

const load: AdminRun = (c, [file]) => {
  if (!c.host.loadScript) return c.fail("This server loads no script.");
  const name = String(file);
  if (escapesFolder(name)) return c.fail(`script.load ${name}: script path must stay inside the server's folder.`);
  // (The answer comes once the script's engine is made: a moment later, in the server's log and to whoever asked.)
  void c.host.loadScript(name).then(
    (said) => {
      c.say(said);
      c.changed(`script.load ${name}: ${said}`);
    },
    (e: unknown) => c.fail(`script.load ${name}: ${e instanceof Error ? e.message : String(e)}`),
  );
};

const reload: AdminRun = (c, [file]) => {
  if (!c.host.reloadScript) return c.fail("This server reloads no script.");
  const name = String(file);
  if (escapesFolder(name)) return c.fail(`script.reload ${name}: script path must stay inside the server's folder.`);
  void c.host.reloadScript(name).then(
    (said) => {
      c.say(said);
      c.changed(`script.reload ${name}: ${said}`);
    },
    (e: unknown) => c.fail(`script.reload ${name}: ${e instanceof Error ? e.message : String(e)}`),
  );
};

const unload: AdminRun = (c, [id]) => {
  const host = c.host.scripts;
  if (!host?.remove(String(id))) return c.fail(`"${id}" is no script of this server (scripts lists them).`);
  c.changed(`script.unload ${id}`);
  c.say(`${id} is off the match, and out of the matches after.`);
};

export const SCRIPT_RUNS: Readonly<Record<string, AdminRun>> = { scripts, "script.load": load, "script.reload": reload, "script.unload": unload };

/**
 * A script's own command or rule called `name` (a script host's: src/script/host/book.ts), run with the words after
 * it — or false: no script has one.
 */
export function scriptNamed(c: AdminContext, host: ScriptHost | undefined, name: string, words: readonly Word[]): boolean {
  if (!host) return false;
  const n = name.toLowerCase();
  const command = host.book.commands.get(n);
  const rule = host.book.rules.get(n);
  if (!command && !rule) return false;
  if (!c.caller.operator) {
    c.fail(`${n}: ${OPERATOR_ONLY}.`);
    return true;
  }
  if (command) {
    if (!host.runCommand(n, words.map((w) => w.text))) c.fail(`${n}: its script is not running.`);
    else c.changed(`${n} ${words.map((w) => w.text).join(" ")}`.trim());
    return true;
  }
  if (words.length === 0) {
    c.row(n, `${JSON.stringify(host.ruleNow(n))}  ·  ${rule!.spec.help ?? ""}  ·  script ${rule!.script.id}`);
    return true;
  }
  const value = words.map((w) => w.text).join(" ");
  if (!host.setRule(n, value)) c.fail(`${n}: "${value}" is not what it takes (${typeof rule!.spec.value === "boolean" ? "on or off" : typeof rule!.spec.value === "number" ? `a number${rule!.spec.min !== undefined ? ` from ${rule!.spec.min}` : ""}${rule!.spec.max !== undefined ? ` to ${rule!.spec.max}` : ""}` : "a word"}).`);
  else {
    c.say(`${n} is ${JSON.stringify(host.ruleNow(n))}.`);
    c.changed(`${n} ${value}`);
  }
  return true;
}
