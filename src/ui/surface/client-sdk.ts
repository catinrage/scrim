/**
 * Self-contained browser runtime injected into every sandboxed Scrim Surface `<iframe>`.
 *
 * Exposes frozen `window.ScrimUI` communicating strictly over the transferred `MessagePort`:
 * - `ScrimUI.tables.get / all / subscribe`
 * - `ScrimUI.send / on`
 * - `ScrimUI.self / match / roster`
 * - `ScrimUI.worldToScreen(x, y, z?)`
 * - `ScrimUI.assetUrl(relPath)`
 * - `ScrimUI.setInteractive(on)` & `ScrimUI.setHitRegions(rects)` + automatic `[data-interactive]` sync
 * - Escape forwarding (never traps player), watchdog ping/pong, and uncaught error reporting.
 */

/** Return the inline script text injected before any modder script inside the sandboxed iframe. */
export function buildClientSdkScript(): string {
  return `(function(){
"use strict";
if (window.ScrimUI) return;
var port = null;
var outQueue = [];
var assets = Object.create(null);
var tables = Object.create(null);
var tableSubs = Object.create(null);
var eventSubs = Object.create(null);
var selfSnap = null;
var matchSnap = { mode: "", map: "", phase: "live", round: 1, time: 0, scores: [] };
var rosterSnap = [];
var hudSnap = null;
var radarMapSnap = null;
var keysSnap = Object.create(null);
var frameSubs = [];
var camSnap = { x: 0, y: 0, viewHeight: 15, height: 20.4, aspect: 16 / 9, viewportWidth: window.innerWidth || 1280, viewportHeight: window.innerHeight || 720 };
var manualRegions = [];
var domRegions = [];
var regionTimer = 0;
var interactiveLocked = false;
var pointerWasInHit = false;

function pointInHitRegions(x, y) {
  for (var i = 0; i < manualRegions.length; i++) {
    var r = manualRegions[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return true;
  }
  for (var j = 0; j < domRegions.length; j++) {
    var d = domRegions[j];
    if (x >= d.x && x <= d.x + d.w && y >= d.y && y <= d.y + d.h) return true;
  }
  return false;
}

function isTextInputEl(el) {
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  var tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    var type = String(el.type || "text").toLowerCase();
    return type !== "range" && type !== "button" && type !== "submit" && type !== "reset" && type !== "checkbox" && type !== "radio" && type !== "color";
  }
  return false;
}

function post(msg) {
  if (port) {
    try { port.postMessage(msg); } catch (_) {}
  } else if (outQueue.length < 64) {
    outQueue.push(msg);
  }
}

function flushRegions() {
  regionTimer = 0;
  var all = manualRegions.concat(domRegions);
  post({ t: "hitRegions", rects: all });
}

function scheduleRegions() {
  if (regionTimer) return;
  regionTimer = window.setTimeout(flushRegions, 32);
}

function scanInteractiveDom() {
  var list = document.querySelectorAll("[data-interactive]");
  var next = [];
  for (var i = 0; i < list.length && next.length < 64; i++) {
    var el = list[i];
    if (!el || !el.getBoundingClientRect) continue;
    var r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      next.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
  }
  domRegions = next;
  scheduleRegions();
}

function cloneObj(o) {
  if (!o || typeof o !== "object") return {};
  var out = {};
  var keys = Object.keys(o);
  for (var i = 0; i < keys.length; i++) out[keys[i]] = o[keys[i]];
  return out;
}

function notifyTable(name) {
  var subs = tableSubs[name];
  if (!subs || subs.length === 0) return;
  var snap = cloneObj(tables[name]);
  var copy = subs.slice();
  for (var i = 0; i < copy.length; i++) {
    try { copy[i](name, snap); } catch (e) { reportError(e); }
  }
}

function notifyEvent(name, payload) {
  var subs = eventSubs[name];
  if (!subs || subs.length === 0) return;
  var copy = subs.slice();
  for (var i = 0; i < copy.length; i++) {
    try { copy[i](payload); } catch (e) { reportError(e); }
  }
}

function notifyFrame() {
  if (frameSubs.length === 0) return;
  var copy = frameSubs.slice();
  for (var i = 0; i < copy.length; i++) {
    try { copy[i](hudSnap, selfSnap, matchSnap, rosterSnap); } catch (e) { reportError(e); }
  }
}

function reportError(err) {
  var msg = err && err.message ? String(err.message) : String(err || "Unknown UI error");
  post({ t: "error", message: msg.slice(0, 300) });
}

function handleMessage(ev) {
  var msg = ev && ev.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.t === "init") {
    assets = Object.create(null);
    if (msg.assets && typeof msg.assets === "object") {
      var ak = Object.keys(msg.assets);
      for (var i = 0; i < ak.length; i++) assets[ak[i]] = msg.assets[ak[i]];
    }
    tables = Object.create(null);
    if (msg.tables && typeof msg.tables === "object") {
      var tk = Object.keys(msg.tables);
      for (var j = 0; j < tk.length; j++) {
        tables[tk[j]] = msg.tables[tk[j]];
        notifyTable(tk[j]);
      }
    }
    selfSnap = msg.self || null;
    if (msg.match) matchSnap = msg.match;
    if (Array.isArray(msg.roster)) rosterSnap = msg.roster;
    if (msg.camera) camSnap = msg.camera;
    if (msg.hud !== undefined) hudSnap = msg.hud;
    if (msg.radarMap !== undefined) radarMapSnap = msg.radarMap;
    if (msg.keys && typeof msg.keys === "object") keysSnap = msg.keys;
    notifyFrame();
    scanInteractiveDom();
  } else if (msg.t === "frame") {
    selfSnap = msg.self || null;
    if (msg.match) matchSnap = msg.match;
    if (Array.isArray(msg.roster)) rosterSnap = msg.roster;
    if (msg.camera) camSnap = msg.camera;
    if (msg.hud !== undefined) hudSnap = msg.hud;
    if (msg.keys && typeof msg.keys === "object") keysSnap = msg.keys;
    notifyFrame();
  } else if (msg.t === "table") {
    if (msg.data === null || msg.data === undefined) delete tables[msg.table];
    else tables[msg.table] = msg.data;
    notifyTable(msg.table);
  } else if (msg.t === "event") {
    notifyEvent(msg.event, msg.payload);
  } else if (msg.t === "ping") {
    post({ t: "pong", id: msg.id });
  }
}

function bindPort(p) {
  if (!p || port) return;
  port = p;
  port.onmessage = handleMessage;
  port.start();
  post({ t: "ready" });
  while (outQueue.length > 0) post(outQueue.shift());
}

if (window.__SURFACE_PORT__) {
  var initialPort = window.__SURFACE_PORT__;
  try { delete window.__SURFACE_PORT__; } catch (_) { window.__SURFACE_PORT__ = null; }
  bindPort(initialPort);
}

window.addEventListener("message", function(ev) {
  if (port) return;
  var d = ev && ev.data;
  if (!d || d.t !== "surface:connect" || !ev.ports || !ev.ports[0]) return;
  bindPort(ev.ports[0]);
});

window.addEventListener("keydown", function(e) {
  if (e.key === "Escape" || e.code === "Escape") {
    interactiveLocked = false;
    post({ t: "escape" });
  }
}, true);

window.addEventListener("pointermove", function(e) {
  if (interactiveLocked || e.buttons !== 0) return;
  var inside = pointInHitRegions(e.clientX, e.clientY);
  if (!inside) {
    pointerWasInHit = false;
    post({ t: "pointerOut" });
  } else {
    pointerWasInHit = true;
  }
}, { passive: true });

window.addEventListener("pointerup", function(e) {
  if (interactiveLocked) return;
  if (!pointInHitRegions(e.clientX, e.clientY)) {
    pointerWasInHit = false;
    post({ t: "pointerOut" });
    return;
  }
  var active = document.activeElement;
  if (!isTextInputEl(active)) {
    if (active && typeof active.blur === "function") {
      try { active.blur(); } catch (_) {}
    }
    post({ t: "releaseFocus" });
  }
}, { passive: true });

document.addEventListener("pointerleave", function() {
  if (interactiveLocked || !pointerWasInHit) return;
  pointerWasInHit = false;
  post({ t: "pointerOut" });
}, { passive: true });

window.addEventListener("error", function(e) {
  reportError(e && (e.error || e.message));
});
window.addEventListener("unhandledrejection", function(e) {
  reportError(e && e.reason);
});

function normalizeRelAsset(p) {
  if (typeof p !== "string") return null;
  var s = p.trim().replace(/^\\.\\//, "");
  if (!s || s.indexOf("..") >= 0 || s.indexOf("\\\\") >= 0 || s.charAt(0) === "/") return null;
  return s.indexOf("ui/") === 0 ? s : "ui/" + s;
}

var tablesApi = Object.freeze({
  get: function(table, key) {
    var t = tables[String(table)];
    if (!t || !Object.prototype.hasOwnProperty.call(t, String(key))) return undefined;
    return t[String(key)];
  },
  all: function(table) {
    return cloneObj(tables[String(table)]);
  },
  subscribe: function(table, fn) {
    if (typeof fn !== "function") return function() {};
    var name = String(table);
    if (!tableSubs[name]) tableSubs[name] = [];
    tableSubs[name].push(fn);
    if (tables[name]) {
      try { fn(name, cloneObj(tables[name])); } catch (e) { reportError(e); }
    }
    return function() {
      var list = tableSubs[name];
      if (!list) return;
      var idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    };
  }
});

var api = Object.freeze({
  tables: tablesApi,
  send: function(event, payload) {
    post({ t: "send", event: String(event), payload: payload === undefined ? null : payload });
  },
  on: function(event, fn) {
    if (typeof fn !== "function") return function() {};
    var name = String(event);
    if (!eventSubs[name]) eventSubs[name] = [];
    eventSubs[name].push(fn);
    return function() {
      var list = eventSubs[name];
      if (!list) return;
      var idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    };
  },
  self: function() { return selfSnap; },
  match: function() { return matchSnap; },
  roster: function() { return rosterSnap; },
  hud: function() { return hudSnap; },
  radarMap: function() { return radarMapSnap; },
  keys: function() { return cloneObj(keysSnap); },
  onFrame: function(fn) {
    if (typeof fn !== "function") return function() {};
    frameSubs.push(fn);
    if (hudSnap !== null) {
      try { fn(hudSnap, selfSnap, matchSnap, rosterSnap); } catch (e) { reportError(e); }
    }
    return function() {
      var idx = frameSubs.indexOf(fn);
      if (idx >= 0) frameSubs.splice(idx, 1);
    };
  },
  worldToScreen: function(x, y, z) {
    var h = Math.max(0.2, camSnap.height);
    var cz = Math.max(0, Math.min(typeof z === "number" && isFinite(z) ? z : 0, h - 0.1));
    var k = h / (h - cz);
    var px = camSnap.x + (x - camSnap.x) * k;
    var py = camSnap.y + (y - camSnap.y) * k;
    var vh = Math.max(1e-4, camSnap.viewHeight);
    var vw = Math.max(1e-4, vh * Math.max(1e-4, camSnap.aspect));
    var u = 0.5 + (px - camSnap.x) / vw;
    var v = 0.5 + (py - camSnap.y) / vh;
    return { x: u * camSnap.viewportWidth, y: v * camSnap.viewportHeight, visible: isFinite(u) && isFinite(v) && u >= 0 && u <= 1 && v >= 0 && v <= 1 };
  },
  assetUrl: function(relPath) {
    var key = normalizeRelAsset(relPath);
    if (!key) return null;
    return Object.prototype.hasOwnProperty.call(assets, key) ? assets[key] : null;
  },
  setInteractive: function(on) {
    interactiveLocked = Boolean(on);
    post({ t: "interactive", on: interactiveLocked });
  },
  setHitRegions: function(rects) {
    manualRegions = Array.isArray(rects) ? rects.slice(0, 64) : [];
    scheduleRegions();
  }
});

Object.defineProperty(window, "ScrimUI", { value: api, writable: false, configurable: false });

function startObservers() {
  scanInteractiveDom();
  if (typeof MutationObserver !== "undefined" && document.body) {
    var mo = new MutationObserver(scanInteractiveDom);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-interactive", "style", "class", "hidden"] });
  }
  if (typeof ResizeObserver !== "undefined" && document.body) {
    var ro = new ResizeObserver(scanInteractiveDom);
    ro.observe(document.body);
  }
  window.addEventListener("resize", scanInteractiveDom);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startObservers);
else startObservers();
})();`;
}
