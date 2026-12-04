/**
 * The deterministic environment (M10 SC1's, checked in every runtime: tools/script-spike/guest.ts): evaluated first in
 * each script's engine. Nothing of the host's clock or dice is there to reach — `Math.random` throws, `Date`, timers,
 * `performance`, `WeakRef`, `FinalizationRegistry`, `SharedArrayBuffer`, `Atomics` and `eval` are gone — and `Math`
 * is frozen. `console` writes to the server's log (`__n.log`). The match's time, dice and maths are the API's.
 */
export const PRELUDE = `(function () {
  "use strict";
  const g = globalThis;
  const banned = function () { throw new Error("Math.random is not in a Scrim script: use dice (import { dice } from \\"scrim\\")"); };
  Object.defineProperty(Math, "random", { value: banned, writable: false, configurable: false });
  const gone = ["Date", "WeakRef", "FinalizationRegistry", "SharedArrayBuffer", "Atomics", "setTimeout", "setInterval",
    "clearTimeout", "clearInterval", "queueMicrotask", "performance", "fetch", "eval", "print", "os", "std"];
  for (const name of gone) {
    try { delete g[name]; } catch (e) {}
    if (name in g) { try { Object.defineProperty(g, name, { value: undefined, writable: false, configurable: false }); } catch (e) {} }
  }
  Object.freeze(Math);
  const log = g.__n.log;
  const say = function (level) {
    return function () {
      const words = [];
      for (let i = 0; i < arguments.length; i++) {
        const w = arguments[i];
        let t;
        try { t = typeof w === "string" ? w : JSON.stringify(w); } catch (e) { t = String(w); }
        words.push(t === undefined ? String(w) : t);
      }
      log(level, words.join(" "));
    };
  };
  Object.defineProperty(g, "console", { value: Object.freeze({ log: say("info"), info: say("info"), warn: say("warn"), error: say("error"), debug: say("info") }) });
})();
`;
