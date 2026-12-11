/**
 * Scrim Standard Tactical HUD — Runtime Script (`ui/hud.js`).
 *
 * Uses ONLY the public sandboxed `window.ScrimUI` API (zero native DOM privileges),
 * rendering Scrim's full-quality circular compass radar, Cinzel/Jost mode bar with alive pips,
 * SVG weapon silhouettes, animated sliding tile bar, vitals, killfeed, scoreboard, and Buy Menu.
 */
export const STD_HUD_JS = `(function() {
"use strict";

var $ = function(id) { return document.getElementById(id); };
var root = $("std-hud");
var radarCanvas = $("radar-canvas");
var stormZone = null;
var shopState = null;
var shopInteractive = false;
var fittedGlyphs = Object.create(null);

var esc = function(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

var HEX_COL = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
var RGB_COL = /^rgba?\\(\\s*(?:\\d{1,3}(?:\\.\\d+)?%?)\\s*(?:,\\s*|\\s+)(?:\\d{1,3}(?:\\.\\d+)?%?)\\s*(?:,\\s*|\\s+)(?:\\d{1,3}(?:\\.\\d+)?%?)(?:\\s*[,\\/]\\s*(?:0|1|0?\\.\\d+|\\d{1,3}%))?\\s*\\)$/i;
var HSL_COL = /^hsla?\\(\\s*(?:\\d{1,3}(?:\\.\\d+)?(?:deg|rad|turn)?)\\s*(?:,\\s*|\\s+)(?:\\d{1,3}(?:\\.\\d+)?%)\\s*(?:,\\s*|\\s+)(?:\\d{1,3}(?:\\.\\d+)?%)(?:\\s*[,\\/]\\s*(?:0|1|0?\\.\\d+|\\d{1,3}%))?\\s*\\)$/i;
var safeColor = function(raw, fallback) {
  if (typeof raw === "string") {
    var s = raw.trim();
    if (s.length > 0 && s.length <= 64) {
      if (HEX_COL.test(s) || RGB_COL.test(s) || HSL_COL.test(s)) return s;
      var low = s.toLowerCase();
      if (low === "transparent" || low === "currentcolor") return s;
    }
  }
  return fallback || "";
};

var fmtClock = function(sec) {
  if (sec == null || !isFinite(sec)) return "∞";
  var s = Math.max(0, Math.ceil(sec - 1e-9));
  var m = Math.floor(s / 60);
  var r = s % 60;
  return m + ":" + (r < 10 ? "0" : "") + r;
};

var fmtHint = function(text) {
  return esc(text).replace(/\\[([^\\]]+)\\]/g, "<kbd>$1</kbd>");
};

function fitTileGlyphs(container) {
  if (!container) return;
  var svgs = container.querySelectorAll("svg.tile-glyph");
  for (var i = 0; i < svgs.length; i++) {
    var svg = svgs[i];
    var kind = svg.parentElement ? svg.parentElement.getAttribute("data-kind") || "" : "";
    if (kind && fittedGlyphs[kind]) {
      svg.setAttribute("viewBox", fittedGlyphs[kind]);
      continue;
    }
    try {
      var b = svg.getBBox();
      if (b && b.width > 0 && b.height > 0) {
        var pad = Math.max(b.width, b.height) * 0.08;
        var vb = (b.x - pad).toFixed(2) + " " + (b.y - pad).toFixed(2) + " " + (b.width + pad * 2).toFixed(2) + " " + (b.height + pad * 2).toFixed(2);
        svg.setAttribute("viewBox", vb);
        if (kind) fittedGlyphs[kind] = vb;
      }
    } catch (_) {}
  }
}

function pipsMarkup(pips) {
  if (!pips || !pips.of) return "";
  var of = Math.max(0, Math.min(64, Math.floor(Number(pips.of) || 0)));
  var lit = Math.max(0, Math.min(of, Math.floor(Number(pips.lit) || 0)));
  if (of > 12) return '<span class="mode-pips mode-pips--count">' + lit + "/" + of + "</span>";
  var html = '<span class="mode-pips">';
  for (var i = 0; i < of; i++) html += '<i class="mode-pip' + (i < lit ? " is-lit" : "") + '"></i>';
  return html + "</span>";
}

function tileMarkup(t) {
  var cls = "mode-tile" + (t.mine ? " is-mine" : "") + (t.lead ? " is-lead" : "");
  var col = safeColor(t.color);
  var style = col ? ' style="--team:' + col + '"' : "";
  var name = '<span class="mode-tile-name">' + esc(t.name) + "</span>";
  var label = t.pips ? '<span class="mode-tile-side">' + name + pipsMarkup(t.pips) + "</span>" : name;
  return '<span class="' + cls + '"' + style + ">" + label + '<span class="mode-tile-score">' + esc(t.value) + "</span></span>";
}

var lastFeedKey = "";
var lastTileShape = "";
var lastKeysKey = "";
var lastChipsKey = "";
var lastObjKey = "";
var lastSbKey = "";
var lastWornKey = "";
var lastWeaponGlyph = "";
var lastScale = "";

function render(hud, _self, match, roster) {
  if (!hud) return;
  var cfg = hud.config || { mode: "default", hide: [] };
  if (cfg.mode === "none") {
    root.hidden = true;
    return;
  }
  root.hidden = false;
  if (typeof hud.hudScale === "number" && hud.hudScale > 0) {
    var scStr = String(hud.hudScale);
    if (scStr !== lastScale) {
      lastScale = scStr;
      document.documentElement.style.setProperty("--hud-scale", scStr);
    }
  }

  var hiddenSet = Object.create(null);
  var hideList = cfg.hide || [];
  for (var i = 0; i < hideList.length; i++) hiddenSet[hideList[i]] = true;
  var secHidden = function(name) { return Boolean(hiddenSet[name]); };

  root.classList.toggle("is-dead", !hud.alive);
  root.classList.toggle("is-bodiless", Boolean(hud.spectating));

  // ---- Radar ----
  var secRadar = $("sec-radar");
  var showRadar = !secHidden("radar") && Boolean(hud.radar && hud.radar.enabled);
  secRadar.hidden = !showRadar;
  if (showRadar) {
    var gl = Math.max(0, Math.min(1, hud.radar.glare || 0));
    secRadar.style.setProperty("--glare", gl.toFixed(3));
    secRadar.style.setProperty("--glare-glow", hud.radar.darkGlare ? "0" : gl.toFixed(3));
    if (typeof window.__drawStdRadar === "function") {
      window.__drawStdRadar(radarCanvas, hud.radar, window.ScrimUI.radarMap(), hud.objectives, stormZone);
    }
    $("radar-zoom").textContent = hud.radar.zoomLabel || (Math.round(hud.radar.zoom || 22) + " m");
  }

  // ---- Match Bar + Objective Chips + Status Chips ----
  var secMatch = $("sec-matchbar");
  var hasBar = !secHidden("matchbar") && Boolean(hud.matchTitle || hud.matchGoal || hud.timeLeft !== null);
  secMatch.hidden = !hasBar;
  if (hasBar) {
    $("match-title").textContent = hud.round > 0 ? hud.matchTitle + " · R" + hud.round : hud.matchTitle;
    var goalEl = $("match-goal");
    goalEl.hidden = !hud.matchGoal;
    goalEl.textContent = hud.matchGoal || "";

    var scoreHtml = "";
    if (hud.ffa && roster && roster.length > 0) {
      var sorted = roster.slice().sort(function(a, b) { return (b.kills - a.kills) || (a.deaths - b.deaths) || (a.id - b.id); });
      var meId = _self ? _self.id : -1;
      var boardHtml = '<ol class="mode-board">';
      for (var fi = 0; fi < Math.min(3, sorted.length); fi++) {
        var r = sorted[fi];
        var isMe = r.id === meId;
        boardHtml += '<li class="mode-place' + (isMe ? " is-mine" : "") + '">' +
          '<span class="mode-rank">' + (fi + 1) + "</span>" +
          '<span class="mode-place-name">' + esc(isMe ? "You" : r.name) + "</span>" +
          '<span class="mode-place-score">' + esc(r.kills) + "</span></li>";
      }
      boardHtml += "</ol>";
      if (hud.timeLeft !== null) {
        scoreHtml = '<span class="mode-clock' + (hud.urgent ? " is-urgent" : "") + '">' + esc(fmtClock(hud.timeLeft)) + "</span>" + boardHtml;
      } else {
        scoreHtml = boardHtml;
      }
    } else {
      var teams = hud.teams || [];
      var entries = [];
      for (var ti = 0; ti < teams.length; ti++) {
        var tm = teams[ti];
        entries.push({ name: tm.name, value: tm.score, color: tm.color, mine: tm.mine, lead: tm.lead, pips: tm.pips || null });
      }
      var half = Math.ceil(entries.length / 2);
      var clockHtml = hud.timeLeft === null
        ? '<span class="mode-clock mode-clock--none">·</span>'
        : '<span class="mode-clock' + (hud.urgent ? " is-urgent" : "") + '">' + esc(fmtClock(hud.timeLeft)) + "</span>";
      for (var s0 = 0; s0 < half; s0++) scoreHtml += tileMarkup(entries[s0]);
      scoreHtml += clockHtml;
      for (var s1 = half; s1 < entries.length; s1++) scoreHtml += tileMarkup(entries[s1]);
    }
    $("match-scores").innerHTML = scoreHtml;

    var objs = hud.objectives || [];
    var oKey = JSON.stringify(objs);
    if (oKey !== lastObjKey) {
      lastObjKey = oKey;
      var oHtml = "";
      for (var oi = 0; oi < objs.length; oi++) {
        var ob = objs[oi];
        if (!ob.label) continue;
        oHtml += '<span class="obj-chip" style="--obj-col:' + safeColor(ob.color, "#ffb35c") + '">' +
          '<i class="obj-dot"></i><span>' + esc(ob.label) + "</span>" +
          (ob.state ? '<span class="obj-state">' + esc(ob.state) + "</span>" : "") + "</span>";
      }
      $("objective-chips").innerHTML = oHtml;
    }
  }

  var chips = hud.statusChips || [];
  var stEl = $("status-chips");
  var cKey = chips.join("|");
  if (cKey !== lastChipsKey) {
    lastChipsKey = cKey;
    stEl.hidden = secHidden("status") || chips.length === 0;
    stEl.innerHTML = chips.map(function(c) { return '<span class="status-chip">' + esc(c) + "</span>"; }).join("");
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
      for (var ki = 0; ki < feed.length; ki++) {
        var it = feed[ki];
        if (it.said !== null) {
          fHtml += '<li class="feed-row feed-row--said"><span class="feed-said">' + esc(it.said) + "</span></li>";
        } else {
          var kCol = safeColor(it.killerColor);
          var vCol = safeColor(it.victimColor);
          var kStyle = kCol ? ' style="--team:' + kCol + '"' : "";
          var vStyle = vCol ? ' style="--team:' + vCol + '"' : "";
          var assist = it.assister ? ' <span class="feed-note">+ ' + esc(it.assister) + "</span>" : "";
          fHtml += '<li class="feed-row' + (it.local ? " is-local" : "") + '">' +
            (it.killer ? '<span class="feed-name"' + kStyle + ">" + esc(it.killer) + "</span>" + assist : "") +
            '<span class="feed-src">' + esc(it.note || it.source || "•") + "</span>" +
            '<span class="feed-name"' + vStyle + ">" + esc(it.victim) + "</span></li>";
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
    var hpFill = Math.max(0, Math.min(1, hud.hpFill));
    var armFill = Math.max(0, Math.min(1, hud.armourFill));
    $("hp-val").textContent = String(Math.max(0, Math.round(hud.hp)));
    $("armour-val").textContent = String(Math.max(0, Math.round(hud.armour)));
    $("hp-wrap").classList.toggle("is-low", low);
    $("hp-wrap").classList.toggle("is-mending", Boolean(hud.mending));
    $("armour-wrap").classList.toggle("is-empty", hud.armour <= 0);
    var hpBarBox = $("hp-bar").parentElement;
    hpBarBox.style.setProperty("--fill", String(hpFill));
    hpBarBox.classList.toggle("is-low", low);
    hpBarBox.classList.toggle("is-mending", Boolean(hud.mending));
    var armBarBox = $("armour-bar").parentElement;
    armBarBox.style.setProperty("--fill", String(armFill));
    armBarBox.classList.toggle("is-empty", hud.armour <= 0);
    var stWrap = $("stance-wrap");
    stWrap.style.setProperty("--crouch", String(hud.crouch || 0));
    stWrap.classList.toggle("is-down", (hud.crouch || 0) >= 0.5);
    var keys = window.ScrimUI.keys();
    $("stance-key").textContent = keys.C || "C";

    var stHtml = "";
    var statuses = hud.statuses || [];
    for (var sti = 0; sti < statuses.length; sti++) {
      var st = statuses[sti];
      stHtml += '<span class="status-badge" style="--st-color:' + safeColor(st.color, "#ffb35c") + '">' + esc(st.label) + (st.stacks > 1 ? " ×" + esc(st.stacks) : "") + "</span>";
    }
    $("status-row").innerHTML = stHtml;

    var hullBox = $("hull-box");
    if (hud.hull) {
      hullBox.hidden = false;
      $("hull-name").textContent = hud.hull.name;
      $("hull-seat").textContent = hud.hull.seat;
      var hFrac = Math.max(0, Math.min(1, hud.hull.hull));
      var pct = Math.round(hFrac * 100);
      var hullBar = $("hull-fill").parentElement;
      hullBar.style.setProperty("--fill", String(hFrac));
      hullBar.classList.toggle("is-burning", hud.hull.state === "burning");
      $("hull-pct").textContent = pct + "%";
    } else {
      hullBox.hidden = true;
    }
  }

  // ---- Arms & Sliding Tile Bar ----
  var secArms = $("sec-arms");
  secArms.hidden = secHidden("arms");
  if (!secArms.hidden) {
    var ammoRow = $("ammo-row");
    ammoRow.classList.toggle("is-none", !hud.hasAmmo);
    ammoRow.setAttribute("data-state", hud.ammoState || "none");
    $("ammo-mag").textContent = hud.magText || "—";
    $("ammo-reserve").textContent = hud.reserveText || "";
    $("weapon-name").textContent = hud.weaponName || "—";
    if (hud.weaponGlyph !== lastWeaponGlyph) {
      lastWeaponGlyph = hud.weaponGlyph || "";
      $("weapon-glyph").innerHTML = lastWeaponGlyph;
    }
    var modeEl = $("weapon-mode");
    modeEl.classList.toggle("is-on", Boolean(hud.weaponMode));
    modeEl.textContent = hud.weaponMode || "";

    var relBar = $("reload-bar");
    relBar.classList.toggle("is-on", hud.reload >= 0);
    if (hud.reload >= 0) relBar.style.setProperty("--fill", String(Math.max(0, Math.min(1, hud.reload))));

    var heatBar = $("heat-bar");
    var hasHeat = hud.heat >= 0;
    heatBar.classList.toggle("is-on", hasHeat);
    if (hasHeat) {
      heatBar.classList.toggle("is-hot", Boolean(hud.overheated));
      heatBar.style.setProperty("--fill", String(Math.max(0, Math.min(1, hud.heat))));
    }

    var worn = hud.worn || [];
    var wKey = JSON.stringify(worn);
    if (wKey !== lastWornKey) {
      lastWornKey = wKey;
      var wHtml = "";
      for (var wi = 0; wi < worn.length; wi++) {
        var w = worn[wi];
        var bat = w.battery !== null && w.battery !== undefined ? '<span class="worn-battery"></span>' : "";
        var bStyle = w.battery !== null && w.battery !== undefined ? ' style="--battery:' + Math.max(0, Math.min(1, w.battery)).toFixed(3) + '"' : "";
        wHtml += '<span class="worn' + (w.on ? " is-on" : "") + (w.flat ? " is-flat" : "") + '"' + bStyle + ">" +
          (w.iconSvg || "") + '<span class="worn-label">' + esc(w.label) + "</span><kbd>" + esc(w.key) + "</kbd>" + bat + "</span>";
      }
      $("worn-row").innerHTML = wHtml;
    }

    // Native grouped sliding tile-bar
    var rows = hud.tileRows || [];
    var shapeParts = [];
    for (var ri = 0; ri < rows.length; ri++) {
      var grps = rows[ri].groups || [];
      for (var gii = 0; gii < grps.length; gii++) {
        var grp = grps[gii];
        var ids = grp.tiles.map(function(t) { return t.uid; }).join(".");
        shapeParts.push(grp.slot + ":" + ids);
      }
    }
    var shape = shapeParts.join("|");
    var slotsEl = $("slots-row");
    if (shape !== lastTileShape) {
      lastTileShape = shape;
      var rHtml = "";
      for (var rj = 0; rj < rows.length; rj++) {
        var rGroups = rows[rj].groups || [];
        rHtml += '<div class="bar-row">';
        for (var gj = 0; gj < rGroups.length; gj++) {
          var gObj = rGroups[gj];
          var gSlot = Number(gObj.slot) | 0;
          rHtml += '<div class="bar-group' + (gObj.active ? " is-active" : "") + (!gObj.owned ? " is-empty" : "") + '" data-slot="' + gSlot + '">' +
            "<kbd>" + esc(gObj.key) + '</kbd><div class="bar-tiles">';
          for (var tj = 0; tj < gObj.tiles.length; tj++) {
            var tl = gObj.tiles[tj];
            var tUid = Number(tl.uid) | 0;
            rHtml += '<span class="tile tile--' + esc(tl.kind) + (tl.selected ? " is-selected" : "") + (tl.empty ? " is-empty" : "") + (tl.countText ? " has-count" : "") + '" data-uid="' + tUid + '" data-kind="' + esc(tl.kind) + '" title="' + esc(tl.name) + '">' +
              (tl.glyphSvg || "") +
              '<span class="tile-name"><span class="tile-label">' + esc(tl.name) + '</span><span class="tile-count">' + esc(tl.countText) + "</span></span>" +
              '<span class="tile-badge">' + esc(tl.countText) + "</span></span>";
          }
          rHtml += "</div></div>";
        }
        rHtml += "</div>";
      }
      slotsEl.innerHTML = rHtml;
      fitTileGlyphs(slotsEl);
    } else {
      for (var rk = 0; rk < rows.length; rk++) {
        var kGroups = rows[rk].groups || [];
        for (var gk = 0; gk < kGroups.length; gk++) {
          var gItem = kGroups[gk];
          var gNode = slotsEl.querySelector('.bar-group[data-slot="' + (Number(gItem.slot) | 0) + '"]');
          if (gNode) {
            gNode.classList.toggle("is-active", Boolean(gItem.active));
            gNode.classList.toggle("is-empty", !gItem.owned);
          }
          for (var tk = 0; tk < gItem.tiles.length; tk++) {
            var tItem = gItem.tiles[tk];
            var tNode = slotsEl.querySelector('.tile[data-uid="' + (Number(tItem.uid) | 0) + '"]');
            if (!tNode) continue;
            tNode.classList.toggle("is-selected", Boolean(tItem.selected));
            tNode.classList.toggle("is-empty", Boolean(tItem.empty));
            tNode.classList.toggle("has-count", Boolean(tItem.countText));
            var cEl = tNode.querySelector(".tile-count");
            if (cEl) cEl.textContent = tItem.countText;
            var bEl = tNode.querySelector(".tile-badge");
            if (bEl) bEl.textContent = tItem.countText;
          }
        }
      }
    }
  }

  // ---- Channel, Hint, Respawn, Banner ----
  var secCh = $("sec-channel");
  if (!secHidden("channel") && hud.channel) {
    secCh.hidden = false;
    secCh.setAttribute("data-phase", "running");
    $("channel-label").textContent = hud.channel.label;
    $("channel-ring").setAttribute("stroke-dashoffset", String((169.65 * (1 - hud.channel.progress)).toFixed(2)));
  } else {
    secCh.hidden = true;
    secCh.setAttribute("data-phase", "");
  }

  var secHint = $("sec-hint");
  var showHint = !secHidden("hint") && Boolean(hud.hint && hud.alive);
  secHint.classList.toggle("is-visible", showHint);
  if (showHint) secHint.innerHTML = fmtHint(hud.hint);

  var secRespawn = $("sec-respawn");
  if (!secHidden("respawn") && hud.respawn && !hud.banner) {
    secRespawn.hidden = false;
    $("respawn-count").textContent = hud.respawn.seconds.toFixed(1);
    $("respawn-ring").setAttribute("stroke-dashoffset", String((289.03 * (1 - hud.respawn.progress)).toFixed(2)));
    $("respawn-skip").classList.toggle("is-ready", Boolean(hud.respawn.canSkip));
    var kEl = $("respawn-killer");
    kEl.innerHTML = hud.respawn.killerName
      ? 'By <strong class="respawn-name" style="color:' + safeColor(hud.respawn.killerColor, "#f3e6d3") + '">' + esc(hud.respawn.killerName) + "</strong>" +
        (hud.respawn.killerSource ? " · " + esc(hud.respawn.killerSource) : "")
      : "";
  } else {
    secRespawn.hidden = true;
  }

  var secBanner = $("sec-banner");
  if (!secHidden("banner") && hud.banner) {
    secBanner.hidden = false;
    secBanner.style.setProperty("--team", safeColor(hud.banner.color, "#ffb35c"));
    $("banner-eyebrow").textContent = hud.banner.eyebrow || "";
    $("banner-title").textContent = hud.banner.title || "";
    $("banner-detail").textContent = hud.banner.detail || "";
    var nxt = $("banner-next");
    if (hud.banner.next !== null && hud.banner.next !== undefined) {
      nxt.hidden = false;
      nxt.textContent = "Next match in " + Math.max(0, Math.ceil(hud.banner.next)) + "s";
    } else {
      nxt.hidden = true;
    }
  } else {
    secBanner.hidden = true;
  }

  // ---- Scoreboard (Tab) ----
  var secSb = $("sec-scoreboard");
  var showSb = !secHidden("scoreboard") && Boolean(hud.scoreboardOpen);
  secSb.hidden = !showSb;
  if (showSb) {
    var sbKey = JSON.stringify({ t: hud.matchTitle, m: match ? match.map : "", r: roster || [] });
    if (sbKey !== lastSbKey) {
      lastSbKey = sbKey;
      $("sb-title").textContent = hud.matchTitle || "Scoreboard";
      $("sb-map").textContent = match && match.map ? match.map : "";
      var meId2 = _self ? _self.id : -1;
      var groups = Object.create(null);
      var list = roster || [];
      for (var ri2 = 0; ri2 < list.length; ri2++) {
        var row = list[ri2];
        var key = hud.ffa ? "all" : String(row.team);
        if (!groups[key]) groups[key] = [];
        groups[key].push(row);
      }
      var sbHtml = "";
      var gKeys = Object.keys(groups);
      for (var gki = 0; gki < gKeys.length; gki++) {
        var gk2 = gKeys[gki];
        var members = groups[gk2].slice().sort(function(a, b) { return (b.kills - a.kills) || (a.deaths - b.deaths) || (a.id - b.id); });
        var tObj = !hud.ffa ? (hud.teams || []).find(function(x) { return String(x.index) === gk2; }) : null;
        sbHtml += '<table class="sb-table"><thead><tr><th style="color:' + safeColor(tObj ? tObj.color : "", "#ffb35c") + '">' +
          esc(tObj ? tObj.name + " · " + tObj.score : "Players") +
          '</th><th class="num">K</th><th class="num">A</th><th class="num">D</th><th class="num">MS</th></tr></thead><tbody>';
        for (var mi = 0; mi < members.length; mi++) {
          var mRow = members[mi];
          sbHtml += '<tr class="' + (mRow.id === meId2 ? "is-me " : "") + (!mRow.alive ? "is-dead" : "") + '">' +
            "<td>" + esc(mRow.name) + '</td><td class="num">' + esc(mRow.kills) + '</td><td class="num">' + esc(mRow.assists) +
            '</td><td class="num">' + esc(mRow.deaths) + '</td><td class="num">' + (mRow.ping != null ? esc(mRow.ping) : "—") + "</td></tr>";
        }
        sbHtml += "</tbody></table>";
      }
      $("sb-body").innerHTML = sbHtml;
    }
  }

  // ---- Key Reminder Strip ----
  var secKeys = $("sec-keys");
  secKeys.hidden = secHidden("keys");
  if (!secKeys.hidden) {
    secKeys.classList.toggle("is-faded", Boolean(hud.keysFade));
    var kMap = window.ScrimUI.keys();
    var kKey = JSON.stringify(kMap) + "|" + hud.sandboxKey + "|" + hud.briefKey;
    if (kKey !== lastKeysKey) {
      lastKeysKey = kKey;
      var parts = [
        "<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move",
        "<kbd>Shift</kbd> walk",
        "<kbd>" + esc(kMap.C || "C") + "</kbd> crouch",
        "<kbd>" + esc(kMap.R || "R") + "</kbd> reload",
        "<kbd>" + esc(kMap.Tab || "Tab") + "</kbd> score",
        "<kbd>" + esc(kMap.Z || "Z") + "</kbd> ping",
      ];
      if (hud.sandboxKey) parts.push("<kbd>F1</kbd> sandbox");
      if (hud.briefKey) parts.push("<kbd>F2</kbd> guide");
      parts.push("<kbd>Esc</kbd> menu");
      secKeys.innerHTML = parts.join(" ");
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
      html += '<button class="shop-item' + (it.owned ? " is-owned" : "") + '" type="button" data-interactive data-offer="' + esc(it.id) + '"' + (dis ? " disabled" : "") + ">" +
        "<span>" + esc(it.name) + '</span><span class="shop-price">' + (it.owned ? "OWNED" : "$" + esc(it.price)) + "</span></button>";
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
