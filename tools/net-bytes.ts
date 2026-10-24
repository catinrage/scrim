/**
 * What a client is sent, a second (docs/plan M8: "downstream ≤ 64 kbit/s per client" at 5 v 5): bot matches behind
 * a real server, a client at every soldier, each sent what its player may know, every message packed as a socket's
 * link packs it (tests/wire-bytes.ts; tests/net-budget.test.ts holds the budget with the same count).
 *
 *   bun tools/net-bytes.ts [seconds=60]            # team deathmatch on Dust Yard, 2 v 2 and 5 v 5
 *   bun tools/net-bytes.ts 60 --fields             # and which fields and events the bytes are
 *   bun tools/net-bytes.ts 60 --whole              # every client sent everything (no interest filter)
 *
 * One line a step: the JSON of plain patches (what travelled before the wire), the same patches packed (the format),
 * the patches with what moves by itself left out (the steps: sim/field-steps.ts), and with others' bodies at their
 * precision (sim/field-precision.ts). States travel 64 times a second, events with them.
 *
 * Then the same match with its states as datagrams (the lane: net/protocol.ts, server/sending.ts) — each client
 * saying what it holds a round trip late, ten bytes before each datagram — on a link that loses nothing, on ones
 * that lose 2 % and 5 % of what comes down, and with each state made against what its client acknowledged.
 */
import { measure, type Measured } from "../tests/wire-bytes";
import { HEIST_DEPOT, TDM_2V2, TDM_5V5 } from "../tests/wire-matches";

const args = process.argv.slice(2);
const seconds = Number(args.find((a) => /^\d+$/.test(a)) ?? 60);
const detail = args.includes("--fields");
const whole = args.includes("--whole");
const kb = (bytes: number): string => (bytes / 1024).toFixed(2).padStart(7);

function top(of: ReadonlyMap<string, number>, total: number, most: number): void {
  for (const [name, bytes] of [...of].sort((a, b) => b[1] - a[1]).slice(0, most)) console.log(`      ${name.padEnd(36)} ${kb(bytes)} KB/s ${((bytes / total) * 100).toFixed(1).padStart(5)} %`);
}

function line(label: string, m: Measured): void {
  console.log(`  ${label.padEnd(46)} ${kb(m.mean.down)} KB/s  (patches ${kb(m.mean.patch)}, events ${kb(m.mean.events)}, the rest ${kb(m.mean.envelope)}; the client sent most ${kb(m.worst)})`);
}

for (const [name, recipe] of [
  ["team deathmatch, 2 v 2 on Dust Yard", TDM_2V2],
  ["team deathmatch, 5 v 5 on Dust Yard", TDM_5V5],
  ["a heist on the depot (nine guards)", HEIST_DEPOT],
] as const) {
  const exact = measure(recipe, { seconds, whole, detail, before: true });
  const precise = measure(recipe, { seconds, whole, detail, server: { precise: true } });
  console.log(`\n${name}, ${exact.clients} clients, ${seconds} s${whole ? ", every client sent everything" : ""}: a client is sent, a second —`);
  console.log(`  ${"as JSON, plain patches (before)".padEnd(46)} ${kb(exact.json)} KB/s`);
  console.log(`  ${"packed, plain patches (the format)".padEnd(46)} ${kb(exact.packedPlain)} KB/s`);
  line("packed, what moves by itself left out", exact);
  line("… and others' bodies at their precision", precise);
  console.log(`  the hello: ${kb(exact.hello)} KB`);
  if (!whole) {
    // (Ticks a client's word of what it holds is late: a round trip of 50, 100 and 200 ms, and the tick it waits to be sent.)
    for (const acks of [4, 7, 13]) {
      for (const loss of [0, 0.02, 0.05]) line(`as datagrams, acks ${acks} ticks late, ${loss * 100} % lost`, measure(recipe, { seconds, server: { precise: true }, lane: { acks, header: 10, loss } }));
      line(`… against what was acknowledged, ${acks} ticks late`, measure(recipe, { seconds, server: { precise: true, bases: "acknowledged" }, lane: { acks, header: 10 } }));
    }
  }
  if (detail) {
    for (const [label, m] of [
      ["to the bit", exact],
      ["at precision", precise],
    ] as const) {
      console.log(`    the patches' bytes by field, ${label}:`);
      top(m.fields, m.mean.patch, 28);
      console.log(`    the events' bytes by type, ${label}:`);
      top(m.types, m.mean.events, 12);
    }
  }
}
