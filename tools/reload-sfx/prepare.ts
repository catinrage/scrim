/**
 * The generated reload clips made into the game's: for each clip of the sheet, its two takes measured and the better
 * chosen (tools/reload-sfx/picks.tsv: the choice and its reason — a row marked `human` is kept as it is), cut to start
 * on its transient, its tail trimmed and faded, all brought to one level, and laid end to end in one mono mp3 (one
 * fetch, one decode: assets/sounds/reloads.mp3), with where each lies and the sheet's events in
 * src/audio/reload-sounds.json.
 *
 *   bun tools/reload-sfx/prepare.ts <raw dir>     the raw dir holds manifest.tsv and <clip>.t1.mp3 / <clip>.t2.mp3
 *
 * The raw takes stay out of the repo; only what this writes ships.
 */
import { tmpdir } from "node:os";
import { judge, measure, type Measure, type Verdict } from "./analyse";
import { roomsOf } from "./rooms";
import { cut, levelGain, scaled } from "./shape";
import { buildSheet } from "./sheet";
import { FIRST_LEVEL, packSounds } from "./pack";

const RATE = 44100;
const ROOT = new URL("../../", import.meta.url).pathname;
const PICKS = `${ROOT}tools/reload-sfx/picks.tsv`;
export const SPRITE = `${ROOT}assets/sounds/reloads.mp3`;
export const INDEX = `${ROOT}src/audio/reload-sounds.json`;

/** Clips whose sound is a texture — a rustle, a pour, a rattle, a hum —: several events and a soft onset are their nature. */
const TEXTURED = new Set([
  "foley-start",
  "foley-pouch",
  "revolver-eject",
  "revolver-load",
  "mg-box-off",
  "mg-belt-lay",
  "ammo-can-off",
  "rpg-rocket-draw",
  "rpg-rocket-slide",
  "crate-shells",
  "can-lift",
  "fuel-pour",
  "can-stow",
  "chainsaw-pull-start",
  "flame-valve-close",
  "flame-coupling-off",
  "flame-valve-open",
  "laser-cell-out",
  "laser-cell-in",
  "laser-charge",
  "sun-cell-out",
  "sun-cell-in",
  "sun-charge",
]);

interface Pick {
  readonly clip: string;
  readonly take: string;
  readonly by: "auto" | "human";
  readonly reason: string;
}

/** Decode a file to mono float PCM at RATE. */
function decode(file: string): Float32Array {
  const p = Bun.spawnSync(["ffmpeg", "-v", "error", "-i", file, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"]);
  if (p.exitCode !== 0) throw new Error(`ffmpeg could not decode ${file}: ${p.stderr.toString()}`);
  const b = p.stdout;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

async function readPicks(): Promise<Map<string, Pick>> {
  const file = Bun.file(PICKS);
  if (!(await file.exists())) return new Map();
  const rows = (await file.text()).split("\n").filter((l) => l && !l.startsWith("#") && !l.startsWith("clip\t"));
  return new Map(
    rows.map((l) => {
      const [clip = "", take = "", by = "", reason = ""] = l.split("\t");
      return [clip, { clip, take, by: by === "human" ? "human" : "auto", reason }];
    }),
  );
}

const describe = (take: string, m: Measure, v: Verdict): string =>
  `${take}: attack ${(m.attack * 1000).toFixed(0)} ms, ${m.events} event${m.events === 1 ? "" : "s"}, rings ${m.active.toFixed(2)} s${[...v.faults, ...v.notes].length > 0 ? ` (${[...v.faults, ...v.notes].join("; ")})` : ""}`;

async function main(raw: string): Promise<void> {
  const sheet = buildSheet();
  const rooms = roomsOf(sheet.items);
  const manifest = (await Bun.file(`${raw}/manifest.tsv`).text()).trim().split("\n").map((l) => l.split("\t"));
  const old = await readPicks();
  const picks: Pick[] = [];
  const flagged: string[] = [];
  const clips = new Map<string, Float32Array>();
  for (const spec of sheet.clips) {
    const takes = manifest.filter(([clip]) => clip === spec.id).map(([, take = "", file = ""]) => ({ take, pcm: decode(`${raw}/${file}`) }));
    if (takes.length === 0) throw new Error(`no take of ${spec.id} in ${raw}`);
    const rated = takes.map((t) => {
      const m = measure(t.pcm, RATE);
      return { ...t, m, v: judge(m, { room: rooms.get(spec.id) ?? 1, textured: TEXTURED.has(spec.id) }) };
    });
    const best = [...rated].sort((a, b) => a.v.penalty - b.v.penalty)[0]!;
    const human = old.get(spec.id);
    const chosen = human?.by === "human" ? (rated.find((r) => r.take === human.take) ?? best) : best;
    if (rated.every((r) => r.v.faults.length > 0)) flagged.push(`${spec.id} (${rated.map((r) => `${r.take}: ${r.v.faults.join(", ")}`).join("; ")})`);
    const others = rated.filter((r) => r !== chosen).map((r) => describe(r.take, r.m, r.v));
    picks.push(human?.by === "human" ? human : { clip: spec.id, take: chosen.take, by: "auto", reason: [describe(chosen.take, chosen.m, chosen.v), ...others.map((o) => `over ${o}`)].join(" — ") });
    const shaped = cut(chosen.pcm, RATE, chosen.m, TEXTURED.has(spec.id), rooms.get(spec.id));
    clips.set(spec.id, scaled(shaped, levelGain(shaped)));
  }
  await Bun.write(PICKS, `# The take of each reload clip (tools/reload-sfx/prepare.ts): \`human\` in the third column keeps a row as written.\nclip\ttake\tby\treason\n${picks.map((p) => `${p.clip}\t${p.take}\t${p.by}\t${p.reason}`).join("\n")}\n`);
  const packed = await packSounds(clips, RATE, SPRITE, `${tmpdir()}/reload-sfx-${process.pid}.f32`);
  await Bun.write(INDEX, `${JSON.stringify({ first: packed.first, level: FIRST_LEVEL, clips: packed.index, items: Object.fromEntries(sheet.items.map((i) => [i.item, i.events.map((e) => [e.stage, e.offset, e.clip, e.gain ?? 1])])) })}\n`);
  const out = process.stdout;
  out.write(`${clips.size} clips, ${packed.seconds.toFixed(1)} s, ${(packed.bytes / 1024).toFixed(0)} KB (${SPRITE}); decoded back, the clips sit ${packed.drift} samples off\n`);
  out.write(flagged.length > 0 ? `both takes look wrong:\n  ${flagged.join("\n  ")}\n` : "no clip has two bad takes\n");
}

if (import.meta.main) {
  const raw = process.argv[2];
  if (!raw) throw new Error("usage: bun tools/reload-sfx/prepare.ts <raw dir>");
  await main(raw);
}
