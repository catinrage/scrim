/**
 * Scrim Standard Tactical HUD — Circular Compass Bezel Radar Renderer (`std/hud`).
 *
 * Achieves pixel-for-pixel visual parity with Scrim's native `ui/radar.ts` while running
 * 100% inside the sandboxed Surface iframe using `window.ScrimUI.radarMap()` and `hud.radar`.
 */
export const STD_HUD_RADAR_JS = `(function() {
"use strict";

var planImg = null;
var planUrlLoaded = "";
var tileBuf = null;
var tileBufKey = "";
var fitKey = "";
var canvasSize = 0;

function getPlanImage(rm) {
  if (!rm || !rm.planUrl) return null;
  if (planUrlLoaded !== rm.planUrl) {
    planUrlLoaded = rm.planUrl;
    planImg = new Image();
    planImg.src = rm.planUrl;
  }
  return planImg && planImg.complete && planImg.naturalWidth > 0 ? planImg : null;
}

function getFallbackTiles(rm) {
  if (!rm || !rm.cols || !rm.rows || !rm.tiles) return null;
  var key = rm.w + "x" + rm.h + ":" + rm.cols + "x" + rm.rows;
  if (tileBuf && tileBufKey === key) return tileBuf;
  var c = document.createElement("canvas");
  c.width = rm.cols;
  c.height = rm.rows;
  var g = c.getContext("2d");
  if (!g) return null;
  var img = g.createImageData(rm.cols, rm.rows);
  var d = img.data;
  var t = rm.tiles;
  for (var i = 0; i < t.length; i++) {
    var ch = t.charCodeAt(i);
    var p = i * 4;
    if (ch === 50) { d[p] = 178; d[p + 1] = 152; d[p + 2] = 114; d[p + 3] = 220; }
    else if (ch === 49) { d[p] = 116; d[p + 1] = 100; d[p + 2] = 78; d[p + 3] = 175; }
    else if (ch === 51) { d[p] = 36; d[p + 1] = 74; d[p + 2] = 104; d[p + 3] = 190; }
    else { d[p] = 24; d[p + 1] = 22; d[p + 2] = 19; d[p + 3] = 0; }
  }
  g.putImageData(img, 0, 0);
  tileBuf = c;
  tileBufKey = key;
  return c;
}

function fitCanvas(canvas) {
  var dpr = Math.min(2, window.devicePixelRatio || 1);
  var measured = canvas.clientWidth || 168;
  var key = window.innerWidth + "x" + window.innerHeight + "@" + dpr + ":" + measured;
  if (key === fitKey && canvasSize > 0) return canvasSize;
  fitKey = key;
  canvasSize = Math.round(measured * dpr);
  if (canvas.width !== canvasSize) canvas.width = canvasSize;
  if (canvas.height !== canvasSize) canvas.height = canvasSize;
  return canvasSize;
}

function drawSightPoly(g, cast, scale, stroke) {
  var n = cast.reach ? cast.reach.length : 0;
  if (n < 3) return;
  var x0 = cast.x, y0 = cast.y;
  var reach = cast.reach, from = cast.from, to = cast.to;
  var atX = function(i, r) { return x0 + Math.cos((i / n) * Math.PI * 2) * r; };
  var atY = function(i, r) { return y0 + Math.sin((i / n) * Math.PI * 2) * r; };
  g.beginPath();
  for (var i = 0; i < n; i++) {
    var j = (i + 1) % n;
    var shaded = from && to && from[i] < to[i] && from[j] < to[j];
    var ri = shaded ? from[i] : reach[i];
    var rj = shaded ? from[j] : reach[j];
    g.moveTo(x0, y0);
    g.lineTo(atX(i, ri), atY(i, ri));
    g.lineTo(atX(j, rj), atY(j, rj));
    g.closePath();
    if (!shaded || (to[i] >= reach[i] && to[j] >= reach[j])) continue;
    g.moveTo(atX(i, to[i]), atY(i, to[i]));
    g.lineTo(atX(i, reach[i]), atY(i, reach[i]));
    g.lineTo(atX(j, reach[j]), atY(j, reach[j]));
    g.lineTo(atX(j, to[j]), atY(j, to[j]));
    g.closePath();
  }
  g.fill();
  g.beginPath();
  for (var k = 0; k <= n; k++) {
    var idx = k % n;
    var px = atX(idx, reach[idx]);
    var py = atY(idx, reach[idx]);
    if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.lineWidth = 1 / scale;
  g.strokeStyle = stroke;
  g.stroke();
}

window.__drawStdRadar = function(canvas, radar, rm, objectives, stormZone) {
  if (!canvas || !radar || !rm || !rm.w || !rm.h) return;
  var g = canvas.getContext("2d");
  if (!g) return;
  var n = fitCanvas(canvas);
  var half = n / 2;
  var range = Math.max(8, radar.zoom || rm.nearRange || 22);
  var vx = radar.zoomMode === "map" ? rm.w / 2 : radar.playerX;
  var vy = radar.zoomMode === "map" ? rm.h / 2 : radar.playerY;
  var scale = half / range;

  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, n, n);
  g.save();
  g.beginPath();
  g.arc(half, half, half - 1, 0, Math.PI * 2);
  g.clip();
  g.setTransform(scale, 0, 0, scale, half - vx * scale, half - vy * scale);

  // 1. Warm radial sight polygon + shared-ally blue sight polygons
  var glow = Math.min(range, (rm.nearRange || 22) * 1.8);
  var grad = g.createRadialGradient(radar.playerX, radar.playerY, 0, radar.playerX, radar.playerY, glow);
  grad.addColorStop(0, "rgba(255, 190, 110, 0.42)");
  grad.addColorStop(0.6, "rgba(255, 170, 80, 0.2)");
  grad.addColorStop(1, "rgba(255, 160, 70, 0.08)");
  g.fillStyle = grad;
  if (radar.fog === false) {
    g.fillRect(radar.playerX - glow, radar.playerY - glow, glow * 2, glow * 2);
  } else if (radar.sight && radar.sight.reach && radar.sight.reach.length > 2) {
    drawSightPoly(g, radar.sight, scale, "rgba(255, 196, 120, 0.35)");
  }
  var shared = radar.sharedSights || [];
  for (var si = 0; si < shared.length; si++) {
    var sc = shared[si];
    var ag = g.createRadialGradient(sc.x, sc.y, 0, sc.x, sc.y, glow);
    ag.addColorStop(0, "rgba(180, 225, 255, 0.3)");
    ag.addColorStop(0.6, "rgba(150, 205, 245, 0.14)");
    ag.addColorStop(1, "rgba(130, 190, 235, 0.05)");
    g.fillStyle = ag;
    drawSightPoly(g, sc, scale, "rgba(170, 220, 255, 0.26)");
  }

  // 2. Architectural map floorplan (exact native drawPlan PNG)
  var plan = getPlanImage(rm);
  if (plan) {
    g.imageSmoothingEnabled = true;
    g.drawImage(plan, 0, 0, rm.w, rm.h);
  } else {
    var fb = getFallbackTiles(rm);
    if (fb) {
      g.imageSmoothingEnabled = false;
      g.drawImage(fb, 0, 0, rm.w, rm.h);
    }
  }

  // 3. Storm ring & dashed next safe zone (std_storm)
  if (stormZone && stormZone.active) {
    if (stormZone.radius > 0) {
      g.beginPath();
      g.arc(stormZone.x, stormZone.y, stormZone.radius, 0, Math.PI * 2);
      g.strokeStyle = "rgba(110, 200, 255, 0.9)";
      g.lineWidth = 2 / scale;
      g.stroke();
    }
    if (stormZone.targetRadius > 0) {
      g.save();
      g.setLineDash([4 / scale, 4 / scale]);
      g.beginPath();
      g.arc(stormZone.targetX, stormZone.targetY, stormZone.targetRadius, 0, Math.PI * 2);
      g.strokeStyle = "rgba(255, 244, 214, 0.72)";
      g.lineWidth = 1.4 / scale;
      g.stroke();
      g.restore();
    }
  }

  // 4. Scripted objective markers (bomb sites, flags, beacons, vaults, HQs)
  var objs = objectives || [];
  for (var oi = 0; oi < objs.length; oi++) {
    var ob = objs[oi];
    g.save();
    g.fillStyle = ob.color || "#f3b63a";
    g.strokeStyle = "#0e0c0a";
    g.lineWidth = 1.4 / scale;
    if (ob.shape === "pad" || ob.shape === "beacon") {
      g.beginPath();
      g.arc(ob.x, ob.y, 4.4 / scale, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    } else {
      var os = 4.6 / scale;
      g.beginPath();
      g.moveTo(ob.x, ob.y - os);
      g.lineTo(ob.x + os, ob.y);
      g.lineTo(ob.x, ob.y + os);
      g.lineTo(ob.x - os, ob.y);
      g.closePath();
      g.fill();
      g.stroke();
    }
    g.restore();
  }

  // 5. Sound ripple rings
  var spings = radar.soundPings || [];
  for (var pi = 0; pi < spings.length; pi++) {
    var sp = spings[pi];
    var t = sp.progress || 0;
    var sr = (sp.kind === "blast" ? 3.2 : sp.kind === "shot" ? 2 : 1) * (0.3 + t) + 0.4;
    g.beginPath();
    g.arc(sp.x, sp.y, sr, 0, Math.PI * 2);
    g.lineWidth = (sp.kind === "step" ? 1 : 1.6) / scale;
    if (sp.fake) g.setLineDash([2.4 / scale, 1.8 / scale]);
    g.strokeStyle = sp.fake ? "rgba(150,220,255," + (0.9 * (1 - t)).toFixed(3) + ")" : "rgba(255,236,205," + (0.85 * (1 - t)).toFixed(3) + ")";
    g.stroke();
    if (sp.fake) g.setLineDash([]);
  }

  // 6. Ghosts, friends, enemies & team pings
  var ghosts = radar.ghosts || [];
  for (var gi = 0; gi < ghosts.length; gi++) {
    var gh = ghosts[gi];
    var ga = Math.max(0, Math.min(1, gh.fade));
    var gr = (4.2 + 2.6 * (1 - ga)) / scale;
    g.save();
    g.globalAlpha = 0.9 * ga;
    g.strokeStyle = gh.color || "#ff7556";
    g.lineWidth = 1.4 / scale;
    g.setLineDash([2.6 / scale, 2 / scale]);
    g.beginPath();
    g.arc(gh.x, gh.y, gr, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 0.6 * ga;
    g.fillStyle = gh.color || "#ff7556";
    g.beginPath();
    g.arc(gh.x, gh.y, 1.3 / scale, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  var drawBlip = function(b, enemy) {
    var col = b.color || "#d8ccb8";
    var r = (enemy ? 3.4 : 3) / scale;
    if (b.alive === false) {
      g.strokeStyle = col;
      g.lineWidth = 1.4 / scale;
      g.beginPath();
      g.moveTo(b.x - r, b.y - r); g.lineTo(b.x + r, b.y + r);
      g.moveTo(b.x + r, b.y - r); g.lineTo(b.x - r, b.y + r);
      g.stroke();
      return;
    }
    g.fillStyle = col;
    g.beginPath();
    g.arc(b.x, b.y, r, 0, Math.PI * 2);
    g.fill();
    if (enemy) { g.strokeStyle = "#ffe1c4"; g.lineWidth = 1 / scale; g.stroke(); }
    if (typeof b.aim === "number") {
      g.strokeStyle = col;
      g.lineWidth = 1.2 / scale;
      g.beginPath();
      g.moveTo(b.x + Math.cos(b.aim) * r, b.y + Math.sin(b.aim) * r);
      g.lineTo(b.x + Math.cos(b.aim) * r * 2.6, b.y + Math.sin(b.aim) * r * 2.6);
      g.stroke();
    }
  };
  var friends = radar.friends || [];
  for (var fi = 0; fi < friends.length; fi++) drawBlip(friends[fi], false);
  var enemies = radar.enemies || [];
  for (var ei = 0; ei < enemies.length; ei++) drawBlip(enemies[ei], true);

  var pings = radar.pings || [];
  for (var ti = 0; ti < pings.length; ti++) {
    var tp = pings[ti];
    g.save();
    g.globalAlpha = Math.max(0.15, tp.fade);
    g.strokeStyle = tp.color || "#f3b63a";
    g.lineWidth = 1.5 / scale;
    g.beginPath();
    g.arc(tp.x, tp.y, (3.2 + (1 - tp.fade) * 6) / scale, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }
  g.restore();

  // 7. Compass bezel ticks (every 15 deg, skipping north)
  var k = n / 168;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.lineWidth = Math.max(1, k);
  for (var bi = 0; bi < 24; bi++) {
    if (bi === 18) continue;
    var a = (bi / 24) * Math.PI * 2;
    var major = bi % 6 === 0;
    var r0 = half - (major ? 7 : 3.5) * k;
    var r1 = half - 1.5 * k;
    g.strokeStyle = major ? "rgba(255, 196, 120, 0.7)" : "rgba(255, 214, 160, 0.28)";
    g.beginPath();
    g.moveTo(half + Math.cos(a) * r0, half + Math.sin(a) * r0);
    g.lineTo(half + Math.cos(a) * r1, half + Math.sin(a) * r1);
    g.stroke();
  }

  // 8. Local player glowing golden chevron
  g.save();
  g.translate(half + (radar.playerX - vx) * scale, half + (radar.playerY - vy) * scale);
  g.rotate(radar.playerAim || 0);
  g.beginPath();
  g.moveTo(7 * k, 0);
  g.lineTo(-4.5 * k, 4.6 * k);
  g.lineTo(-2.2 * k, 0);
  g.lineTo(-4.5 * k, -4.6 * k);
  g.closePath();
  g.fillStyle = "#ffdcaa";
  g.shadowColor = "rgba(255, 179, 92, 0.9)";
  g.shadowBlur = 8 * k;
  g.fill();
  g.restore();

  // 9. Flashbang glare washout
  var gl = Math.max(0, Math.min(1, radar.glare || 0));
  if (gl > 0.01) {
    g.save();
    g.beginPath();
    g.arc(half, half, half - 1, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = radar.darkGlare ? "rgba(10,8,6," + (gl * 0.92).toFixed(3) + ")" : "rgba(255,252,244," + (gl * 0.94).toFixed(3) + ")";
    g.fillRect(0, 0, n, n);
    g.restore();
  }
};
})();
`;
