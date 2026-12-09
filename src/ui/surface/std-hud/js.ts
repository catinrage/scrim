/**
 * Scrim Standard Tactical HUD — Runtime Script (`ui/hud.js`).
 *
 * Uses ONLY the public sandboxed `window.ScrimUI` API (zero native DOM privileges).
 */
export const STD_HUD_JS = `(function() {
"use strict";

var $ = function(id) { return document.getElementById(id); };
var root = $("std-hud");
var radarCanvas = $("radar-canvas");
var radarCtx = radarCanvas ? radarCanvas.getContext("2d") : null;
var mapBuffer = null;
var mapBuiltKey = "";
var stormZone = null;
var shopState = null;
var shopInteractive = false;

var esc = function(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
};

var fmtClock = function(sec) {
  if (sec == null || !isFinite(sec)) return "∞";
  var s = Math.max(0, Math.ceil(sec));
  var m = Math.floor(s / 60);
  var r = s % 60;
  return m + ":" + (r < 10 ? "0" : "") + r;
};

var fmtHint = function(text) {
  return esc(text).replace(/\\[([^\\]]+)\\]/g, "<kbd>$1</kbd>");
};

function buildMapBuffer(rm) {
  if (!rm || !rm.cols || !rm.rows || !rm.tiles) return null;
  var key = rm.w + "x" + rm.h + ":" + rm.cols + "x" + rm.rows;
  if (mapBuffer && mapBuiltKey === key) return mapBuffer;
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
    if (ch === 50) { // '2' tall wall
      d[p] = 178; d[p + 1] = 152; d[p + 2] = 114; d[p + 3] = 220;
    } else if (ch === 49) { // '1' low cover
      d[p] = 116; d[p + 1] = 100; d[p + 2] = 78; d[p + 3] = 175;
    } else if (ch === 51) { // '3' water
      d[p] = 36; d[p + 1] = 74; d[p + 2] = 104; d[p + 3] = 190;
    } else { // '0' open floor
      d[p] = 24; d[p + 1] = 22; d[p + 2] = 19; d[p + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  mapBuffer = c;
  mapBuiltKey = key;
  return c;
}

function drawRadar(radar, rm, objectives) {
  if (!radarCtx || !radarCanvas) return;
  var cw = radarCanvas.width;
  var ch = radarCanvas.height;
  radarCtx.clearRect(0, 0, cw, ch);
  radarCtx.fillStyle = "#12100e";
  radarCtx.fillRect(0, 0, cw, ch);
  if (!rm || !rm.w || !rm.h) return;

  var span = Math.max(12, radar.zoom || 26);
  var scale = cw / span;
  var cx = cw * 0.5;
  var cy = ch * 0.5;
  var px = radar.playerX;
  var py = radar.playerY;

  var toX = function(wx) { return cx + (wx - px) * scale; };
  var toY = function(wy) { return cy + (wy - py) * scale; };

  var buf = buildMapBuffer(rm);
  if (buf) {
    radarCtx.imageSmoothingEnabled = false;
    radarCtx.drawImage(buf, toX(0), toY(0), rm.w * scale, rm.h * scale);
  }

  // Shrinking storm safe zone rings (std:storm SyncTable)
  if (stormZone && stormZone.active && stormZone.radius > 0) {
    radarCtx.save();
    if (stormZone.targetRadius >= 0 && stormZone.targetRadius < stormZone.radius) {
      radarCtx.strokeStyle = "rgba(255, 255, 255, 0.55)";
      radarCtx.lineWidth = 1.2;
      radarCtx.setLineDash([4, 3]);
      radarCtx.beginPath();
      radarCtx.arc(toX(stormZone.targetX), toY(stormZone.targetY), Math.max(2, stormZone.targetRadius * scale), 0, Math.PI * 2);
      radarCtx.stroke();
      radarCtx.setLineDash([]);
    }
    radarCtx.strokeStyle = stormZone.shrinking ? "#ff6854" : "#3ec8ff";
    radarCtx.lineWidth = 2;
    radarCtx.beginPath();
    radarCtx.arc(toX(stormZone.x), toY(stormZone.y), Math.max(2, stormZone.radius * scale), 0, Math.PI * 2);
    radarCtx.stroke();
    radarCtx.restore();
  }

  // Subtle range ring
  radarCtx.strokeStyle = "rgba(238, 228, 210, 0.10)";
  radarCtx.lineWidth = 1;
  radarCtx.beginPath();
  radarCtx.arc(cx, cy, cw * 0.34, 0, Math.PI * 2);
  radarCtx.stroke();

  // Player sight cone
  var aim = radar.playerAim || 0;
  radarCtx.fillStyle = "rgba(243, 182, 58, 0.12)";
  radarCtx.beginPath();
  radarCtx.moveTo(cx, cy);
  radarCtx.arc(cx, cy, cw * 0.42, aim - 0.62, aim + 0.62);
  radarCtx.closePath();
  radarCtx.fill();

  // Team pings
  var pings = radar.pings || [];
  for (var i = 0; i < pings.length; i++) {
    var pg = pings[i];
    var rx = toX(pg.x), ry = toY(pg.y);
    radarCtx.strokeStyle = pg.color || "#f3b63a";
    radarCtx.globalAlpha = Math.max(0.15, pg.fade || 0.5);
    radarCtx.lineWidth = 2;
    radarCtx.beginPath();
    radarCtx.arc(rx, ry, 7, 0, Math.PI * 2);
    radarCtx.stroke();
  }
  radarCtx.globalAlpha = 1;

  // Last-seen enemy ghosts
  var ghosts = radar.ghosts || [];
  for (var g = 0; g < ghosts.length; g++) {
    var gh = ghosts[g];
    radarCtx.globalAlpha = Math.max(0.1, (gh.fade || 0.5) * 0.7);
    radarCtx.fillStyle = gh.color || "#e85c4a";
    radarCtx.beginPath();
    radarCtx.arc(toX(gh.x), toY(gh.y), 3.2, 0, Math.PI * 2);
    radarCtx.fill();
  }
  radarCtx.globalAlpha = 1;

  // Teammates
  var friends = radar.friends || [];
  for (var f = 0; f < friends.length; f++) {
    var fr = friends[f];
    radarCtx.fillStyle = fr.color || "#7ac78c";
    radarCtx.beginPath();
    radarCtx.arc(toX(fr.x), toY(fr.y), 3.6, 0, Math.PI * 2);
    radarCtx.fill();
  }

  // Visible enemies
  var enemies = radar.enemies || [];
  for (var e = 0; e < enemies.length; e++) {
    var en = enemies[e];
    radarCtx.fillStyle = en.color || "#ff5a4f";
    radarCtx.beginPath();
    radarCtx.arc(toX(en.x), toY(en.y), 4.0, 0, Math.PI * 2);
    radarCtx.fill();
  }

  // Generic scriptable objective markers (flags, beacons, pads, relics; clamped to radar edge)
  var objs = objectives || [];
  for (var oi = 0; oi < objs.length; oi++) {
    var ob = objs[oi];
    var ox = toX(ob.x), oy = toY(ob.y);
    var pad = 8;
    if (ox < pad || ox > cw - pad || oy < pad || oy > ch - pad) {
      var ang = Math.atan2(oy - cy, ox - cx);
      var edge = Math.min(cw, ch) * 0.5 - pad;
      ox = cx + Math.cos(ang) * edge;
      oy = cy + Math.sin(ang) * edge;
    }
    radarCtx.save();
    radarCtx.translate(ox, oy);
    radarCtx.fillStyle = ob.color || "#f3b63a";
    radarCtx.strokeStyle = "#0e0c0a";
    radarCtx.lineWidth = 1.5;
    if (ob.shape === "pad" || ob.shape === "beacon") {
      radarCtx.beginPath();
      radarCtx.arc(0, 0, 5.2, 0, Math.PI * 2);
      radarCtx.fill();
      radarCtx.stroke();
    } else {
      radarCtx.beginPath();
      radarCtx.moveTo(0, -6);
      radarCtx.lineTo(5.5, 0);
      radarCtx.lineTo(0, 6);
      radarCtx.lineTo(-5.5, 0);
      radarCtx.closePath();
      radarCtx.fill();
      radarCtx.stroke();
    }
    radarCtx.restore();
  }

  // Local player triangle at center
  radarCtx.save();
  radarCtx.translate(cx, cy);
  radarCtx.rotate(aim);
  radarCtx.fillStyle = "#f3b63a";
  radarCtx.beginPath();
  radarCtx.moveTo(6.5, 0);
  radarCtx.lineTo(-4.5, -4);
  radarCtx.lineTo(-2.5, 0);
  radarCtx.lineTo(-4.5, 4);
  radarCtx.closePath();
  radarCtx.fill();
  radarCtx.restore();
}

var lastFeedKey = "";
var lastSlotsKey = "";
var lastKeysKey = "";
var lastChipsKey = "";
var lastObjKey = "";
var lastSbKey = "";

function render(hud, _self, match, roster) {
  if (!hud) return;
  var cfg = hud.config || { mode: "default", hide: [] };
  if (cfg.mode === "none") {
    root.hidden = true;
    return;
  }
  root.hidden = false;
  var overlayOnly = Boolean(cfg.overlayOnly);
  root.classList.toggle("is-overlay-only", overlayOnly);

  var hiddenSet = Object.create(null);
  var hideList = cfg.hide || [];
  for (var i = 0; i < hideList.length; i++) hiddenSet[hideList[i]] = true;
  var secHidden = function(name) { return Boolean(hiddenSet[name]); };

  // When Scrim's full native Standard HUD is active (overlayOnly), render ONLY scripted overlay
  // extras (objective chips under the native mode-bar, $money + [B] BUY badge, and Armory Buy Menu).
  if (overlayOnly) {
    var hideIds = ["sec-radar", "sec-killfeed", "sec-arms", "sec-channel", "sec-hint", "sec-respawn", "sec-banner", "sec-scoreboard", "sec-keys"];
    for (var hi = 0; hi < hideIds.length; hi++) {
      var hel = $(hideIds[hi]);
      if (hel) hel.hidden = true;
    }
    var sm = $("sec-matchbar");
    if (sm) sm.hidden = secHidden("matchbar");
    var sv = $("sec-vitals");
    if (sv) sv.hidden = secHidden("vitals");
    var objsOnly = hud.objectives || [];
    var oOnlyKey = JSON.stringify(objsOnly);
    if (oOnlyKey !== lastObjKey) {
      lastObjKey = oOnlyKey;
      var oOnlyHtml = "";
      for (var oi = 0; oi < objsOnly.length; oi++) {
        var ob = objsOnly[oi];
        if (!ob.label) continue;
        oOnlyHtml += '<span class="obj-chip" style="--obj-col:' + esc(ob.color || "#f3b63a") + '">' +
          '<i class="obj-dot"></i><span>' + esc(ob.label) + "</span>" +
          (ob.state ? '<span class="obj-state">' + esc(ob.state) + "</span>" : "") + "</span>";
      }
      var objWrap = $("objective-chips");
      if (objWrap) objWrap.innerHTML = oOnlyHtml;
    }
    return;
  }

  root.classList.toggle("is-dead", !hud.alive);
  root.classList.toggle("is-spectating", Boolean(hud.spectating));

  // ---- Radar ----
  var secRadar = $("sec-radar");
  var showRadar = !secHidden("radar") && Boolean(hud.radar && hud.radar.enabled);
  secRadar.hidden = !showRadar;
  if (showRadar) {
    drawRadar(hud.radar, window.ScrimUI.radarMap(), hud.objectives);
    $("radar-zoom").textContent = Math.round(hud.radar.zoom || 26) + "M";
    $("radar-glare").style.opacity = String(Math.max(0, Math.min(1, hud.radar.glare || 0)));
  }

  // ---- Match Bar ----
  var secMatch = $("sec-matchbar");
  secMatch.hidden = secHidden("matchbar");
  if (!secMatch.hidden) {
    var hasBar = Boolean(hud.matchTitle && (hud.teams.length > 0 || hud.timeLeft !== null || hud.round > 0));
    var isBareSandbox = match && match.mode === "sandbox" && !hud.matchGoal && hud.timeLeft === null;
    $("match-bar").hidden = !hasBar || isBareSandbox;
    if (!$("match-bar").hidden) {
      $("match-title").textContent = hud.round > 0 ? hud.matchTitle + " · R" + hud.round : hud.matchTitle;
      $("match-goal").textContent = hud.matchGoal || "";
      var scoresHtml = "";
      if (hud.ffa && Array.isArray(roster)) {
        var top = roster.slice().sort(function(a, b) { return b.kills - a.kills; }).slice(0, 3);
        for (var ti = 0; ti < top.length; ti++) {
          var r = top[ti];
          var mine = _self && _self.id === r.id;
          scoresHtml += '<div class="score-pill' + (mine ? " is-mine" : "") + (ti === 0 ? " is-lead" : "") + '"><span class="score-name">' + esc(r.name) + '</span><span class="score-num">' + r.kills + "</span></div>";
        }
      } else {
        for (var si = 0; si < hud.teams.length; si++) {
          var t = hud.teams[si];
          scoresHtml += '<div class="score-pill' + (t.mine ? " is-mine" : "") + (t.lead ? " is-lead" : "") + '" style="--team:' + esc(t.color) + '"><span class="score-name">' + esc(t.name) + '</span><span class="score-num">' + t.score + "</span></div>";
        }
      }
      $("match-scores").innerHTML = scoresHtml;
      var clk = $("match-clock");
      if (hud.timeLeft !== null) {
        clk.hidden = false;
        clk.textContent = fmtClock(hud.timeLeft);
        clk.classList.toggle("is-urgent", Boolean(hud.urgent));
      } else {
        clk.hidden = true;
      }
    }
    var objs = hud.objectives || [];
    var objHtml = "";
    for (var oi = 0; oi < objs.length; oi++) {
      var o = objs[oi];
      if (!o.label) continue;
      var stTxt = o.state ? ' <span class="obj-state">' + esc(o.state) + "</span>" : "";
      objHtml += '<span class="obj-chip" style="--obj-col:' + esc(o.color || "#f3b63a") + '"><i class="obj-dot"></i>' + esc(o.label) + stTxt + "</span>";
    }
    if (objHtml !== lastObjKey) {
      lastObjKey = objHtml;
      var objEl = $("objective-chips");
      if (objEl) objEl.innerHTML = objHtml;
    }
    var chips = hud.statusChips || [];
    var chipsKey = chips.join("|");
    if (chipsKey !== lastChipsKey) {
      lastChipsKey = chipsKey;
      $("status-chips").innerHTML = chips.map(function(c) { return '<span class="rule-chip">' + esc(c) + "</span>"; }).join("");
    }
  }

  // ---- Killfeed ----
  var secFeed = $("sec-killfeed");
  secFeed.hidden = secHidden("killfeed");
  if (!secFeed.hidden) {
    var feed = hud.feed || [];
    var fKey = JSON.stringify(feed);
    if (fKey !== lastFeedKey) {
      lastFeedKey = fKey;
      var fHtml = "";
      for (var fi = 0; fi < feed.length; fi++) {
        var it = feed[fi];
        if (it.said !== null) {
          fHtml += '<div class="feed-row"><span class="feed-said">' + esc(it.said) + "</span></div>";
        } else {
          var kStyle = it.killerColor ? ' style="color:' + esc(it.killerColor) + '"' : "";
          var vStyle = it.victimColor ? ' style="color:' + esc(it.victimColor) + '"' : "";
          var assist = it.assister ? ' <span class="feed-src">+ ' + esc(it.assister) + "</span>" : "";
          fHtml += '<div class="feed-row' + (it.local ? " is-local" : "") + '">' +
            (it.killer ? '<span class="feed-who"' + kStyle + ">" + esc(it.killer) + "</span>" + assist : "") +
            '<span class="feed-src">' + esc(it.note || it.source || "•") + "</span>" +
            '<span class="feed-who"' + vStyle + ">" + esc(it.victim) + "</span></div>";
        }
      }
      secFeed.innerHTML = fHtml;
    }
  }

  // ---- Vitals ----
  var secVitals = $("sec-vitals");
  secVitals.hidden = secHidden("vitals");
  if (!secVitals.hidden) {
    var low = hud.alive && hud.hp <= 30;
    $("hp-val").textContent = String(Math.max(0, Math.round(hud.hp)));
    $("armour-val").textContent = String(Math.max(0, Math.round(hud.armour)));
    $("hp-wrap").classList.toggle("is-low", low);
    $("hp-wrap").classList.toggle("is-mending", Boolean(hud.mending));
    $("armour-wrap").classList.toggle("is-empty", hud.armour <= 0);
    $("hp-bar").style.width = Math.round(Math.max(0, Math.min(1, hud.hpFill)) * 100) + "%";
    $("hp-bar").parentElement.classList.toggle("is-low", low);
    $("hp-bar").parentElement.classList.toggle("is-mending", Boolean(hud.mending));
    $("armour-bar").style.width = Math.round(Math.max(0, Math.min(1, hud.armourFill)) * 100) + "%";
    $("stance-wrap").classList.toggle("is-down", (hud.crouch || 0) >= 0.5);
    var keys = window.ScrimUI.keys();
    $("stance-key").textContent = keys.C || "C";

    var stHtml = "";
    var statuses = hud.statuses || [];
    for (var stI = 0; stI < statuses.length; stI++) {
      var st = statuses[stI];
      stHtml += '<span class="status-badge" style="--st-color:' + esc(st.color) + '">' + esc(st.label) + (st.stacks > 1 ? " ×" + st.stacks : "") + "</span>";
    }
    $("status-row").innerHTML = stHtml;

    var hullBox = $("hull-box");
    if (hud.hull) {
      hullBox.hidden = false;
      $("hull-name").textContent = hud.hull.name;
      $("hull-seat").textContent = hud.hull.seat;
      var pct = Math.round(Math.max(0, Math.min(1, hud.hull.hull)) * 100);
      $("hull-fill").style.width = pct + "%";
      $("hull-fill").parentElement.classList.toggle("is-burning", hud.hull.state === "burning");
      $("hull-pct").textContent = pct + "%";
    } else {
      hullBox.hidden = true;
    }
  }

  // ---- Arms ----
  var secArms = $("sec-arms");
  secArms.hidden = secHidden("arms");
  if (!secArms.hidden) {
    var ammoRow = $("ammo-row");
    ammoRow.classList.toggle("is-none", !hud.hasAmmo);
    ammoRow.setAttribute("data-state", hud.ammoState || "none");
    $("ammo-mag").textContent = hud.magText || "—";
    $("ammo-reserve").textContent = hud.reserveText || "";
    $("weapon-name").textContent = hud.weaponName || "—";
    var modeEl = $("weapon-mode");
    modeEl.hidden = !hud.weaponMode;
    modeEl.textContent = hud.weaponMode || "";

    var relBar = $("reload-bar");
    relBar.hidden = !(hud.reload >= 0);
    if (!relBar.hidden) $("reload-fill").style.width = Math.round(hud.reload * 100) + "%";

    var heatBar = $("heat-bar");
    heatBar.hidden = !(hud.heat >= 0);
    if (!heatBar.hidden) {
      heatBar.classList.toggle("is-hot", Boolean(hud.overheated));
      $("heat-fill").style.width = Math.round(hud.heat * 100) + "%";
    }

    var wornHtml = "";
    var worn = hud.worn || [];
    for (var wi = 0; wi < worn.length; wi++) {
      var w = worn[wi];
      wornHtml += '<span class="worn-chip' + (w.on ? " is-on" : "") + '"><kbd>' + esc(w.key) + "</kbd>" + esc(w.label) + "</span>";
    }
    $("worn-row").innerHTML = wornHtml;

    var slots = hud.slots || [];
    var sKey = JSON.stringify(slots);
    if (sKey !== lastSlotsKey) {
      lastSlotsKey = sKey;
      var sHtml = "";
      for (var sl = 0; sl < slots.length; sl++) {
        var tile = slots[sl];
        sHtml += '<div class="slot-tile' + (tile.owned ? " is-owned" : "") + (tile.selected ? " is-selected" : "") + '">' +
          "<kbd>" + esc(tile.key) + "</kbd>" +
          (tile.selected && tile.label ? '<span class="slot-name">' + esc(tile.label) + "</span>" : "") +
          "</div>";
      }
      $("slots-row").innerHTML = sHtml;
    }
  }

  // ---- Channel, Hint, Respawn, Banner ----
  var secCh = $("sec-channel");
  if (!secHidden("channel") && hud.channel) {
    secCh.hidden = false;
    $("channel-label").textContent = hud.channel.label;
    $("channel-ring").setAttribute("stroke-dashoffset", String((169.65 * (1 - hud.channel.progress)).toFixed(2)));
  } else {
    secCh.hidden = true;
  }

  var secHint = $("sec-hint");
  if (!secHidden("hint") && hud.hint && hud.alive) {
    secHint.hidden = false;
    secHint.innerHTML = fmtHint(hud.hint);
  } else {
    secHint.hidden = true;
  }

  var secRespawn = $("sec-respawn");
  if (!secHidden("respawn") && hud.respawn && !hud.banner) {
    secRespawn.hidden = false;
    $("respawn-count").textContent = hud.respawn.seconds.toFixed(1);
    $("respawn-ring").setAttribute("stroke-dashoffset", String((282.74 * (1 - hud.respawn.progress)).toFixed(2)));
    $("respawn-skip").classList.toggle("is-ready", Boolean(hud.respawn.canSkip));
    var kEl = $("respawn-killer");
    kEl.innerHTML = hud.respawn.killerName
      ? 'By <strong style="color:' + esc(hud.respawn.killerColor || "#eee4d2") + '">' + esc(hud.respawn.killerName) + "</strong>" +
        (hud.respawn.killerSource ? " · " + esc(hud.respawn.killerSource) : "")
      : "";
  } else {
    secRespawn.hidden = true;
  }

  var secBanner = $("sec-banner");
  if (!secHidden("banner") && hud.banner) {
    secBanner.hidden = false;
    secBanner.style.setProperty("--banner-color", hud.banner.color || "#f3b63a");
    $("banner-eyebrow").textContent = hud.banner.eyebrow || "";
    $("banner-title").textContent = hud.banner.title || "";
    $("banner-detail").textContent = hud.banner.detail || "";
    var nextEl = $("banner-next");
    if (hud.banner.next !== null && hud.banner.next !== undefined) {
      nextEl.hidden = false;
      nextEl.textContent = "Next match in " + Math.ceil(hud.banner.next) + "s";
    } else {
      nextEl.hidden = true;
    }
  } else {
    secBanner.hidden = true;
  }

  // ---- Scoreboard (Tab) ----
  var secSb = $("sec-scoreboard");
  var showSb = !secHidden("scoreboard") && Boolean(hud.scoreboardOpen);
  secSb.hidden = !showSb;
  if (showSb && Array.isArray(roster)) {
    var sbKey = hud.matchTitle + "|" + JSON.stringify(roster) + "|" + JSON.stringify(hud.teams);
    if (sbKey !== lastSbKey) {
      lastSbKey = sbKey;
      $("sb-title").textContent = hud.matchTitle || "Scoreboard";
      $("sb-map").textContent = match ? match.map : "";
      var bodyHtml = "";
      var groups = hud.ffa
        ? [{ name: "Free-For-All", color: "#f3b63a", score: null, rows: roster.slice().sort(function(a, b) { return b.kills - a.kills || a.deaths - b.deaths; }) }]
        : hud.teams.map(function(t) {
            return {
              name: t.name,
              color: t.color,
              score: t.score,
              rows: roster.filter(function(r) { return r.team === t.index; }).sort(function(a, b) { return b.kills - a.kills || a.deaths - b.deaths; }),
            };
          });
      for (var gi = 0; gi < groups.length; gi++) {
        var grp = groups[gi];
        bodyHtml += '<div class="sb-group"><div class="sb-group-head" style="--team:' + esc(grp.color) + '"><span>' + esc(grp.name) + "</span>" +
          (grp.score !== null ? "<span>" + grp.score + "</span>" : "") + "</div>" +
          '<table class="sb-table"><thead><tr><th>Player</th><th class="num">K</th><th class="num">A</th><th class="num">D</th><th class="num">Ping</th></tr></thead><tbody>';
        for (var ri = 0; ri < grp.rows.length; ri++) {
          var p = grp.rows[ri];
          var isMe = _self && _self.id === p.id;
          bodyHtml += '<tr class="' + (isMe ? "is-me " : "") + (!p.alive ? "is-dead" : "") + '"><td>' + esc(p.name) + '</td><td class="num">' + p.kills + '</td><td class="num">' + p.assists + '</td><td class="num">' + p.deaths + '</td><td class="num">' + (p.ping != null ? p.ping : "—") + "</td></tr>";
        }
        bodyHtml += "</tbody></table></div>";
      }
      $("sb-body").innerHTML = bodyHtml;
    }
  }

  // ---- Keys Bar ----
  var secKeys = $("sec-keys");
  secKeys.hidden = secHidden("keys");
  if (!secKeys.hidden) {
    secKeys.classList.toggle("is-faded", Boolean(hud.keysFade));
    var kMap = window.ScrimUI.keys();
    var kKey = JSON.stringify(kMap) + "|" + hud.sandboxKey + "|" + hud.briefKey;
    if (kKey !== lastKeysKey) {
      lastKeysKey = kKey;
      var parts = [
        '<span class="key-hint"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move</span>',
        '<span class="key-hint"><kbd>' + esc(kMap.C || "C") + "</kbd> crouch</span>",
        '<span class="key-hint"><kbd>' + esc(kMap.R || "R") + "</kbd> reload</span>",
        '<span class="key-hint"><kbd>' + esc(kMap.Tab || "Tab") + "</kbd> score</span>",
        '<span class="key-hint"><kbd>' + esc(kMap.Z || "Z") + "</kbd> ping</span>",
      ];
      if (hud.sandboxKey) parts.push('<span class="key-hint"><kbd>F1</kbd> sandbox</span>');
      if (hud.briefKey) parts.push('<span class="key-hint"><kbd>F2</kbd> guide</span>');
      parts.push('<span class="key-hint"><kbd>Esc</kbd> menu</span>');
      secKeys.innerHTML = parts.join("");
    }
  }
}

function renderShop() {
  var moneyRow = $("money-row");
  var secShop = $("sec-shop");
  if (!shopState) {
    if (moneyRow) moneyRow.hidden = true;
    if (secShop) secShop.hidden = true;
    if (shopInteractive) {
      shopInteractive = false;
      window.ScrimUI.setInteractive(false);
    }
    return;
  }
  if (moneyRow) {
    moneyRow.hidden = false;
    $("money-val").textContent = "$" + String(shopState.money || 0);
    $("money-hint").hidden = !shopState.canBuy;
  }
  var wantOpen = Boolean(shopState.open);
  if (secShop) secShop.hidden = !wantOpen;
  if (wantOpen !== shopInteractive) {
    shopInteractive = wantOpen;
    window.ScrimUI.setInteractive(wantOpen);
  }
  if (!wantOpen || !secShop) return;
  $("shop-money").textContent = "$" + String(shopState.money || 0);
  var groups = Object.create(null);
  var order = [];
  var offers = Array.isArray(shopState.offers) ? shopState.offers : [];
  for (var i = 0; i < offers.length; i++) {
    var o = offers[i];
    var cat = o.category || "Items";
    if (!groups[cat]) { groups[cat] = []; order.push(cat); }
    groups[cat].push(o);
  }
  var html = "";
  for (var gi = 0; gi < order.length; gi++) {
    var cname = order[gi];
    var list = groups[cname];
    html += '<div><div class="shop-cat-title">' + esc(cname) + '</div><div class="shop-grid">';
    for (var oi = 0; oi < list.length; oi++) {
      var it = list[oi];
      var dis = !shopState.canBuy || (shopState.money || 0) < (it.price || 0);
      html += '<button class="shop-item' + (it.owned ? " is-owned" : "") + '" type="button" data-interactive data-offer="' + esc(it.id) + '"' + (dis ? " disabled" : "") + '>'
        + '<span>' + esc(it.name) + '</span><span class="shop-price">' + (it.owned ? "OWNED" : "$" + it.price) + "</span></button>";
    }
    html += "</div></div>";
  }
  $("shop-body").innerHTML = html;
}

var shopCloseBtn = $("shop-close");
if (shopCloseBtn) {
  shopCloseBtn.addEventListener("click", function() {
    window.ScrimUI.send("std:shopClose", null);
  });
}
var shopBodyEl = $("shop-body");
if (shopBodyEl) {
  shopBodyEl.addEventListener("click", function(ev) {
    var target = ev.target && ev.target.closest ? ev.target.closest("[data-offer]") : null;
    if (!target || target.disabled) return;
    window.ScrimUI.send("std:buy", { id: target.getAttribute("data-offer") });
  });
}
window.addEventListener("keydown", function(ev) {
  if ((ev.key === "Escape" || ev.code === "Escape") && shopInteractive) {
    window.ScrimUI.send("std:shopClose", null);
  }
});

window.ScrimUI.tables.subscribe("std_storm", function(_t, data) {
  stormZone = data && data.zone ? data.zone : null;
});
window.ScrimUI.tables.subscribe("std_shop", function(_t, data) {
  shopState = data && data.state ? data.state : null;
  renderShop();
});

window.ScrimUI.onFrame(render);
})();
`;
