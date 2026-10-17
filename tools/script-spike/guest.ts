// The guest side of the spike: one script (plain JS, what `tsc` would emit from a mod's TypeScript), run unchanged in
// every runtime. It talks to the host only through the globals `__h_getHp`, `__h_getX`, `__h_dice` (numbers in,
// numbers out), and exposes its hooks as globals. `digest()` folds everything it computed into one 32-bit number, so
// two runs (or two runtimes) that agree on it computed the same bits.

/** Run before the script: the deterministic environment (no clock, no host randomness, nothing GC-observable). */
export const PRELUDE = `
(function () {
  const g = globalThis;
  const banned = () => { throw new Error("not available in a Scrim script"); };
  Math.random = banned;
  for (const name of ["Date", "WeakRef", "FinalizationRegistry", "SharedArrayBuffer", "Atomics",
                      "setTimeout", "setInterval", "queueMicrotask", "performance", "console", "fetch",
                      "Bun", "process", "require", "eval"]) {
    try { delete g[name]; } catch {}
    if (name in g) { try { g[name] = undefined; } catch {} }
  }
  Object.freeze(Math);
})();
`;

export const GUEST_SRC = `
let acc = 2166136261 >>> 0;
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
function mixNum(x) {
  f64[0] = x;
  acc = (Math.imul(acc ^ u32[0], 16777619) >>> 0);
  acc = (Math.imul(acc ^ u32[1], 16777619) >>> 0);
}
function mixStr(s) { for (let i = 0; i < s.length; i++) acc = (Math.imul(acc ^ s.charCodeAt(i), 16777619) >>> 0); }
let calls = 0;

globalThis.onEmpty = function () {};
globalThis.onArgs = function (a, b, c, d) { return a + b * c - d; };
globalThis.onObj = function (ev) { return ev.armor > 0 ? ev.amount * 0.5 : ev.amount; };
globalThis.onJson = function (s) { const ev = JSON.parse(s); return ev.armor > 0 ? ev.amount * 0.5 : ev.amount; };

// A hook of the realistic load: kind 0 damage, 1 step, 2 use, 3 move. Floats, division, sqrt, a host query.
globalThis.onHook = function (kind, sid, a, b) {
  let r;
  if (kind === 0) r = b > 0 ? a * 0.55 : a;
  else if (kind === 1) r = Math.sqrt(a * a + b * b) / 7;
  else if (kind === 2) r = __h_getHp(sid) > 50 ? 1 : 0;
  else r = (a - b) / (1 + (sid % 5));
  mixNum(r);
  if ((++calls % 97) === 0) mixStr(String(r));
  return r;
};

// One onTick: reads every soldier back through host callbacks and draws one die.
globalThis.onTick = function (t) {
  let s = 0;
  for (let i = 0; i < 64; i++) s += __h_getHp(i) * 0.5 + __h_getX(i) / 3;
  s += __h_dice();
  mixNum(s + t);
  return s;
};

// Guest-heavy work, the kind a bot brain does: a breadth-first search over a 64 × 64 grid with walls.
globalThis.bfs = function () {
  const W = 64, N = W * W, dist = new Int32Array(N).fill(-1), queue = new Int32Array(N);
  let reached = 0, total = 0;
  for (let start = 0; start < 8; start++) {
    dist.fill(-1);
    let head = 0, tail = 0;
    queue[tail++] = start * 7; dist[start * 7] = 0;
    while (head < tail) {
      const c = queue[head++], x = c % W, y = (c / W) | 0;
      const nb = [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, y > 0 ? c - W : -1, y < W - 1 ? c + W : -1];
      for (const n of nb) {
        if (n < 0 || dist[n] >= 0 || (n % 5 === 0 && n % 3 !== 0)) continue;
        dist[n] = dist[c] + 1; queue[tail++] = n; reached++; total += dist[n];
      }
    }
  }
  mixNum(total);
  return reached;
};

globalThis.digest = function () { return acc; };

// Misbehaviour.
globalThis.spin = function () { for (;;) {} };
globalThis.recurse = function r(n) { return r(n + 1) + 1; };
// Strings: the allocation QuickJS's own limit does not see (see rt-quickjs.ts).
globalThis.hog = function () { const keep = []; for (let i = 0; ; i++) keep.push("x".repeat(1000) + i); };
globalThis.probeEnv = function () {
  const out = [];
  try { Math.random(); out.push("random!"); } catch { out.push("random-banned"); }
  out.push(typeof Date, typeof performance, typeof setTimeout, typeof WeakRef);
  return out.join(",");
};
`;
