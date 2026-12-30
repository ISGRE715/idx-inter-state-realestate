/* ==========================================================================
   idx.inter-state.realestate - cosmetic scripts for the ISG Lofty site
   Loaded by one short line at the end of Lofty's Script box
   (CMS > Settings > Tools > Custom Style & Script > Script).
   The lead-capture script stays in Lofty itself, not here.

   Everything here is cosmetic: if this file fails to load, the page still
   works and simply looks like Lofty's default in these spots.
   Styling lives in site.css; the Market trends chart is the exception
   (a canvas), so its colours are set here.
   ========================================================================== */

/* ISG water-name lookup (shared by idx.inter-state.realestate and northernwi.realestate).
   Turns an MLS "Body of Water" value ("Long", "NOKOMIS", "Big Sand Lake (600011978)")
   into the water's real DNR name and WBIC, using the listing's own coordinates:
   the nearest DNR water within 2.5 km whose name matches once type words are set aside.
   Data: one tile per 0.5 degree cell, {n:[names], p:[[nameIndex, wbic, latE4, lngE4]]},
   built from the WDNR 24K hydro geodatabase (build_names.py).
   Written with no backslashes: the AgentFire Scripts & Metas box strips them. */
(function (W) {
  if (W.ISGWaterName) return;
  var TILE = 0.5, MAXKM = 2.5, EDGE = 0.05;
  var DROP = { lake: 1, lakes: 1, lac: 1, river: 1, creek: 1, flowage: 1, pond: 1, the: 1, of: 1,
    chain: 1, brook: 1, slough: 1, reservoir: 1, bay: 1, spring: 1, springs: 1, impoundment: 1 };
  var TYPES = ['lake', 'river', 'creek', 'flowage', 'pond', 'brook', 'slough', 'bay', 'reservoir', 'chain'];
  var cache = {};

  function words(s) {
    var out = '', i, c;
    s = String(s || '').toLowerCase();
    for (i = 0; i < s.length; i++) {
      c = s.charAt(i);
      out += (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ? c : ' ';
    }
    return out.split(' ').filter(function (w) { return w; });
  }
  function core(s) {
    s = String(s || '').split('(')[0];          // "(Rusk Twp.)", "(600011978)", "(Flambeau)"
    var ws = words(s).filter(function (w) { return !(w.length >= 5 && !isNaN(Number(w))); });
    var kept = ws.filter(function (w) { return !DROP[w]; });
    if (!kept.length) kept = ws.filter(function (w) { return w !== 'lake' && w !== 'lakes' && w !== 'the' && w !== 'of'; });
    return kept.map(function (w) { return w === 'saint' ? 'st' : w; }).sort().join(' ');
  }
  function typeOf(s) {
    var ws = words(s);
    for (var i = 0; i < TYPES.length; i++) if (ws.indexOf(TYPES[i]) >= 0) return TYPES[i];
    return '';
  }
  function km(a, b, c, d) {
    var x = (d - b) * Math.cos((a + c) * Math.PI / 360) * 111.32, y = (c - a) * 110.57;
    return Math.sqrt(x * x + y * y);
  }
  function tile(base, ty, tx) {
    var k = ty + '_' + tx;
    if (!cache[k]) {
      cache[k] = fetch(base + k + '.json').then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    }
    return cache[k];
  }

  // Proper case for a feed value with no DNR match ("CAMP TWELVE" -> "Camp Twelve").
  function proper(s) {
    s = String(s || '').split('(')[0].trim();
    if (s.toLowerCase() !== s && s.toUpperCase() !== s) return s;
    return s.toLowerCase().split(' ').map(function (w) {
      return w ? w.charAt(0).toUpperCase() + w.slice(1) : w;
    }).join(' ');
  }

  // The name to show. A feed value that already carries a water word is the agent's own
  // full name and is kept ("St. Croix River", "Lake Altoona"), in proper case. A bare
  // value takes DNR's name ("NOKOMIS" -> "Lake Nokomis"); with no DNR match, the type
  // from the waterfront description, else Lake.
  function display(rawName, front, hit) {
    var r = proper(rawName);
    if (typeOf(r)) return r;
    if (hit) return hit.name;
    var f = String(front || '').toLowerCase();
    return r + (f.indexOf('river') >= 0 ? ' River' : f.indexOf('creek') >= 0 || f.indexOf('stream') >= 0 ? ' Creek' :
      f.indexOf('flowage') >= 0 ? ' Flowage' : f.indexOf('pond') >= 0 ? ' Pond' : ' Lake');
  }

  // resolve(base, raw, front, lat, lng) -> Promise of {name, wbic, dnr:true|false}
  function resolve(base, rawName, front, lat, lng) {
    var alts = String(rawName || '').split('/').map(core).filter(function (x) { return x; });
    var want = alts[0], wantType = typeOf(rawName) || typeOf(front);
    var fallback = { name: display(rawName, front, null), wbic: 0, dnr: false };
    if (!want || !isFinite(lat) || !isFinite(lng)) return Promise.resolve(fallback);
    // The listing's own tile, plus a neighbour only when the listing sits near that edge.
    var ys = [Math.floor(lat / TILE)], xs = [Math.floor(lng / TILE)], jobs = [];
    if (lat - ys[0] * TILE < EDGE) ys.push(ys[0] - 1);
    if ((ys[0] + 1) * TILE - lat < EDGE) ys.push(ys[0] + 1);
    if (lng - xs[0] * TILE < EDGE) xs.push(xs[0] - 1);
    if ((xs[0] + 1) * TILE - lng < EDGE) xs.push(xs[0] + 1);
    ys.forEach(function (y) { xs.forEach(function (x) { jobs.push(tile(base, y, x)); }); });
    return Promise.all(jobs).then(function (tiles) {
      var best = null, bestTyped = null;
      tiles.forEach(function (t) {
        if (!t) return;
        var ok = t.n.map(function (n) { return alts.indexOf(core(n)) >= 0; });
        t.p.forEach(function (p) {
          if (!ok[p[0]]) return;
          var d = km(lat, lng, p[2] / 1e4, p[3] / 1e4);
          if (d > MAXKM) return;
          var hit = { name: t.n[p[0]], wbic: p[1], d: d };
          if (!best || d < best.d) best = hit;
          if (wantType && typeOf(hit.name) === wantType && (!bestTyped || d < bestTyped.d)) bestTyped = hit;
        });
      });
      var h = bestTyped && (!best || bestTyped.d < best.d + 1) ? bestTyped : best;
      return h ? { name: display(rawName, front, h), wbic: h.wbic, dnr: true } : fallback;
    });
  }

  W.ISGWaterName = { resolve: resolve, core: core, proper: proper, typeOf: typeOf };
})(window);

(function () {
  function q(sel) { return document.querySelector(sel); }

  // The scrolling bar stays hidden until the in-page PREV / NEXT row has
  // scrolled off the top of the screen (pages opened from a search only).
  function holdBanner() {
    var row = q(".isg-prevnext");
    document.documentElement.classList.toggle("isg-banner-hold",
      !!row && row.getBoundingClientRect().top + 40 > 0);
  }
  window.addEventListener("scroll", holdBanner, { passive: true });

  // Search filters, Listing Status: the same four buttons as the
  // northernwi.realestate search (2026-11-28): Active, Coming Soon, Contingent,
  // Pending. A family's first value keeps its button; the others are hidden
  // and follow it on every click, so the search still asks for all of them
  // (Contingent also asks for Active Under Contract). Hold and the sold values
  // are hidden outright (sold listings live on /sold-listing). Measured
  // 2026-11-01: only Active, Pending, Contingent, Active Under Contract and
  // Coming Soon return anything on this site; the rest are kept in a family in
  // case a feed starts sending them.
  var STATUS_FAMILIES = {
    "Active": ["Back on Market", "Back+on+Market", "reactivated", "Price Changed", "Offer Show"],
    "Coming Soon": ["Coming+Soon"],
    "Contingent": ["Active Under Contract", "Offer Bump"]
  };
  var STATUS_HIDDEN = ["Hold", "Sold", "[Sold]"];
  var STATUS_LABELS = {};

  function statusButtons() {
    document.querySelectorAll(".select-button-group-wrap").forEach(function (w) {
      var t = w.querySelector(".select-button-group-label");
      if (!t || t.textContent.trim() !== "Listing Status") return;
      w.querySelectorAll(".select-button-group-item").forEach(function (it) {
        var l = it.querySelector(".label");
        if (!l) return;
        var v = it.getAttribute("data-isg-status") || l.textContent.trim();
        if (it.getAttribute("data-isg-status") !== v) it.setAttribute("data-isg-status", v);
        var member = STATUS_HIDDEN.indexOf(v) > -1 || Object.keys(STATUS_FAMILIES).some(function (k) {
          return STATUS_FAMILIES[k].indexOf(v) > -1;
        });
        if (member && it.style.display !== "none") it.style.display = "none";
        if (STATUS_FAMILIES[v] && !it.hasAttribute("data-isg-lead")) it.setAttribute("data-isg-lead", "");
        if (STATUS_LABELS[v] && l.textContent !== STATUS_LABELS[v]) l.textContent = STATUS_LABELS[v];
      });
    });
  }

  // Lofty re-runs the search on every click, so the hidden values are
  // clicked one at a time, each after the last has registered.
  function followLead(lead) {
    var list = lead.parentElement;
    var family = STATUS_FAMILIES[lead.getAttribute("data-isg-status")] || [];
    var i = 0;
    (function next() {
      var on = lead.classList.contains("active");
      while (i < family.length) {
        var x = list.querySelector('[data-isg-status="' + family[i++] + '"]');
        if (x && x.classList.contains("active") !== on) {
          x.click();
          var n = 0;
          (function wait() {
            if (x.classList.contains("active") === on || n++ > 20) setTimeout(next, 150);
            else setTimeout(wait, 50);
          })();
          return;
        }
      }
    })();
  }

  document.addEventListener("click", function (e) {
    var lead = e.isTrusted && e.target.closest && e.target.closest(".select-button-group-item[data-isg-lead]");
    if (lead) setTimeout(function () { followLead(lead); }, 150);
  }, true);

  // Runs as soon as this file loads, then again whenever Lofty adds or
  // replaces part of the page (it renders the listing in stages and again
  // when the visitor moves between listings). Every step only acts when its
  // work is missing, so repeat runs cost nothing. A slow 1-second check stays
  // as a backstop.
  function tick() {

    // 1. Share button beside Save (desktop and tablet).
    //    Copies Lofty's own share button from the sticky banner, including
    //    its share menu; site.css positions the menu under the icon.
    var buttons = q(".detail-info-header .tour-btn-container");
    var share = q(".save-share-tour .item.share");
    if (buttons && share && !buttons.querySelector(".share")) {
      var copy = share.cloneNode(true);
      copy.className = "btn-item share";
      var label = document.createElement("span");
      label.className = "btn-text";
      label.textContent = "Share";
      copy.insertBefore(label, copy.querySelector(".popper"));
      buttons.appendChild(copy);
    }

    // 1b. Sold pages have no button row at all, so Share showed only in the
    //     scrolling bar. Give them the same Share at the top (computers;
    //     phones have it in their top bar).
    var soldInfo = q(".listing-detail-sold .md-sold-detail .detail-info");
    if (soldInfo && soldInfo.querySelector(".count") && share && !document.body.classList.contains("mobile") && !q(".isg-sold-share")) {
      var row1 = document.createElement("div");
      row1.className = "tour-btn-container isg-sold-share";
      var sc = share.cloneNode(true);
      sc.className = "btn-item share";
      var sl = document.createElement("span");
      sl.className = "btn-text";
      sl.textContent = "Share";
      sc.insertBefore(sl, sc.querySelector(".popper"));
      row1.appendChild(sc);
      soldInfo.appendChild(row1);
    }

    // 2a. "Listed by" at the top of the header on every listing. Lofty puts
    //     it at the top or at the very bottom depending on the MLS; when it
    //     is at the bottom, show a copy at the top and hide the original
    //     (and its section, when that line is all the section holds).
    var left = q(".detail-info-left");
    var bottom = q(".md-mls .mls-provided-container");
    var bottomText = bottom && bottom.querySelector(".mls-provided");
    if (left && bottomText) {
      var topLine = left.querySelector(":scope > .isg-provided");
      if (!topLine) {
        topLine = document.createElement("div");
        topLine.className = "mls-provided-container standard isg-provided";
        topLine.appendChild(document.createElement("div")).className = "mls-provided";
        left.insertBefore(topLine, left.firstChild);
      }
      var provided = topLine.querySelector(".mls-provided");
      if (provided.innerHTML !== bottomText.innerHTML) provided.innerHTML = bottomText.innerHTML;
      if (bottom.style.display !== "none") bottom.style.display = "none";
      var section = bottom.closest(".md-mls");
      if (section && section.style.display !== "none" && !section.innerText.trim()) section.style.display = "none";
    }

    // 2b. "Updated <date> - N days on market" moved onto the "Listed by" line.
    //     Lofty's own "Updated:" block is hidden from the first paint by
    //     site.css; its text is copied here.
    var block = q(".key-info.on-site");
    var listedBy = q(".detail-info-left > .mls-provided-container");
    var date = block && block.querySelector(".day-site");
    var days = block && block.querySelector(".tiny-site");
    if (date && days && listedBy) {
      var line = listedBy.querySelector(".isg-updated");
      if (!line) {
        document.querySelectorAll(".isg-updated").forEach(function (old) { old.remove(); });
        line = listedBy.appendChild(document.createElement("div"));
      }
      line.className = "isg-updated";
      var text = "Updated " + date.textContent.trim().split(" ")[0] +
        " · " + days.textContent.replace(/^\s*ON MARKET:\s*/i, "").trim();
      if (line.textContent !== text) line.textContent = text; // only write on change, or the page watcher would loop
      if (block.style.display !== "none") block.style.display = "none";
    }

    // 3. Tidy Lofty's own wording: "$ 240,000" -> "$240,000", the similar-
    //    homes subtitle ("Townhouses", "River Falls,WI"), and "(In 54806)".
    document.querySelectorAll(".price-number").forEach(function (p) {
      p.childNodes.forEach(function (n) {
        if (n.nodeType === 3 && /\$\s+/.test(n.textContent)) {
          n.textContent = n.textContent.replace(/\$\s+/, "$");
        }
      });
    });
    document.querySelectorAll(".md-house-listing h3.sub-title").forEach(function (h) {
      var t = h.textContent
        .replace(/similar (\S+)/, function (m, w) { return "similar " + w.toLowerCase(); })
        .replace(/,(?=[A-Za-z])/g, ", ");
      if (t !== h.textContent) h.textContent = t;
    });
    document.querySelectorAll(".md-market-trends .zipcode").forEach(function (z) {
      if (z.textContent.indexOf("(In ") > -1) z.textContent = z.textContent.replace("(In ", "(in ");
    });

    // 4. Market trends chart in the site's colours. It is an ECharts canvas,
    //    so CSS cannot reach it; restyle the instance, and re-apply whenever
    //    Lofty redraws it (the Average/Median dropdown).
    var chartEl = q(".md-market-trends .echart");
    var inst = chartEl && window.echarts && window.echarts.getInstanceByDom(chartEl);
    if (inst && !inst.__isg) {
      inst.__isg = true;
      var ax = {
        axisLabel: { color: "#333", fontSize: 11, fontFamily: "Roboto, sans-serif" },
        splitArea: { show: false }, splitLine: { show: false },
        axisLine: { show: false }, axisTick: { show: false }
      };
      var style = {
        textStyle: { fontFamily: "Roboto, sans-serif" },
        grid: [{ left: 4, right: 4, top: 10, bottom: 4, containLabel: true }],
        xAxis: [ax],
        yAxis: [Object.assign({}, ax, { splitLine: { show: true, lineStyle: { color: "#e6e6e6" } } }), ax],
        series: [
          { barWidth: 14, itemStyle: { color: "#c4c4c4", borderColor: "#c4c4c4", borderRadius: 0, barBorderRadius: 0 } },
          { symbol: "circle", symbolSize: 6, itemStyle: { color: "#111", borderColor: "#111", borderWidth: 2 }, lineStyle: { color: "#111", width: 2 } }
        ],
        axisPointer: [{ lineStyle: { color: "#111", type: "dashed" } }]
      };
      var lofty = inst.setOption.bind(inst);
      inst.setOption = function (o) {
        var r = lofty.apply(null, arguments);
        if (o !== style) lofty(style);
        return r;
      };
      lofty(style);
    }

    // 5. In-page PREV / NEXT. Lofty deletes its own pair the moment the
    //    scrolling bar appears (about 50px down), so keep a copy it cannot
    //    remove; site.css hides Lofty's and places this one.
    var exL = q(".extral-banner-left a.btn"), exR = q(".extral-banner-right a.btn");
    if ((exL || exR) && !q(".isg-prevnext")) {
      var host = (exL || exR).closest(".mg-container");
      var row = document.createElement("div");
      row.className = "isg-prevnext";
      [exL, exR].forEach(function (a) {
        var slot = document.createElement("span");
        if (a) {
          var c = document.createElement("a");
          c.className = "btn";
          c.href = a.getAttribute("href");
          c.innerHTML = a.innerHTML;
          slot.appendChild(c);
        }
        row.appendChild(slot);
      });
      host.insertBefore(row, host.firstChild);
    }
    holdBanner();

    // 6. Listing Status buttons in the search filters (see above).
    statusButtons();

    // 8. Area breadcrumb on every listing, active and sold, under the
    //    beds/baths/acres circles: WI > Bayfield County > Port Wing / 54865
    //    (a slash before the ZIP: a ZIP and a town do not nest). Each links to Lofty's
    //    own area results page (/WI/Bayfield-County, /WI/Port-Wing, /WI/54865).
    //    The arrows are their own spans so a link's hover underline stops at
    //    the word. The state has no page of its own, so it is plain text.
    var after = q(".listing-detail .detail-info-left > .detail-info-header") ||
      q(".listing-detail-sold .md-sold-detail .detail-info > .count-sold-date") ||
      q(".listing-detail-sold .md-sold-detail .detail-info > .count");
    if (after && !after.parentElement.querySelector(":scope > .isg-crumbs")) {
      var cityEl = Array.prototype.find.call(
        document.querySelectorAll(".detail-info-header .city, .md-sold-detail h1.address .city"),
        function (e) { return e.textContent.trim(); });
      var m = cityEl && cityEl.textContent.trim().match(/^(.+?),\s*([A-Z]{2})\s*(\d{5})?/);
      if (m) {
        var county = "";
        document.querySelectorAll(".info-content").forEach(function (r) {
          var t = r.querySelector(".info-title"), d = r.querySelector(".info-data");
          if (!county && t && d && t.textContent.trim().toLowerCase() === "county") county = d.textContent.trim();
        });
        if (county && !/county$/i.test(county)) county += " County";
        var st = m[2];
        var slug = function (s) { return "/" + st + "/" + encodeURIComponent(s.trim().replace(/\s+/g, "-")).replace(/%2D/g, "-"); };
        var crumbs = document.createElement("nav");
        crumbs.className = "isg-crumbs";
        crumbs.setAttribute("aria-label", "Area");
        var part = function (label, href, cls) {
          var el = document.createElement(href ? "a" : "span");
          if (href) el.href = href;
          if (cls) el.className = cls;
          el.textContent = label;
          crumbs.appendChild(el);
        };
        var sep = function () { part("›", "", "sep"); };
        part(st, "");
        if (county) { sep(); part(county, slug(county)); }
        sep(); part(m[1].trim(), slug(m[1]));
        if (m[3]) { part("/", "", "sep"); part(m[3], "/" + st + "/" + m[3], "zip"); }
        after.parentElement.insertBefore(crumbs, after.nextSibling);
      }
    }

    // 9. Sold listings on phones: Lofty puts "Listed by / Bought with" in its
    //    own box above the listing; show a copy in the listing column (under
    //    the breadcrumb, as on active listings) and hide the original box.
    var soldCol = q(".listing-detail-sold .md-sold-detail .detail-info");
    var soldMls = q(".listing-detail-sold .md-sold-detail > .mg-container > .mls-provided-container .mls-provided");
    if (soldCol && soldMls) {
      var copyLine = soldCol.querySelector(":scope > .isg-provided");
      if (!copyLine) {
        copyLine = document.createElement("div");
        copyLine.className = "mls-provided-container standard isg-provided";
        copyLine.appendChild(document.createElement("div")).className = "mls-provided";
        soldCol.appendChild(copyLine);
      }
      var copyText = copyLine.querySelector(".mls-provided");
      if (copyText.innerHTML !== soldMls.innerHTML) copyText.innerHTML = soldMls.innerHTML;
      var box = soldMls.closest(".mg-container");
      if (box && box.style.display !== "none") box.style.display = "none";
    }

    // 7. Sold listing pages (/sold-listing/detail/...).
    //    "SOLD DATE : 10/23/2026" -> "Sold 10/23/26", as on the cards (site.css shows it as
    //    the white status square), and when Lofty has no estimate for the
    //    property it prints "?": html.isg-noest lets site.css hide those spots.
    document.querySelectorAll(".listing-detail-sold .sold-date").forEach(function (s) {
      var t = s.textContent.replace(/^\s*SOLD DATE\s*:\s*/i, "Sold ")
        .replace(/(\d{1,2})\/(\d{1,2})\/\d{2}(\d{2})\s*$/, function (_, mo, d, y) { return Number(mo) + "/" + Number(d) + "/" + y; });
      if (t !== s.textContent) s.textContent = t;
    });
    // 7b. Card tags: "Sold on 11/03/2026" -> "Sold 11/3/26", as on the
    //     northernwi.realestate cards.
    document.querySelectorAll(".house-status .status-text").forEach(function (t) {
      var m = t.textContent.trim().match(/^Sold on (\d{1,2})\/(\d{1,2})\/\d{2}(\d{2})$/i);
      if (!m) return;
      var y = "Sold " + Number(m[1]) + "/" + Number(m[2]) + "/" + m[3];
      if (t.textContent !== y) t.textContent = y;
    });
    // 7c. Card tags, as on the northernwi.realestate cards: "Active Under
    //     Contract" reads "Contingent" in the Contingent colour, and a
    //     "Price Dropped by $6K" tag becomes "Active", with "Reduced $6K"
    //     beside the card's price.
    document.querySelectorAll(".house-status .status-text").forEach(function (t) {
      var s = t.parentElement, txt = t.textContent.trim();
      if (/^active under contract$/i.test(txt)) {
        t.textContent = "Contingent";
        s.classList.remove("tag-default");
        s.classList.add("Contingent");
        return;
      }
      var m = txt.match(/^price dropped by (.+)$/i);
      var drop = m ? m[1] : s.getAttribute("data-isg-drop");
      if (!drop) return;
      var card = s.closest(".search-result-house-grid, .house-grid-item, li, article");
      var price = card && card.querySelector(".house-price");
      if (!price) return;
      if (m) {
        s.setAttribute("data-isg-drop", drop);
        t.textContent = "Active";
        s.classList.remove("price-reduced");
        s.classList.add("active");
      }
      if (!price.querySelector(".isg-drop")) {
        var d = document.createElement("span");
        d.className = "isg-drop";
        d.textContent = "Reduced " + drop;
        price.appendChild(d);
      }
    });
    //     The similar homes cards print the word straight in the label, with no
    //     .status-text inside; they are already in the Contingent colour.
    document.querySelectorAll(".house-status").forEach(function (s) {
      if (!s.firstElementChild && /^active under contract$/i.test(s.textContent.trim())) s.textContent = "Contingent";
    });
    var est = q(".listing-detail-sold .est-price-container .value");
    var noEst = !!est && est.textContent.trim() === "?";
    if (document.documentElement.classList.contains("isg-noest") !== noEst) {
      document.documentElement.classList.toggle("isg-noest", noEst);
    }

    // 10. Search results: "Switch to sold listings" beside the sort button
    //     ("Switch to listings for sale" on sold results). The visitor's
    //     filters come along: Lofty serves sold results at the same address
    //     with /sold-listing in front, and reads the same condition.
    //     Desktop: the sort button's row; phones and tablets (body.mobile):
    //     the headline row, where Lofty puts the sort button there.
    var sortBox = q(".md-search .search-choose > .search-sort, .md-search .search-result-header > .search-sort");
    if (sortBox) {
      var sw = sortBox.parentNode.querySelector(":scope > .isg-soldswitch");
      if (!sw) {
        sw = document.createElement("a");
        sw.className = "isg-soldswitch";
        sw.addEventListener("click", function () { sw.href = soldSwitchHref(); });
        sortBox.parentNode.insertBefore(sw, sortBox.nextSibling);
      }
      var swText = isSoldSearch() ? "Switch to listings for sale" : "Switch to sold listings";
      if (sw.textContent !== swText) sw.textContent = swText;
      var swHref = soldSwitchHref();
      if (sw.getAttribute("href") !== swHref) sw.setAttribute("href", swHref);
    }

    // 19. Search results scoped to one water body (the link from a listing's
    //     water line, or any search with Water Body set): a breadcrumb above
    //     the headline, "WI › Washburn County", with the water's name on its
    //     own line under it (owner 2026-11-22: a lake is not filed under one
    //     town or county). The county links to that county's search under
    //     both feed spellings; the water links to its guide on
    //     northernwi.realestate when it has one (Wisconsin only), else stays
    //     plain text. Area pages keep Lofty's own crumbs.
    searchWaterCrumbs();

    // 20. Search Filters panel: only filters proven to work on every MLS
    //     feed stay visible (audit 2026-11-22). Allow-list, so a filter
    //     Lofty adds later stays hidden until it is tested.
    hideFilters();

    // 22. Footer lettermark is never wider than the eXp and ISG logos above
    //     it (owner 2026-11-22): its size is fitted to the logos' span.
    document.querySelectorAll(".md-footer").forEach(function (f) {
      var imgs = f.querySelectorAll(".site-logo img"), mark = f.querySelector(".left-content .menu-label");
      if (!imgs.length || !mark) return;
      var span = imgs[imgs.length - 1].getBoundingClientRect().right - imgs[0].getBoundingClientRect().left;
      if (span < 50) return;
      var cs = getComputedStyle(mark), size = parseFloat(cs.fontSize);
      var w = mark.getBoundingClientRect().width - parseFloat(cs.letterSpacing || 0);
      if (!w || (w <= span && w > span - 2)) return;
      var fit = Math.min(16, Math.floor(size * span / w * 10) / 10);
      if (Math.abs(fit - size) >= 0.1) mark.style.setProperty("font-size", fit + "px", "important");
    });

    // 21. Every map opens on the satellite view (owner 2026-11-22). Lofty's
    //     map-type button reads "hybrid" while the road map shows; it is
    //     pressed once per map, so a visitor can switch back.
    //     Lofty's search maps are HERE maps (Nov 2026); switched before they
    //     finish drawing they stay blank, so wait for the markers (or 4s) and
    //     give the map a moment more before pressing.
    document.querySelectorAll(".map-type.hybrid:not([data-isg-sat])").forEach(function (b) {
      var now = Date.now();
      if (!b.__isgSeen) { b.__isgSeen = now; return; }
      var host = b.closest(".site-map, .map-result-container, .md-search") || document;
      var drawn = host.querySelector(".map-marker, .marker-dom");
      if (now - b.__isgSeen < (drawn ? 1200 : 4000)) return;
      b.setAttribute("data-isg-sat", "1");
      b.click();
    });
    //     Search page maps (/listing, /sold-listing): the scroll wheel zooms without
    //     holding Ctrl (owner 2026-11-22). Lofty's map only zooms on a
    //     Ctrl+wheel, so a plain wheel over it is passed on with Ctrl set.
    //     Applies in Mixed and Map views alike.
    if (!window.__isgWheel) {
      window.__isgWheel = 1;
      document.addEventListener("wheel", function (e) {
        if (e.ctrlKey || e.__isg) return;
        if (!(e.target.closest && e.target.closest(".md-search .map-box"))) return;
        // Only the search pages' own maps (Mixed and Map views); maps on
        // pages meant to be scrolled past keep Ctrl (owner 2026-11-22).
        if (!/^\/(sold-)?listing\/?$/.test(location.pathname)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        //     Lofty's search maps are HERE maps (Nov 2026), which ignore a
        //     relayed wheel: zoom them directly, about the pointer.
        var bx = e.target.closest(".map-box"), vc = bx.__vueParentComponent, hm = null;
        [vc && vc.setupState, vc && vc.data, vc && vc.ctx].forEach(function (x) { try { if (!hm && x && x.map && x.map.getZoom && x.map.screenToGeo) hm = x.map; } catch (_) {} });
        if (hm) {
          var r = hm.getElement().getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
          var d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
          var z = hm.getZoom(), z2 = Math.max(2, Math.min(20, z - Math.max(-1, Math.min(1, d * 0.005))));
          var g = hm.screenToGeo(px, py);
          hm.setZoom(z2, false);
          var s = hm.geoToScreen(g);
          hm.setCenter(hm.screenToGeo(r.width / 2 + (s.x - px), r.height / 2 + (s.y - py)), false);
          return;
        }
        var w = new WheelEvent("wheel", { bubbles: true, cancelable: true,
          clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
          deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: true });
        w.__isg = 1;
        // HERE maps only zoom on a wheel aimed at their own canvas, not at a
        // price marker over it.
        var cv = e.target.closest(".map-box").querySelectorAll("canvas");
        (cv.length ? cv[cv.length - 1] : e.target).dispatchEvent(w);
      }, { capture: true, passive: false });
    }
    //     Listing pages embed a Google map in an iframe (/maps?...&output=embed);
    //     t=h is Google's satellite-with-labels view.
    document.querySelectorAll('iframe[src*="/maps?"]:not([data-isg-sat])').forEach(function (f) {
      f.setAttribute("data-isg-sat", "1");
      try {
        var u = new URL(f.src, location.href);
        if (u.searchParams.get("output") === "embed" && !u.searchParams.get("t")) {
          u.searchParams.set("t", "h");
          //     Hidden (site.css) until the satellite view has loaded, so the
          //     road map never shows first (owner 2026-11-28).
          f.addEventListener("load", function () { f.setAttribute("data-isg-shown", "1"); });
          f.src = u.toString();
        } else f.setAttribute("data-isg-shown", "1");
      } catch (e) { f.setAttribute("data-isg-shown", "1"); }
    });

    // 11. Search results for one Wisconsin town, county or ZIP: a button
    //     opposite the headline to the same place's page on
    //     northernwi.realestate.
    var head = q(".md-search .search-result-header");
    //     A search over more than one place has no single page to point to,
    //     so it gets no button (owner 2026-11-22).
    var place = head && placeCount() <= 1 && (searchPlace() || waterPlace());
    var cta = head && head.querySelector(":scope > .isg-nwire");
    if (head && place) {
      if (!cta) {
        cta = document.createElement("a");
        cta.className = "isg-nwire";
        cta.appendChild(document.createElement("span")).className = "isg-nwire-text";
        var mark = cta.appendChild(document.createElement("span"));
        mark.className = "isg-nwire-mark";
        mark.textContent = "northernwi.realestate";
        head.appendChild(cta);
      }
      var ctaHref = place.href || NWIRE + place.path + location.search;
      if (cta.getAttribute("href") !== ctaHref) cta.setAttribute("href", ctaHref);
      var ctaText = "View " + place.name + " on";
      var ctaSpan = cta.querySelector(".isg-nwire-text");
      if (ctaSpan.textContent !== ctaText) ctaSpan.textContent = ctaText;
    } else if (cta) {
      cta.remove();
    }

    // 13. Listing pages, active and sold: "View this listing on
    //     NORTHERNWI.REALESTATE" at the right end of the area breadcrumb row
    //     (under it on phones). Both sites run the same Lofty listing ids
    //     and paths (/listing-detail/<id>/<slug>, /sold-listing/detail/...),
    //     checked 2026-11-09 on the current northernwi.realestate and on the
    //     new site, so the link keeps working when the domain moves.
    //     Wisconsin listings only: the new site carries WI and nothing else,
    //     so a Minnesota listing gets no button and keeps its own share links.
    var crumbRow = q(".isg-crumbs");
    var listingHref = nwireListingHref();
    if (crumbRow && listingHref && !crumbRow.querySelector(".isg-nwire")) {
      var view = document.createElement("a");
      view.className = "isg-nwire isg-nwire-listing";
      view.href = listingHref;
      view.appendChild(document.createElement("span")).className = "isg-nwire-text";
      view.firstChild.textContent = "View this listing on";
      var vMark = view.appendChild(document.createElement("span"));
      vMark.className = "isg-nwire-mark";
      vMark.textContent = "northernwi.realestate";
      crumbRow.appendChild(view);
    }

    // 18. Listing pages, active and sold: a second line under the area
    //     breadcrumb, the water body's name, underlined, linking to every
    //     listing on the same water in the same county.
    //     Scoped to the county because one name ("Long") covers dozens of
    //     lakes. Feeds spell counties two ways ("Washburn" and "Washburn
    //     County"), so the search asks for both. No line when the listing
    //     names no water, names it "Unnamed" or the like, or is the only
    //     listing on it.
    if (crumbRow) waterLine(crumbRow);

    // 14. Share menus hand out the northernwi.realestate address, never this
    //     site's: Lofty writes this site's address into every share link
    //     (X, Facebook, email, LinkedIn), in the page and in the sticky bar.
    if (listingHref) {
      document.querySelectorAll("a.share-item").forEach(function (a) {
        var h = a.getAttribute("href") || "";
        var n = h.replace(OWN_HOST, NWIRE);
        if (n !== h) a.setAttribute("href", n);
      });
    }

    // 15. "Listed by" lines: some feeds put a bullet between the agent and
    //     the brokerage ("Ethan Trowbridge • eXp Realty LLC") and the spaces
    //     around it all but vanish. The bullet gets its own span, spaced in
    //     site.css. Lofty may re-render the line; this re-applies.
    document.querySelectorAll(".mls-provided").forEach(function (p) {
      if (p.querySelector(".isg-dot") || p.innerHTML.indexOf("•") < 0) return;
      p.innerHTML = p.innerHTML.replace(/(\s|&nbsp;)*•(\s|&nbsp;)*/g, '<span class="isg-dot">•</span>');
    });

    // 16. Search and area result cards: one MLS feed's line arrives glued
    //     together ("Listed by Ethan TrowbridgeofeXp Realty LLC"). Put the
    //     spaces back around "of" (name ends lower case, brokerage starts
    //     with a capital or "eXp"), only when the line has no " of " already.
    document.querySelectorAll(".house-provided, .mls-provided").forEach(function (p) {
      p.childNodes.forEach(function (n) {
        if (n.nodeType !== 3 || / of /.test(n.nodeValue)) return;
        var t = n.nodeValue.replace(/([a-z.])of(?=[A-Z]|e[A-Z])/, "$1 of ");
        if (t !== n.nodeValue) n.nodeValue = t;
      });
    });

    // 17. Sign-up popup (Lofty's registration step): our wording, and, on a
    //     page that has a northernwi.realestate twin (Wisconsin listings,
    //     Wisconsin area results, the main search, the home page), a way to
    //     view it there without an account. Pages with no twin (a Minnesota
    //     listing, profile pages) get no such link. Opening any page with
    //     ?isPopup=0 skips the popup altogether (Lofty's own rule).
    //     The popup has several views (create account, sign in, the second
    //     registration step); the wording is set on the create-account view
    //     only, and the "Just looking?" panel shows on every view.
    document.querySelectorAll(".pop.sign-log .pop-form").forEach(function (s) {
      var first = s.querySelector(".step1");
      if (first && first.offsetParent !== null) {
        var h2 = first.querySelector("hgroup h2 p, hgroup h2");
        var h3 = first.querySelector("hgroup h3 p, hgroup h3");
        if (h2 && h2.textContent !== POP_TITLE) h2.textContent = POP_TITLE;
        if (h3 && h3.textContent !== POP_TEXT) h3.textContent = POP_TEXT;
      }
      var second = s.querySelector(".step2");
      if (second && second.offsetParent !== null) {
        var t2 = second.querySelector("hgroup h2 p, hgroup h2");
        var d2 = second.querySelector("hgroup h3 p, hgroup h3");
        if (t2 && t2.textContent !== "One More Step") t2.textContent = "One More Step";
        var dt = "Add your name and phone to finish your account.";
        if (d2 && d2.textContent !== dt) d2.textContent = dt;
      }
      // Someone sent here by the "See what the records say" button on
      // northernwi.realestate (the address ends #isg-rec) gets no link back:
      // the answer they came for is only on this site.
      var twin = fromRecords ? null : nwireEquivalent();
      var alt = s.querySelector(".isg-pop-nwire");
      if (twin && !alt) {
        alt = document.createElement("div");
        alt.className = "isg-pop-nwire";
        alt.innerHTML = '<p class="isg-pop-head">Just looking?</p><p class="isg-pop-sub">No account needed on our public site.</p><a class="isg-nwire" rel="noopener"><span class="isg-nwire-text"></span><span class="isg-nwire-mark">northernwi.realestate</span></a>';
        s.appendChild(alt);
      }
      if (alt && !twin) alt.remove();
      var ok = s.querySelector('input[type=submit][value="OK"]');
      if (ok && s.classList.contains("login")) ok.value = "Sign In";
      if (alt && twin) {
        var a = alt.querySelector("a");
        if (a.getAttribute("href") !== twin.href) a.setAttribute("href", twin.href);
        var tx = twin.label;
        var sp = a.querySelector(".isg-nwire-text");
        if (sp.textContent !== tx) sp.textContent = tx;
      }
    });

    // 12. No shouted "FREE" anywhere on the site (Lofty writes it into the
    //     sold pages' estimate box, its popup form and the bottom bar):
    //     "Request a FREE Analysis" -> "Request a Market Analysis",
    //     "Contact us for a FREE valuation!" -> "...for a market analysis."
    //     On phones the sold page's bottom bar becomes the active listings'
    //     white Call | Tour pill: a Call link (the agent's own number, from
    //     the page) beside the request.
    if (document.body && document.body.textContent.indexOf("FREE") > -1) {
      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      var tn;
      while ((tn = walker.nextNode())) {
        if (!/\bFREE\b/.test(tn.nodeValue) || /^(SCRIPT|STYLE)$/.test(tn.parentNode.nodeName)) continue;
        tn.nodeValue = tn.nodeValue
          .replace(/\bFREE Analysis\b/g, "Market Analysis")
          .replace(/\bfor a FREE valuation!/g, "for a market analysis.")
          .replace(/\bFREE\s+/g, "");
      }
    }
    //     Lofty also writes "Schedule a Free Tour" and "for a free consultation"
    //     (Alex 2026-12-27: "get rid of the word free"). Only those two spots
    //     are touched, never a listing's own words.
    document.querySelectorAll(".md-mid-banner, .md-sold-detail p, .md-sold-detail .text").forEach(function (box) {
      if (box.closest(".info-des, .info-content") || !/\bfree (tour|consultation)\b/i.test(box.textContent)) return;
      var w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) {
        if (/\bfree (tour|consultation)\b/i.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/\bfree (?=(tour|consultation)\b)/gi, "");
      }
    });
    var reqBox = q("body.mobile.listing-detail-sold .request-box > .mg-container");
    var tel = q('.listing-detail-sold a[href^="tel:"]');
    if (reqBox && tel && !reqBox.querySelector(".isg-call")) {
      var call = document.createElement("a");
      call.className = "isg-call";
      call.href = tel.getAttribute("href");
      call.innerHTML = '<span class="iconfont icon-phone-solid"></span><span class="name">Call</span>';
      reqBox.insertBefore(call, reqBox.firstChild);
    }

    // 23. Request a Tour card (owner 2026-11-27): the heading in sentence
    //     case like "Key Details" (Lofty types it in capitals), the agent's
    //     phone as "(715) 681-2879" without Lofty's "+1", and the date
    //     slider re-measured once, since site.css widens it to line up with
    //     the tabs and the button.
    var tourTitle = q(".detail-schedule-container .schedule-title > span:first-child");
    if (tourTitle && tourTitle.textContent.trim() === "REQUEST A TOUR") tourTitle.textContent = "Request a Tour";
    document.querySelectorAll(".schedule-agent-info a.phone, .detail-schedule-container a.phone").forEach(function (a) {
      var t = a.textContent.replace(/^\s*\+1\s*\((\d{3})\)\s*/, "($1) ");
      if (t !== a.textContent) a.textContent = t;
    });
    var dates = q(".detail-schedule-container .booking-date-content");
    if (dates && dates.swiper && !dates.hasAttribute("data-isg-sized")) {
      dates.setAttribute("data-isg-sized", "1");
      dates.swiper.update();
    }

    // 24. Sold pages (owner 2026-12-22): Lofty's rough wording in the tabs,
    //     the facts cards, the estimate, the similar homes line and the
    //     buttons. The price history stays as the MLS sends it.
    if (document.body && document.body.classList.contains("listing-detail-sold")) { soldWording(); lakeTab(); }
  }

  // 25. Sold pages, the tab bar phones and tablets get: a "Lake" tab right
  //     after Key Details whenever the page shows a lake map (owner
  //     2026-12-22, "adding lake sections to the top nav"). Key Details is
  //     Lofty's top of the page, so the lake card is the next thing down.
  //     Lofty picks the highlighted tab itself; while the lake card is under
  //     the bar, "isg-on-lake" on the list moves the highlight (site.css).
  function lakeTab() {
    var card = q(".isg-dm");
    document.querySelectorAll(".mobile-fixed-banner .anchor-list").forEach(function (list) {
      var tab = list.querySelector(".isg-lake-tab"), first = list.querySelector(".anchor-item:not(.isg-lake-tab)");
      if (!card || !first) { if (tab) tab.remove(); return; }
      if (!tab) {
        tab = document.createElement("li");
        tab.className = "anchor-item isg-lake-tab";
        tab.innerHTML = '<span class="text">Lake</span>';
        tab.addEventListener("click", function (e) {
          e.stopPropagation();
          var c = q(".isg-dm"), bar = tab.closest(".mobile-fixed-banner");
          if (c) window.scrollTo({ top: c.getBoundingClientRect().top + window.scrollY - bar.offsetHeight - 12, behavior: "smooth" });
        });
      }
      if (first.nextElementSibling !== tab) first.after(tab);
    });
    if (!lakeTab.on) {
      lakeTab.on = true;
      window.addEventListener("scroll", lakeMark, { passive: true });
    }
    lakeMark();
  }

  function lakeMark() {
    var card = q(".isg-dm");
    document.querySelectorAll(".mobile-fixed-banner .anchor-list").forEach(function (list) {
      var r = card && card.getBoundingClientRect(), line = list.getBoundingClientRect().bottom + 40;
      var on = !!r && r.top <= line && r.bottom > line;
      if (list.classList.contains("isg-on-lake") !== on) list.classList.toggle("isg-on-lake", on);
      var tab = list.querySelector(".isg-lake-tab");
      if (tab && tab.classList.contains("selected") !== on) tab.classList.toggle("selected", on);
    });
  }

  function soldWording() {
    function each(sel, fn) {
      document.querySelectorAll(sel).forEach(function (el) {
        if (el.childElementCount) return;
        var was = el.textContent, now = fn(was);
        if (now !== was) el.textContent = now; // only on change, or the page watcher would loop
      });
    }
    var TABS = { "Key Detail": "Key Details", "Market Trend": "Market Trends", "Schools": "Nearby" };
    each(".anchor-list .anchor-item .text", function (t) { return TABS[t.trim()] || t; });
    // "$ 2K" -> "$2K", "+ $ 17K" -> "+$17K"
    each(".md-house-facts .number span:not(.iconfont)", function (t) {
      return t.replace(/([+-])\s*\$/, "$1$$").replace(/\$\s+/, "$$");
    });
    each(".md-house-facts .bt-contact", function (t) { return t.replace(/^\s*Contact US Now\s*$/i, "Contact Us"); });
    each(".md-sold-estimate .request button", function (t) { return t.replace(/^\s*REQUEST CONSULTATION\s*$/i, "Request a Consultation"); });
    each(".md-sold-estimate .box .text, .est-price-container .text", function (t) { return t.replace(/Est\.Price/, "Est. price"); });
    each(".md-market-trends .avg-diff-text", function (t) {
      return t.replace(/^\s*Check Home values in (.+) over (\d+) months\.\s*$/, "See home values in $1 over the past $2 months.");
    });
    each(".md-house-listing h3.sub-title", function (t) {
      var m = t.trim().match(/^Check for similar (.+) at price around (\$[\d,.]+[KM]?) in (.+)$/i);
      return m ? "Similar " + m[1].toLowerCase().replace("single family", "single-family") + " around " + m[2] + " in " + m[3] : t;
    });
    each(".est-request-container a, .md-form .phone a", function (t) { return t.replace(/^\s*\+1\s*\((\d{3})\)\s*/, "($1) "); });
  }

  // northernwi.realestate still runs Lofty, whose area pages are /WI/{Place}.
  // When the domain moves to the new site (pages at /wi/{place}/, lower case),
  // change the path built at the end of searchPlace below.
  var NWIRE = "https://northernwi.realestate";
  var OWN_HOST = /https?:\/\/(www\.)?idx\.inter-state\.realestate/gi;

  var POP_TITLE = "Create Your Account";
  var POP_TEXT = "Get new listings the moment they hit the market, save homes and searches, and see what nearby homes sold for.";

  function isListingPage() {
    return /^\/(listing-detail|sold-listing\/detail)\/\d+/.test(location.pathname);
  }

  // The listing's state, read from the area breadcrumb site.js builds
  // ("WI > Ashland County > Ashland / 54806"), or from the address line.
  function listingState() {
    var c = q(".isg-crumbs");
    if (c && c.firstChild) return c.firstChild.textContent.trim();
    var city = q(".detail-info-header .city, .md-sold-detail h1.address .city");
    var m = city && city.textContent.match(/,\s*([A-Z]{2})\b/);
    return m ? m[1] : "";
  }

  // The same Wisconsin listing on northernwi.realestate, or "".
  function nwireListingHref() {
    return isListingPage() && listingState() === "WI" ? NWIRE + location.pathname : "";
  }

  // This page's twin on northernwi.realestate, or null when there is none.
  var fromRecords = location.hash === "#isg-rec";
  function nwireEquivalent() {
    var p = location.pathname;
    if (isListingPage()) {
      var h = nwireListingHref();
      return h ? { href: h, label: "View this listing on" } : null;
    }
    if (p === "/" || p === "") return { href: NWIRE + "/", label: "Visit" };
    // Searches keep their filters: the query string (condition, sort,
    // page, map) carries over as-is, since both sites read the same Lofty
    // parameters. A search scoped outside Wisconsin has no twin.
    var place = searchPlace();
    if (place) return { href: NWIRE + place.path + location.search, label: "Browse " + place.name + " homes on" };
    if (/^\/(sold-listing|listing)\/?$/.test(p)) {
      var c = new URLSearchParams(location.search).get("condition") || "";
      if (/,\s*(?!WI\b)[A-Z]{2}\b/.test(c)) return null;
      return { href: NWIRE + p + location.search, label: c && c !== "{}" ? "View this search on" : "Browse homes on" };
    }
    return null;
  }

  // Phones share through the device's own share sheet; hand it the
  // northernwi.realestate address too.
  if (navigator.share && !navigator.share.__isg) {
    var nativeShare = navigator.share.bind(navigator);
    var isgShare = function (d) {
      var href = nwireListingHref();
      if (href && d && typeof d === "object") {
        d = Object.assign({}, d);
        if (d.url) d.url = href;
        if (d.text) d.text = String(d.text).replace(OWN_HOST, NWIRE);
      }
      return nativeShare(d);
    };
    isgShare.__isg = true;
    try { navigator.share = isgShare; } catch (e) { /* read-only in some browsers */ }
  }

  // Same-water line (step 18). One count request per listing page, kept for
  // the page's life; Lofty re-renders the page, so the line is re-inserted
  // from the stored result rather than fetched again. Fails silent.
  var waterCache = {};
  // The white northernwi.realestate button sits beside the breadcrumb when
  // there is room ("isg-tuck": the water line tucks under the breadcrumb);
  // otherwise it goes below the water line on its own row. Measured from
  // widths, since the water line itself forces a new row.
  function waterTuck(crumbs) {
    var nw = crumbs.querySelector(":scope > .isg-nwire");
    var parts = crumbs.querySelectorAll(":scope > :not(.isg-nwire):not(.isg-water)");
    var fits = false;
    if (nw && parts.length && window.innerWidth >= 768) {
      var used = parts[parts.length - 1].getBoundingClientRect().right - parts[0].getBoundingClientRect().left;
      fits = used + nw.getBoundingClientRect().width + 24 <= crumbs.clientWidth;
    }
    if (crumbs.classList.contains("isg-tuck") !== fits) crumbs.classList.toggle("isg-tuck", fits);
    // two lines only while the water line shows (a lake map hides it)
    var water = crumbs.querySelector(":scope > .isg-water");
    var two = !!water && water.offsetHeight > 0;
    if (crumbs.classList.contains("isg-two") !== two) crumbs.classList.toggle("isg-two", two);
  }

  // Water names and northernwi.realestate water guides. The lookup module
  // (ISGWaterName, prepended to this file) turns the feed's Body of Water
  // value into DNR's own name using the listing's coordinates; WATER_DATA
  // holds its tiles and water-pages.json (WBIC -> guide path and name), in the
  // public data repo, pinned to a commit.
  var WATER_DATA = "https://cdn.jsdelivr.net/gh/ISGRE715/northernwi-realestate-site@79f29746ed7c1bf602803bd27a3383f3b454c196/water-names/";
  var waterPages = null;
  function loadWaterPages() {
    if (!waterPages) {
      waterPages = fetch(WATER_DATA + "water-pages.json")
        .then(function (r) { return r.ok ? r.json() : {}; })
        .catch(function () { return {}; });
    }
    return waterPages;
  }
  // {name, page} for a feed value at a point: page is the guide's full
  // northernwi.realestate address when the water has one, else "".
  // A guide's own title wins over DNR's name, so the two sites agree.
  function waterInfo(body, front, lat, lng) {
    return Promise.all([
      window.ISGWaterName.resolve(WATER_DATA + "tiles/", body, front, lat, lng),
      loadWaterPages()
    ]).then(function (r) {
      var pg = r[0].wbic && r[1][r[0].wbic];
      return { name: pg ? pg[1] : r[0].name, page: pg ? NWIRE + pg[0] : "" };
    });
  }
  var JUNK_WATER = /^(unnamed|un-named|none|n\/?a|other|unknown|no|not applicable|-+|[\d\s#-]+|lake|pond|river|creek)(\s+(lake|river|creek|pond|stream))?$/i;

  // The listing's own coordinates, from the page's structured data.
  function listingPoint() {
    var out = null;
    document.querySelectorAll('script[type="application/ld+json"]').forEach(function (s) {
      if (out) return;
      var m = s.textContent.match(/"latitude"\s*:\s*"?(-?[\d.]+)"?\s*,\s*"longitude"\s*:\s*"?(-?[\d.]+)/);
      if (m) out = [Number(m[1]), Number(m[2])];
    });
    return out;
  }

  function waterLine(crumbs) {
    waterTuck(crumbs);   // with or without a water line: the button sits on the breadcrumb's line when it fits
    if (crumbs.querySelector(":scope > .isg-water")) return;
    var key = location.pathname;
    var w = waterCache[key];
    if (w === undefined) {
      var body = "", county = "", front = "";
      document.querySelectorAll(".info-content").forEach(function (r) {
        var t = r.querySelector(".info-title"), d = r.querySelector(".info-data");
        if (!t || !d) return;
        var k = t.textContent.trim().toLowerCase();
        if (k === "body of water" && !body) body = d.textContent.trim();
        if (k === "county" && !county) county = d.textContent.trim();
        if (k === "waterfront description" && !front) front = d.textContent.trim();
      });
      var st = listingState();
      if (!body || !county || !st ||
          JUNK_WATER.test(body)) {
        if (body || county) waterCache[key] = null;   // rows rendered, nothing to link
        return;
      }
      var base = county.replace(/\s+county$/i, "").trim();
      var cond = { location: { county: [base + ", " + st, base + " County, " + st] }, waterbody: [body] };
      var qs = "listingSource=all%20listings&condition=" + encodeURIComponent(JSON.stringify(cond));
      var pt = listingPoint() || [NaN, NaN];
      waterCache[key] = null;
      Promise.all([
        fetch("/api-site/search/realTimeListings?page=1&pageSize=1&" + qs)
          .then(function (r) { return r.ok ? r.json() : null; }),
        waterInfo(body, front, pt[0], pt[1])
      ]).then(function (r) {
        var n = r[0] && Number(r[0].counts);
        var own = /^\/listing-detail\//.test(key) ? 1 : 0;   // an active listing counts itself
        if (!n || n - own < 1) return;
        waterCache[key] = { href: "/listing?" + qs + "&page=1", name: r[1].name };
        schedule();
      }).catch(function () {});
      return;
    }
    if (!w) return;
    var line = document.createElement("div");
    line.className = "isg-water";
    var a = line.appendChild(document.createElement("a"));
    a.href = w.href;
    a.textContent = waterLabel(w.name, crumbs);
    crumbs.appendChild(line);
    waterTuck(crumbs);
  }

  // A water line whose name is also a place in the breadcrumb above it
  // ("Iron River" the river under "Iron River" the town) reads
  // "Iron River (Waterfront)" (owner 2026-12-09, both sites).
  function waterLabel(name, nav) {
    var k = String(name).trim().toLowerCase(), same = false;
    Array.prototype.forEach.call(nav.querySelectorAll("a, span"), function (e) {
      if (!e.closest(".isg-water") && e.textContent.trim().toLowerCase() === k) same = true;
    });
    return same ? name + " (Waterfront)" : name;
  }

  // Search-page water breadcrumb (step 19). Built from the search's own
  // condition: every Water Body value gets its own line under the
  // breadcrumb, once per county searched (one name, "Long", is many lakes),
  // each linking to its northernwi.realestate guide when it has one. Water
  // Body searches lead back to the guides, which search the verified shape,
  // never the other way (owner 2026-11-22).
  var scrumbCache = {};
  function waterKey(c) {
    var wb = (c && (c.waterbody || c.waterBody)) || [];
    var cs = (c && c.location && c.location.county) || [];
    return JSON.stringify([wb, cs]);
  }
  function countyBases(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (v) {
      var m = String(v).match(/^(.+?)(\s+County)?,\s*([A-Z]{2})$/);
      if (!m) return;
      var k = m[1].trim() + "|" + m[3];
      if (!seen[k]) { seen[k] = 1; out.push({ base: m[1].trim(), st: m[3] }); }
    });
    return out;
  }
  function searchWaterCrumbs() {
    var head = q(".md-search .search-result-header");
    if (!head || q(".md-search .crumbs")) return;
    var col = head.parentNode, have = col.querySelector(":scope > .isg-scrumbs");
    var c;
    try { c = JSON.parse(new URLSearchParams(location.search).get("condition") || "{}"); } catch (e) { return; }
    var key = location.pathname + "|" + waterKey(c);
    // The crumb lines up with the results header, whose left padding
    // changes between List and Mixed views.
    function alignCrumb(n) { var p = getComputedStyle(head).paddingLeft; if (n.style.paddingLeft !== p) n.style.paddingLeft = p; }
    if (have && have.getAttribute("data-k") === key) { alignCrumb(have); return; }
    if (have) have.remove();
    var wb = ((c && (c.waterbody || c.waterBody)) || []).filter(function (v) { return !JUNK_WATER.test(v); });
    if (!wb.length) return;
    var counties = countyBases(c.location && c.location.county);
    var w = scrumbCache[key];
    if (w === undefined) {
      scrumbCache[key] = null;
      var jobs = [];
      wb.forEach(function (v) {
        (counties.length ? counties : [null]).forEach(function (ct) {
          var loc = ct ? { county: [ct.base + ", " + ct.st, ct.base + " County, " + ct.st] } : (c.location || {});
          jobs.push(fetch("/api-site/search/realTimeListings?page=1&pageSize=20&listingSource=all%20listings&condition=" +
              encodeURIComponent(JSON.stringify({ location: loc, waterbody: [v] })))
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (j) {
              // Prefer a Wisconsin listing: with no county in the search the
              // first result can sit across the line in Minnesota.
              var ls = (j && j.listings) || [];
              var l = ls.filter(function (x) { return x.state === "WI"; })[0] || ls[0];
              if (ct && !l) return null;          // nothing on that water in that county
              return waterInfo(v, "", l ? Number(l.latitude) : NaN, l ? Number(l.longitude) : NaN)
                .then(function (info) { info.st = ct ? ct.st : (l && l.state) || ""; return info; });
            }).catch(function () { return null; }));
        });
      });
      Promise.all(jobs).then(function (r) {
        var seen = {}, lines = [];
        r.forEach(function (x) {
          if (!x) return;
          var k = x.page || x.name;
          if (seen[k]) return;
          seen[k] = 1; lines.push(x);
        });
        scrumbCache[key] = { lines: lines };
        schedule();
      });
      return;
    }
    if (!w || !w.lines.length) return;
    var nav = document.createElement("nav");
    nav.className = "isg-crumbs isg-scrumbs";
    nav.setAttribute("aria-label", "Area");
    nav.setAttribute("data-k", key);
    var sold = isSoldSearch() ? "/sold-listing" : "/listing";
    function countyLink(ct) {
      var a = document.createElement("a");
      a.href = sold + "?listingSource=all%20listings&condition=" + encodeURIComponent(JSON.stringify(
        { location: { county: [ct.base + ", " + ct.st, ct.base + " County, " + ct.st] } }));
      a.textContent = ct.base + " County";
      return a;
    }
    if (counties.length) {
      var st = document.createElement("span"); st.textContent = counties[0].st; nav.appendChild(st);
      var sep = document.createElement("span"); sep.className = "sep"; sep.textContent = "›"; nav.appendChild(sep);
      if (counties.length === 1) nav.appendChild(countyLink(counties[0]));
      else {
        // Several counties share one crumb slot, stacked, none ranked over another.
        var slot = document.createElement("span"); slot.className = "isg-stack";
        counties.forEach(function (ct) { slot.appendChild(countyLink(ct)); });
        nav.appendChild(slot);
      }
    }
    w.lines.forEach(function (x) {
      var line = document.createElement("div");
      line.className = "isg-water";
      var link = x.st === "WI" && x.page;
      var el = line.appendChild(document.createElement(link ? "a" : "span"));
      if (link) el.href = x.page;
      el.textContent = waterLabel(x.name, nav);
      nav.appendChild(line);
    });
    alignCrumb(nav);
    col.insertBefore(nav, head);
  }

  function isSoldSearch() { return /^\/sold-listing(\/|$)/.test(location.pathname); }

  function soldSwitchHref() {
    var path = location.pathname;
    var qs = new URLSearchParams(location.search);
    ["listingSource", "page", "sort", "listingSort"].forEach(function (k) { qs.delete(k); });
    var c = qs.get("condition");
    if (c) {
      try {
        var o = JSON.parse(c);
        delete o.listingstatus; // for-sale status choices mean nothing on sold results
        qs.set("condition", JSON.stringify(o));
      } catch (e) { /* leave it as Lofty wrote it */ }
    }
    if (isSoldSearch()) path = path.replace(/^\/sold-listing/, "") || "/listing";
    else path = "/sold-listing" + (path === "/listing" ? "" : path);
    var s = qs.toString();
    return path + (s ? "?" + s : "");
  }

  // The place a search is scoped to: Lofty's breadcrumb ("WI > Ashland" ->
  // { name: "Ashland", path: "/WI/Ashland" }; ZIPs alike), or, on pages Lofty
  // gives no breadcrumb (county results), the address itself
  // (/WI/Douglas-County -> "Douglas County").
  var FILTER_KEEP = {
    "Price": 1, "Beds": 1, "Baths": 1, "Listing Status": 1, "Property Type": 1,
    "Days On Site": 1, "SqFt": 1, "Lot Size": 1, "Water Front Y/N": 1,
    "Water Body": 1, "Keyword": 1
  };
  var FILTER_LABELS = ".title_mid, label.select-text > span, .select-button-group-label, .checkbox-li span.label";
  function hideFilters() {
    document.querySelectorAll(".section-box").forEach(function (box) {
      var shown = 0, seen = 0;
      box.querySelectorAll(FILTER_LABELS).forEach(function (l) {
        var w = l;
        while (w.parentElement && w.parentElement !== box && !w.parentElement.classList.contains("section")) w = w.parentElement;
        if (w === l && l.closest(".checkbox-li")) w = l.closest(".checkbox-li");
        seen++;
        var keep = !!FILTER_KEEP[l.textContent.trim()];
        if (keep) shown++;
        var want = keep ? "" : "none";
        if (w.style.display !== want) w.style.display = want;
      });
      var boxWant = seen && !shown ? "none" : "";
      if (box.style.display !== boxWant) box.style.display = boxWant;
    });
  }

  // A search on one water whose guide exists on northernwi.realestate: the
  // button points at that guide (owner 2026-11-22: steer Water Body searches
  // back to the guides). Read off the water crumb this file builds.
  function waterPlace() {
    var lines = document.querySelectorAll(".md-search .isg-scrumbs > .isg-water");
    if (lines.length !== 1) return null;
    var a = lines[0].querySelector("a[href]");
    return a ? { name: a.textContent.trim(), href: a.getAttribute("href") } : null;
  }

  // Distinct places a search covers, from the location chips and the URL
  // condition. One county under both feed spellings counts once.
  function placeCount() {
    var seen = {};
    function add(kind, v) {
      var s = String(v).trim().toLowerCase();
      if (kind === "county") s = s.replace(/\s+county(?=,|$)/, "");
      if (s) seen[kind + "|" + s] = 1;
    }
    document.querySelectorAll(".md-search .ai-tag-item").forEach(function (t) {
      var m = t.textContent.trim().match(/^(City|County|Zip[^:]*|Postal[^:]*)\s*:\s*(.+)$/i);
      if (m) add(/^c(ity)$/i.test(m[1]) ? "city" : /^county$/i.test(m[1]) ? "county" : "zip", m[2]);
    });
    try {
      var loc = JSON.parse(new URLSearchParams(location.search).get("condition") || "{}").location || {};
      (loc.city || []).forEach(function (v) { add("city", v); });
      (loc.county || []).forEach(function (v) { add("county", v); });
      (loc.zipCode || loc.zip || []).forEach(function (v) { add("zip", v); });
    } catch (e) {}
    return Object.keys(seen).length;
  }

  function searchPlace() {
    var crumbs = Array.prototype.map.call(
      document.querySelectorAll(".md-search .crumbs .crumb_inner"),
      function (c) { return c.textContent.trim(); });
    var name = crumbs.length >= 2 && crumbs[0] === "WI" ? crumbs[crumbs.length - 1] : "";
    if (!name) {
      var m = location.pathname.match(/^(?:\/sold-listing)?\/WI\/([^\/]+)\/?$/);
      if (m) name = decodeURIComponent(m[1]).replace(/-/g, " ");
    }
    if (!name) return null;
    return { name: name, path: "/WI/" + name.replace(/\s+/g, "-") };
  }


  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; tick(); });
  }

  tick();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", tick);
  setInterval(tick, 1000);
})();

/* ISG: Request a Tour date strip (phones) and booking rules (all screens).
   Strip: the centre day is the selected date, full size and navy; neighbours
   keep all their text at a slightly smaller scale.
   Rules (owner 2026-11-28): the form opens three days out, so the strip sits
   balanced with days on both sides, never today; a tour under 24 hours away shows a red short-notice line;
   a future day starts at 10:00AM instead of Lofty's 12:00AM. */
(function(){
  var TILE=80, PITCH=88, STEP=PITCH, MIN=0.86;
  var MONTHS={jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11};
  var NOTE="Short notice: we will do our best, but many listings need extra time to approve a showing.";
  function ease(t){return 1-Math.pow(1-t,3);}
  function closeness(d){d=Math.abs(d);return d>=1?0:(1+Math.cos(Math.PI*d))/2;}
  /* days from today for a date tile ("Sat 28 Nov") */
  function daysOut(s){
    var day=s.querySelector('.date-day'), mon=s.querySelector('.month');
    if(!day||!mon)return null;
    var m=MONTHS[mon.textContent.trim().slice(0,3).toLowerCase()], d=parseInt(day.textContent,10);
    if(m==null||!d)return null;
    var now=new Date(), t=new Date(now.getFullYear(),now.getMonth(),now.getDate());
    var x=new Date(now.getFullYear(),m,d);
    if(x<t-1000*86400*31)x=new Date(now.getFullYear()+1,m,d);
    return Math.round((x-t)/86400000);
  }
  /* hours from now to the tile date at a start time like "9:00AM" */
  function hoursOut(n,label){
    var m=/^(\d{1,2}):(\d{2})(AM|PM)$/i.exec((label||"").trim());
    if(n==null||!m)return null;
    var h=Number(m[1])%12+(m[3].toUpperCase()==="PM"?12:0), now=new Date();
    var t=new Date(now.getFullYear(),now.getMonth(),now.getDate()+n,h,Number(m[2]));
    return (t-now)/3600000;
  }
  function firstAllowed(slides){
    for(var i=0;i<slides.length;i++){var n=daysOut(slides[i]);if(n!=null&&n>=3)return i;}
    return 0;
  }
  function init(sw,start){
    if(!sw||sw.__isgWheel)return; var el=sw.el, wrap=sw.wrapperEl;
    var slides=[].slice.call(wrap.querySelectorAll('.swiper-slide'));
    if(!slides.length)return;
    sw.__isgWheel=true; sw.allowTouchMove=false; sw.params.allowTouchMove=false;
    el.classList.add('isg-wheel');
    var p=start, anim=null;
    function render(){
      var C=el.clientWidth/2;
      slides.forEach(function(s,i){
        var d=i-p, k=closeness(d), sc=MIN+(1-MIN)*k, x=C+d*PITCH;
        var st=s.style;
        st.setProperty('width',TILE+'px','important');
        st.setProperty('transform','translateX('+(x-TILE/2)+'px) scale('+sc+')','important');
        var on=Math.abs(d)<0.5;
        st.setProperty('background-color',on?'#0c0f24':'#eeeeee','important');
        st.setProperty('color',on?'#fff':'#111','important');
        st.visibility=Math.abs(x-C)>C+TILE?'hidden':'';
      });
      var box=el.parentElement, pv=box.querySelector('.booking-prev'), nx=box.querySelector('.booking-next');
      if(pv)pv.classList.toggle('disabled',p<=0.01);
      if(nx)nx.classList.toggle('disabled',p>=slides.length-1.01);
    }
    function clamp(v){return Math.max(0,Math.min(slides.length-1,v));}
    function go(target,pick){
      target=clamp(Math.round(target)); cancelAnimationFrame(anim);
      var from=p, t0=performance.now(), dur=Math.min(520,220+Math.abs(target-from)*90);
      (function tick(now){
        var t=Math.min(1,(now-t0)/dur); p=from+(target-from)*ease(t); render();
        if(t<1)anim=requestAnimationFrame(tick);
        else if(pick&&!slides[target].classList.contains('selected')){slides[target].__isgSynth=true;slides[target].click();}
      })(t0);
    }
    /* drag */
    var startX=null, startP=0, moved=false, quietUntil=0, lastX=0, lastT=0, vel=0;
    el.addEventListener('pointerdown',function(e){cancelAnimationFrame(anim);startX=lastX=e.clientX;lastT=performance.now();startP=p;moved=false;vel=0;},{passive:true});
    window.addEventListener('pointermove',function(e){
      if(startX==null)return; var dx=e.clientX-startX; if(Math.abs(dx)>4)moved=true;
      var now=performance.now(); vel=(e.clientX-lastX)/Math.max(1,now-lastT); lastX=e.clientX; lastT=now;
      p=clamp(startP-dx/STEP); render();
    },{passive:true});
    window.addEventListener('pointerup',function(){
      if(startX==null)return; startX=null; if(!moved)return; moved=false; quietUntil=performance.now()+350;
      go(p-vel*120/STEP,true);
    });
    /* a tap on a tile glides it to the centre; a drag never counts as a tap */
    el.addEventListener('click',function(e){
      var s=e.target.closest('.swiper-slide'); if(!s)return;
      if(s.__isgSynth){s.__isgSynth=false;return;}
      if(performance.now()<quietUntil){e.stopPropagation();e.preventDefault();return;}
      go(slides.indexOf(s),false);
    },true);
    /* arrows step one day */
    var box=el.parentElement;
    [['.booking-prev',-1],['.booking-next',1]].forEach(function(a){
      var b=box.querySelector(a[0]); if(!b)return;
      b.addEventListener('click',function(e){e.stopPropagation();e.preventDefault();go(p+a[1],true);},true);
    });
    /* swiper rewrites slide widths on update and resize; draw again after it */
    ['update','resize','setTranslate','slideChange','transitionEnd'].forEach(function(ev){sw.on(ev,function(){requestAnimationFrame(render);});});
    render();
  }
  /* set Lofty's start time without showing its picker */
  function setStart(box,label){
    var s=box.querySelector('.start-time'); if(!s||s.__isgBusy)return;
    var cur=s.querySelector('.label'); if(!cur||cur.textContent.trim()===label)return;
    s.__isgBusy=true; document.documentElement.classList.add('isg-silent');
    s.querySelector('.select-display').click();
    setTimeout(function(){
      var li=[].filter.call(s.querySelectorAll('.modal-options li'),function(l){return l.textContent.trim()===label;})[0];
      if(li)li.click();
      else{var x=s.querySelector('.modal-header .icon-close');if(x)x.click();}
      setTimeout(function(){document.documentElement.classList.remove('isg-silent');s.__isgBusy=false;},50);
    },0);
  }
  function rules(box){
    var slides=[].slice.call(box.querySelectorAll('.booking-date-content .swiper-slide'));
    if(!slides.length)return;
    var sel=slides.filter(function(s){return s.classList.contains('selected');})[0];
    if(!box.__isgDefault){
      box.__isgDefault=true;
      var a=firstAllowed(slides);
      if(sel&&slides.indexOf(sel)<a){box.__isgStart=a;slides[a].click();return;}
    }
    var n=sel?daysOut(sel):null;
    var wrapEl=box.querySelector('.booking-date-wrap');
    var note=box.querySelector('.isg-short-notice');
    if(wrapEl&&!note){note=document.createElement('p');note.className='isg-short-notice';note.textContent=NOTE;wrapEl.parentNode.insertBefore(note,wrapEl.nextSibling);}
    var lab=box.querySelector('.start-time .label');
    /* under 24 hours away; with no time picker (desktop card), today and tomorrow count */
    var hrs=lab?hoursOut(n,lab.textContent):null;
    if(note){var show=hrs!=null?hrs<24:(n!=null&&n<=1);if(note.classList.contains('on')!==show)note.classList.toggle('on',show);}
    if(n!=null&&n>=1&&lab&&lab.textContent.trim()==='12:00AM')setStart(box,'10:00AM');
  }
  var queued=false;
  function scan(){
    queued=false;
    var mobile=document.body.classList.contains('mobile');
    if(mobile){
      var h=document.querySelector('.request-tour-pop .schedule-title>span:first-child');
      if(h&&!h.hasAttribute('data-isg')){if(h.textContent.trim()==='REQUEST A TOUR')h.textContent='Request a Tour';h.setAttribute('data-isg','');}
    }
    document.querySelectorAll('.detail-schedule-container').forEach(function(box){
      if(!box.offsetWidth)return;
      rules(box);
      if(!mobile||!box.closest('.request-tour-pop'))return;
      var c=box.querySelector('.booking-date-content');
      if(c&&c.swiper&&c.offsetWidth&&!c.swiper.__isgWheel){
        var sl=[].slice.call(c.querySelectorAll('.swiper-slide'));
        var i=box.__isgStart!=null?box.__isgStart:sl.findIndex(function(s){return s.classList.contains('selected');});
        init(c.swiper,i<0?0:i);
      }
    });
  }
  /* run as soon as Lofty draws the popup, so its own layout never shows */
  new MutationObserver(function(){if(!queued){queued=true;requestAnimationFrame(scan);}}).observe(document.documentElement,{childList:true,subtree:true,characterData:true});
  setInterval(scan,500);
})();

/* ISG: tour form agent title (owner 2026-11-28). "Listing Agent" when the agent on the form lists this property,
   otherwise "Buyer Agent". Match: the listing's MLS agent id against the team's ids, then Lofty's own flag,
   then the "Listed by" name (last name plus first name or its first three letters). Also moves email and
   phone onto one line, and keeps Lofty's pinned desktop tour card aligned and clear of the top bar. */
(function(){
  var TEAM_IDS={"alexander dempsey":["ADEMPSEY","LSAADempsey","43455","218725","147043864","113728"],"dave shaffer":["DAVSHA"]};
  function words(t){return (t||'').toLowerCase().replace(/[^a-z\s'-]/g,' ').split(/\s+/).filter(Boolean);}
  function nameMatch(name,listed){var n=words(name);if(n.length<2)return false;var w=words(listed),first=n[0],last=n[n.length-1];if(w.indexOf(last)<0)return false;return w.some(function(x){return x===first||(first.length>=3&&x.slice(0,3)===first.slice(0,3));});}
  function listingInfo(){try{var md=window.$pinia.state._rawValue.page.moduleData;for(var i=0;i<md.length;i++){var d=md[i]&&md[i].data&&md[i].data.listingDetail;if(d&&d.info)return d.info;}}catch(e){}return null;}
  /* Licensed states (Alex 2026-12-27). An agent is named on the tour form only when the listing is in a state
     that agent is licensed in. States come from the agent's own Lofty profile (License ID rows: the state goes
     in the Label, "WI" or "Wisconsin"); LICENSED below is used only while a profile names no state. Fail safe:
     site.css hides the agent until data-isg-lic is "1", so an unknown state, an unknown agent or a script that
     never loads shows no agent. Never turn that round. */
  var LICENSED={"alexander dempsey":["WI","AZ"],"dave shaffer":["WI"],"giselle smith":["WI"]};
  var STATES={AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming'};
  /* the one state a text names, or ''. Codes count only in capitals ("or", "in" and "me" are words);
     West Virginia is not Virginia; a text naming two states names none. */
  function stateOf(t){
    t=String(t||'');var hit={},low=' '+t.toLowerCase().replace(/[^a-z]+/g,' ')+' ';
    Object.keys(STATES).sort(function(a,b){return STATES[b].length-STATES[a].length;}).forEach(function(c){
      var n=' '+STATES[c].toLowerCase()+' ';if(low.indexOf(n)>-1){hit[c]=1;low=low.split(n).join(' ');}
    });
    (t.match(/\b[A-Z]{2}\b/g)||[]).forEach(function(c){if(STATES[c])hit[c]=1;});
    var k=Object.keys(hit);return k.length===1?k[0]:'';
  }
  /* states on the Lofty profile of the agent with this name, wherever the page data holds that profile */
  function profileStates(key){
    var out=[],seen=[],n=0,pg;
    try{pg=window.$pinia.state._rawValue.page;}catch(e){return out;}
    (function walk(o,d){
      if(!o||typeof o!=='object'||d>6||n++>4000||seen.indexOf(o)>-1)return;seen.push(o);
      if(Array.isArray(o.licenses)&&words((o.firstName||'')+' '+(o.lastName||'')).join(' ')===key){
        o.licenses.forEach(function(l){
          var st=stateOf(l&&typeof l==='object'?Object.keys(l).filter(function(k){return typeof l[k]==='string';}).map(function(k){return l[k];}).join(' '):l);if(st&&out.indexOf(st)<0)out.push(st);
        });
      }
      Object.keys(o).forEach(function(k){var v=o[k];if(v&&typeof v==='object')walk(v,d+1);});
    })(pg&&pg.page,0);
    return out;
  }
  var licCache={};
  function licensedIn(key,state){
    if(!key||!state)return false;
    if(!licCache[key]){var p=profileStates(key);licCache[key]=p.length?p:(LICENSED[key]||[]);}
    return licCache[key].indexOf(state)>-1;
  }
  function roles(){
    var cards=document.querySelectorAll('.schedule-agent-info');if(!cards.length)return;
    var info=listingInfo(),state=info?stateOf(info.state):'';
    cards.forEach(function(a){
      var nm=a.querySelector('.agent-name'),ok=!!nm&&licensedIn(words(nm.textContent).join(' '),state);
      if(a.getAttribute('data-isg-lic')!==(ok?'1':'0'))a.setAttribute('data-isg-lic',ok?'1':'0');
      var r=a.previousElementSibling;if(!ok&&r&&r.classList.contains('isg-agent-role'))r.remove();
    });
    var lb=document.querySelector('.mls-provided');
    var listed=(info&&info.agentName)||(lb?lb.textContent.replace(/^\s*Listed by\s*/i,''):'');
    var lid=info&&info.agentId?String(info.agentId):'';
    if(!listed&&!lid)return;
    cards.forEach(function(a){
      var nm=a.querySelector('.agent-name');if(!nm||a.getAttribute('data-isg-lic')!=='1')return;
      var key=words(nm.textContent).join(' ');
      var lister=(info&&info.listingAgentYN===true)||(lid&&(TEAM_IDS[key]||[]).indexOf(lid)>-1)||nameMatch(nm.textContent,listed);
      var label=lister?'Listing Agent':'Buyer Agent';
      var role=a.previousElementSibling;
      if(!role||!role.classList.contains('isg-agent-role')){role=document.createElement('p');role.className='isg-agent-role';a.parentNode.insertBefore(role,a);}
      if(role.textContent!==label)role.textContent=label;
      var em=a.querySelector('a.email'),ph=a.querySelector('a.phone'),box=a.querySelector('.info');
      if(em&&em.textContent!=='Email')em.textContent='Email';
      if(em&&ph&&box){var row=box.querySelector('.isg-agent-contact');if(!row){row=document.createElement('div');row.className='isg-agent-contact';box.appendChild(row);}if(em.parentNode!==row){row.appendChild(em);row.appendChild(ph);}}
    });
  }
  /* The same rule for every other place a listing or sold page names an agent (Alex 2026-12-27, "it can't be
     showing me ..."): the contact form's agent, the agent on the sold page's estimate box, the Call buttons and
     the tab title. site.css hides them until data-isg-lic is "1". The consent wording under the forms is legal
     text and stays as Lofty writes it. The forms themselves keep working. */
  function siteAgent(){try{var a=window.$pinia.state._rawValue.page.page.agentCreator;return words((a.firstName||'')+' '+(a.lastName||'')).join(' ');}catch(e){return '';}}
  function mark(e,ok){var v=ok?'1':'0';if(e.getAttribute('data-isg-lic')!==v)e.setAttribute('data-isg-lic',v);}
  function elsewhere(){
    if(!/(^|\s)listing-detail(-sold)?(\s|$)/.test(document.body.className))return;
    var info=listingInfo(),state=info?stateOf(info.state):'',site=siteAgent();
    document.querySelectorAll('.md-form .info-agent,.est-request-container .agent-info').forEach(function(a){
      var nm=a.querySelector('.name,.agent-name');mark(a,!!nm&&licensedIn(words(nm.textContent).join(' '),state));
    });
    document.querySelectorAll('.detail-bottom-menu .phone,a.isg-call').forEach(function(a){mark(a,licensedIn(site,state));});
    if(info&&site&&!licensedIn(site,state)){
      var t=document.title.split(/\s+-\s+/),k=t.filter(function(p){return words(p).join(' ')!==site;});
      if(k.length&&k.length<t.length)document.title=k.join(' - ');
    }
  }
  function pin(){
    var c=document.querySelector('.detail-info-right');if(!c||!c.parentElement)return;
    var root=document.documentElement,p=c.parentElement.getBoundingClientRect(),b=0;
    root.style.setProperty('--isg-card-left',(p.right-c.offsetWidth)+'px');
    document.querySelectorAll('.fixed-banner.fixed').forEach(function(bar){var r=bar.getBoundingClientRect();if(r.height&&r.top<=1&&r.bottom>b)b=r.bottom;});
    root.style.setProperty('--isg-card-top',Math.max(100,Math.round(b+16))+'px');
  }
  /* No visible build-up (owner 2026-11-28): the desktop tour card stays blank at its
     final height until Lofty has drawn the dates and the agent title is in, and a
     search map stays hidden until it is on satellite. site.css holds both hidden
     and reveals them anyway after a few seconds. */
  function ready(){
    document.querySelectorAll('.detail-info-right .detail-schedule-container:not([data-isg-ready])').forEach(function(b){
      var t0=b.__isgT0||(b.__isgT0=Date.now()),age=Date.now()-t0;
      var ag=b.querySelector('.schedule-agent-info');
      var roleOk=!ag||ag.getAttribute('data-isg-lic')==='0'||(ag.previousElementSibling&&ag.previousElementSibling.classList.contains('isg-agent-role'));
      if((b.querySelector('.swiper-slide.date')&&roleOk&&(b.__isgStart||age>1500))||age>3000)b.setAttribute('data-isg-ready','1');
    });
    document.querySelectorAll('.site-map.here-map').forEach(function(sm){
      var t0=sm.__isgT0||(sm.__isgT0=Date.now()),now=Date.now(),b=sm.querySelector('.map-type');
      var done=b&&(b.hasAttribute('data-isg-sat')||!b.classList.contains('hybrid'));
      if(done&&!sm.__isgShowAt)sm.__isgShowAt=now+500;
      var show=(sm.__isgShowAt&&now>=sm.__isgShowAt)||now-t0>6000;
      if(show){if(sm.getAttribute('data-isg-wait')!=='0')sm.setAttribute('data-isg-wait','0');}
      else if(!sm.hasAttribute('data-isg-wait'))sm.setAttribute('data-isg-wait','1');
    });
  }
  /* Sold pages (owner 2026-11-28): "Listing Agent" and "Selling Agent", never "Listed by", which
     implies the listing agent did not sell it (in Wisconsin the listing agent can also be the
     selling agent without being the buyer's agent). MLS data is never hidden or replaced (owner
     2026-12-22, "you cant fuck with mls data nonmember stays"). Selling agent, first that applies:
       1. the name the MLS sends, as sent, "Nonmember" included;
       2. the listing agent, when the selling id is the listing agent's (Northwest Wisconsin
          sends an id only);
       3. one of our MLS ids;
       4. Lofty's own "Bought with" text;
       5. only when the MLS sends nothing at all about the selling side: our own sale, by address
          and close date in our-sales.json (built from eXp and FUB closings).
     All-caps MLS names are re-cased with the ISG proper-case table (names section). */
  var TEAM_NAMES={"alexander dempsey":["Alexander J Dempsey","eXp Realty, LLC- WI"],"dave shaffer":["Dave Shaffer","eXp Realty, LLC- WI"],"giselle smith":["Giselle Smith","eXp Realty, LLC- WI"]};
  var OUR_CODES={a:"alexander dempsey",d:"dave shaffer",g:"giselle smith"};
  var OUR_SALES=null;
  (function(){try{fetch('https://cdn.jsdelivr.net/gh/ISGRE715/idx-inter-state-realestate@main/our-sales.json').then(function(r){return r.ok?r.json():{};}).then(function(j){OUR_SALES=j||{};}).catch(function(){OUR_SALES={};});}catch(e){OUR_SALES={};}})();
  var SUF={street:'st',avenue:'ave',road:'rd',drive:'dr',lane:'ln',court:'ct',highway:'hwy',county:'cty',cth:'cty',co:'cty'};
  var DIRS={n:1,s:1,e:1,w:1,ne:1,nw:1,se:1,sw:1,north:1,south:1,east:1,west:1};
  function saleKey(street,city){
    var t=String(street||'').toLowerCase().replace(/-/g,' ').replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(Boolean);
    if(!t.length)return null;var m=t[0].match(/^([a-z]?)(\d+)([a-z]?)$/);
    if(!m||t[0].indexOf('x')>-1||/^0+$/.test(m[2]))return null;
    var rest=t.slice(1).filter(function(w){return !DIRS[w];});if(!rest.length)return null;
    return m[2]+'|'+(SUF[rest[0]]||rest[0])+'|'+String(city||'').toLowerCase().trim();
  }
  /* names section of the proper-case table (ISG Supervisor/Authoritative/context/proper-case.team.json) */
  var NC_EXACT={'EXP':'eXp','RE/MAX':'RE/MAX'};
  var NC_UPPER=' LLC LLP RE CLC JWP LOL WI US PO II III IV VI VII VIII IX XI XII ';
  var NC_LOWER=' AND OF ';
  function ncWord(w,first){
    var m=w.match(/^([^A-Za-z0-9]*)(.*?)([^A-Za-z0-9/]*)$/),pre=m[1],core=m[2],post=m[3];if(!core)return w;
    var U=core.toUpperCase(),out;
    if(NC_EXACT[U])out=NC_EXACT[U];
    else if(NC_UPPER.indexOf(' '+U+' ')>-1)out=U;
    else if(!first&&NC_LOWER.indexOf(' '+U+' ')>-1)out=U.toLowerCase();
    else if(U.length===1)out=U;
    else if(/\d/.test(U))out=U;
    else out=U.split('-').map(function(p){
      if(p.length>3&&p.slice(0,2)==='MC')return 'Mc'+p[2]+p.slice(3).toLowerCase();
      return p.split("'").map(function(q,i){if(!q)return q;if(i>0&&q==='S')return 's';return q[0]+q.slice(1).toLowerCase();}).join("'");
    }).join('-');
    return pre+out+post;
  }
  function nameCase(s){s=String(s||'').trim();if(!s||s!==s.toUpperCase())return s.replace(/\bEXP\b|\bExp(?= Realty)/g,'eXp');return s.split(/\s+/).map(function(w,i){return ncWord(w,i===0);}).join(' ');}
  function soldInfo(){try{var md=window.$pinia.state._rawValue.page.moduleData;for(var i=0;i<md.length;i++){var d=md[i]&&md[i].data&&md[i].data.listingDetail;if(d&&d.info&&('sellingAgentId' in d.info||d.info.agentName))return d.info;}}catch(e){}return null;}
  function esc(t){var d=document.createElement('div');d.textContent=t;return d.innerHTML;}
  function agLine(label,name,office){return '<span class="isg-ag-line">'+label+': '+esc(nameCase(name))+(office?'<span class="isg-dot">•</span>'+esc(nameCase(office)):'')+'</span>';}
  function soldAgents(){
    if(!document.body.classList.contains('listing-detail-sold')||OUR_SALES===null)return;
    var info=soldInfo();
    document.querySelectorAll('.md-sold-detail .mls-provided').forEach(function(p){
      if(p.closest('.isg-provided'))return; // the phone copy follows the original
      var raw=p.textContent.replace(/\s+/g,' ').trim();
      if(!raw||p.querySelector('.isg-ag-line'))return;
      var m=raw.match(/Bought with\s*(.+)$/i),said=m&&m[1].split(/\s*•\s*/);if(m)raw=raw.slice(0,m.index).trim();
      var parts=raw.replace(/^Listed by\s*/i,'').split(/\s*•\s*/);
      var lname=(info&&info.agentName)||parts[0],loff=(info&&info.agentOrganizationName)||parts[1]||'';
      var html=agLine('Listing Agent',lname,loff);
      var sid=info&&info.sellingAgentId?String(info.sellingAgentId):'',lid=info&&info.agentId?String(info.agentId):'';
      var sell=null;
      if(info&&info.sellingAgentName)sell=[info.sellingAgentName,info.sellingAgentOrgName||''];
      if(!sell&&sid&&lid&&sid.toLowerCase()===lid.toLowerCase())sell=[lname,loff];
      if(!sell&&sid)for(var t in TEAM_IDS){if(TEAM_IDS[t].indexOf(sid)>-1&&TEAM_NAMES[t]){sell=TEAM_NAMES[t];break;}}
      if(!sell&&said)sell=[said[0],said.slice(1).join(' • ')];
      if(!sell&&!sid){
        var k=info&&saleKey(info.streetAddress||info.address,info.city),ours=k&&OUR_SALES[k];
        /* same address and a close date within 45 days of ours, so an older sale of ours at that address never claims a later one */
        if(ours&&ours[1]&&info.soldDate&&Math.abs(Date.parse(ours[1])-info.soldDate)>45*864e5)ours=null;
        if(ours)sell=TEAM_NAMES[OUR_CODES[ours[0]]]||null;
      }
      if(sell)html+=agLine('Selling Agent',sell[0],sell[1]);
      p.innerHTML=html;
    });
  }
  function tick(){roles();elsewhere();pin();ready();soldAgents();}
  addEventListener('resize',pin);addEventListener('scroll',pin,{passive:true});
  setInterval(tick,150);document.addEventListener('DOMContentLoaded',tick);tick();
})();

/* ISG: the Listing Status chip names the buttons the visitor chose (Active, Coming Soon, Contingent,
   Pending), not every MLS value behind them (owner 2026-11-28) */
(function(){
  var FAM={'active':'Active','back on market':'Active','back+on+market':'Active','reactivated':'Active','price changed':'Active','offer show':'Active',
    'coming soon':'Coming Soon','coming+soon':'Coming Soon',
    'active under contract':'Contingent','contingent':'Contingent','offer bump':'Contingent','pending':'Pending',
    'sold':'Sold','[sold]':'Sold','hold':'Hold'};
  var ORDER=['Active','Coming Soon','Contingent','Pending','Sold','Hold'];
  function fix(){
    document.querySelectorAll('.ai-tag-item-text').forEach(function(t){
      var s=t.textContent,m=s.match(/^\s*Listing Status:\s*(.*)$/);if(!m)return;
      var got={},other=[];m[1].split(/\s*,\s*/).forEach(function(v){var f=FAM[v.toLowerCase()];if(f)got[f]=1;else if(v)other.push(v);});
      var out='Listing Status: '+ORDER.filter(function(f){return got[f];}).concat(other).join(', ');
      if(s!==out){t.textContent=out;t.title=out;}
    });
  }
  setInterval(fix,150);
})();

/* ISG: links to northernwi.realestate say they came from this site (owner 2026-12-13, "Be thorough").
   Lofty marks its outbound links noreferrer, so Google Analytics on northernwi.realestate counted
   these visits as Direct. Every link to the main site gets utm tags the moment it is pressed (mouse,
   touch, keyboard, long-press, middle click), so the code above that keeps resetting hrefs still works.
   The tags are appended as text, never rebuilt through URLSearchParams, so the Lofty condition JSON in a
   search link keeps its exact encoding. Share links are left alone: they leave with the visitor.
   utm_content says which link: menu, banner, search-button, listing-button, water-guide, lake-map,
   signup-popup, footer or page-link. */
(function(){
  var HOST=/^(www\.)?northernwi\.realestate$/i;
  var TAGS='utm_source=idx.inter-state.realestate&utm_medium=referral&utm_campaign=idx-site&utm_content=';
  function area(a){
    if(a.closest('.isg-pop-nwire'))return 'signup-popup';
    if(a.classList.contains('isg-nwire-listing'))return 'listing-button';
    if(a.closest('.isg-dm'))return 'lake-map';
    if(a.closest('.isg-water'))return 'water-guide';
    if(a.classList.contains('isg-nwire'))return 'search-button';
    if(a.closest('.md-footer'))return 'footer';
    if(a.closest('.main-menu,.md-header,header,nav'))return 'menu';
    if(a.closest('[class*=banner]'))return 'banner';
    return 'page-link';
  }
  function tag(e){
    var a=e.target&&e.target.closest&&e.target.closest('a[href]');
    if(!a||a.classList.contains('share-item')||a.closest('.share-btn,.popper'))return;
    var h=a.getAttribute('href')||'',host;
    try{host=new URL(h,location.href).hostname;}catch(x){return;}
    if(!HOST.test(host)||/[?&]utm_source=/.test(h))return;
    var i=h.indexOf('#'),hash=i<0?'':h.slice(i),base=i<0?h:h.slice(0,i);
    a.setAttribute('href',base+(base.indexOf('?')<0?'?':'&')+TAGS+area(a)+hash);
  }
  ['pointerdown','mousedown','touchstart','keydown','contextmenu','focusin','auxclick'].forEach(function(t){
    document.addEventListener(t,tag,{capture:true,passive:true});
  });
})();

/* ISG: lake depth maps above Key Details on listing and sold pages (owner 2026-12-22). The maps, the lake
   files and the code are the ones northernwi.realestate uses, in its repo, pinned to a commit: to bring over
   newer maps, change the commit and the file name together. Links on a map go to northernwi.realestate. */
(function(){
  if(!/^\/(listing-detail|sold-listing\/detail)\//.test(location.pathname))return;
  var s=document.createElement('script');
  s.async=true;
  s.src='https://cdn.jsdelivr.net/gh/ISGRE715/northernwi-realestate-site@7e37168240e3e69761c4857c6d1b9bac2eb5983f/js/isg-depth-ef68dabb.js';
  document.head.appendChild(s);
})();

/* ISG: lot maps above Key Details on listing and sold pages in our seven subdivisions (Alex 2026-12-29). Same file as
   northernwi.realestate, in its repo under src/lot-card, pinned to a commit: change the commit and the file name together,
   on both sites the same day. A lake map stays first, the lot map goes under it. */
(function(){
  if(!/^\/(listing-detail|sold-listing\/detail)\//.test(location.pathname))return;
  var s=document.createElement('script');
  s.async=true;
  s.src='https://cdn.jsdelivr.net/gh/ISGRE715/northernwi-realestate-site@d9257689b096d44c367da1379f2c7894a0d16b47/js/isg-lot-card-673575fa.js';
  document.head.appendChild(s);
})();

/* ISG: What's Nearby (in place of Lofty's Amenities & Attractions) and the one-page print sheet, on listing and sold
   pages (owner 2026-12-22, "Let's get these on idx.isg as well"). The code is the one northernwi.realestate uses, in its
   repo under src/listing-more, pinned to a commit: to bring over a newer build, change the commit and the file name
   together. The map key is set in Lofty's Script box, never here; without it Lofty's own section stays. */
(function(){
  if(!/^\/(listing-detail|sold-listing\/detail)\//.test(location.pathname))return;
  var s=document.createElement('script');
  s.async=true;
  s.src='https://cdn.jsdelivr.net/gh/ISGRE715/northernwi-realestate-site@3089ae839f2181bf19b3e5f24413899291cf3cc4/js/isg-listing-more-idx-ff7417dc.min.js';
  document.head.appendChild(s);
})();

/* ISG: first screen of listing and sold pages on landscape computer screens (owner 2026-12-22: "adjust to everything above the
   line above key details appears above the fold always"). The photo height is the screen less the header and every line down to
   the rule above Key Details, which sits just below the fold, at most 40% of the width. Styles are the last block of site.css. northernwi.realestate has the
   same rule in its isg-ld-fold block: change the two together. */
(function(){
  if(!/^\/(listing-detail|sold-listing\/detail)\//.test(location.pathname))return;
  var H=document.documentElement,t0=Date.now(),seen=0;
  /* Whole photos, never slices (Alex 2026-12-22: "youre just cropping them to be fucking narrow"): for this height and width pick the
     arrangement of the page's photos that leaves each one closest to its own 3 to 2 shape. The number is the row's width, in photo
     widths, when nothing is cut. With too few photos to fill the row they sit centered instead of being cut to a strip. */
  var LAY = { 5: { a: 2, c: 2.667, d: 3.5, e: 5 }, 4: { a: 1.667, d: 2.5, e: 4 }, 3: { a: 1.5, e: 3 }, 2: { e: 2 }, 1: { e: 1 } };
  function lay(h, w){
    for (var n = 1; n <= 5; n++) {
      var best = '', gap = 9, k;
      for (k in LAY[n]) { var d = Math.abs(Math.log(w / h / LAY[n][k] / 1.5)); if (d < gap) { gap = d; best = k; } }
      for (k in LAY[n]) H.classList.toggle('isg-l' + n + k, k === best);
      H.style.setProperty('--isg-p' + n, Math.max(0, Math.round((w - 1.8 * h * LAY[n][best]) / 2)) + 'px');
    }
  }
  function put(h,w){
    h=Math.floor(Math.max(120,Math.min(w*0.4,h)));
    H.style.setProperty('--isg-mh',h+'px');
    H.classList.add('isg-ldl');lay(h,w);
  }
  function rest(g,c){
    var b=c.getBoundingClientRect().bottom,line=b+28;
    for(var n=c.nextElementSibling;n;n=n.nextElementSibling){
      var r=n.getBoundingClientRect();
      if(r.height>2){if(r.top>=b&&r.top-b<70)line=r.top;break;}
    }
    return line-2-g.getBoundingClientRect().bottom;
  }
  function fit(){
    var w=window.innerWidth,v=window.innerHeight;
    if(w<992||w<=v||(document.body&&document.body.classList.contains('mobile'))){
      H.classList.remove('isg-ldl','isg-ldc');H.style.removeProperty('--isg-mh');return true;
    }
    var g=document.querySelector('.listing-detail-banner .swiper-pc'),c=document.querySelector('.isg-crumbs');
    if(!g||!c||c.getBoundingClientRect().height<2){
      H.classList.toggle('isg-ldc',v-501<300);put(v-501+(v-501<300?22:0),w);return false;
    }
    H.classList.remove('isg-ldc');
    var top=g.getBoundingClientRect().top+window.scrollY,h=v-top-rest(g,c);
    if(h<300){H.classList.add('isg-ldc');h=v-top-rest(g,c);}
    put(h,w);return true;
  }
  (function loop(){
    if(window.scrollY>40)return;
    if(fit()&&!seen)seen=Date.now();
    if(Date.now()-(seen||t0)<(seen?8000:20000))setTimeout(loop,!seen||Date.now()-seen<1500?50:400);
  })();
  var tm=0;
  window.addEventListener('resize',function(){clearTimeout(tm);tm=setTimeout(fit,80);});
})();

/* ISG: listing and sold photos on computers (Alex 2026-12-27). Lofty shows five photos a page, so the last page held whatever was
   left over, down to one photo. It backs up instead and is always full, as on northernwi.realestate; a click there is moved back by the
   same number so it opens the photo clicked. A listing with fewer than five photos in all gets html.isg-few, and site.css draws a
   blurred copy of its first photo behind them. */
(function(){
  if(!/^\/(listing-detail|sold-listing\/detail)\//.test(location.pathname))return;
  var H=document.documentElement,done=null,t0=Date.now();
  function look(){
    var e=document.querySelector('.listing-detail-banner .swiper-pc'),k=e&&e.__vueParentComponent;
    while(k&&!(k.data&&k.data.pictureTerms))k=k.parent;
    if(!k||k===done)return;
    var T=k.data.pictureTerms,A=k.data.allImages,L=T.length-1;
    if(L<0||!A||!A.length)return;
    var n=T[L].length,back=5-n;
    done=k;
    H.classList.toggle('isg-few',!L&&n<5);
    if(!L){
      if(n<5)H.style.setProperty('--isg-few','url("'+String(A[0]).replace(/["\\\n]/g,encodeURIComponent)+'")');
      return;
    }
    if(!back||typeof k.ctx.touched!=='function')return;
    T[L]=A.slice(-5);
    var was=k.ctx.touched;
    k.ctx.touched=function(i){
      var a=[].slice.call(arguments);
      if(i>=5*L)a[0]=i-back;
      return was.apply(this,a);
    };
  }
  /* Paging without a flicker (Alex 2026-12-27). Lofty guesses each photo's size while a page waits off screen, then, as the page slides
     in, swaps all five for the size that fits and loads them again, so they went blank mid-slide. The sizes are the same on every page of
     a listing: they are read off the page in view once it has settled, and the pages around it get them, loaded and decoded, before
     they are asked for. Until a new size has loaded, a photo keeps showing the size it has. Nothing happens when Lofty's file names
     change. */
  var kept={},sizes=null,last='',seen=null,CUT=/^(.*\/)(w\d+_)?(original_[^\/]*)$/;
  function file(u,size){
    var m=String(u).replace(/\.(jpe?g|png)$/i,'-$1.webp').match(CUT);
    return m&&m[1]+size+m[3];
  }
  function ready(f){
    if(!kept[f]){
      var k=kept[f]=new Image();
      k.src=f;
      k.ok=(k.decode?k.decode():Promise.resolve()).then(function(){k.set=1;},function(){k.set=1;});
    }
    return kept[f];
  }
  /* the same photo at another size waits until it can be painted; another photo goes in at once, as always */
  function hold(i){
    if(i.isgHeld)return;
    i.isgHeld=1;
    var P=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src'),put=i.setAttribute,want='';
    function go(v){
      v=String(v);
      want=v;
      var was=P.get.call(i),a=was.match(CUT),b=v.match(CUT);
      if(v===was)return;
      if(!a||!b||a[1]+a[3]!==b[1]+b[3]){P.set.call(i,v);return;}
      var k=ready(v);
      if(k.set)P.set.call(i,v);
      else k.ok.then(function(){if(want===v&&P.get.call(i)!==v)P.set.call(i,v);});
    }
    Object.defineProperty(i,'src',{configurable:true,enumerable:true,get:function(){return P.get.call(i);},set:go});
    i.setAttribute=function(n,v){if(String(n).toLowerCase()==='src')go(v);else put.call(i,n,v);};
  }
  /* listing pages number their slides, sold pages just keep them in order */
  function slides(e){
    var o={};
    e.querySelectorAll('.swiper-slide').forEach(function(s,n){
      var k=s.getAttribute('data-swiper-slide-index');
      o[k===null?n:k]=[].slice.call(s.querySelectorAll('.swiper-img img'));
    });
    return o;
  }
  /* a page whose photos are still on their way is waited for, up to a second, rather than shown half empty */
  var due=0;
  function wait(w,name,d){
    var go=w[name];
    w[name]=function(){
      var a=arguments,t=Date.now();
      if(due)return;
      (function check(){
        var late=(slides(w.el)[(w.activeIndex||0)+d]||[]).some(function(i){return !(i.complete&&i.naturalWidth);});
        due=late&&Date.now()-t<1000?setTimeout(check,40):0;
        if(!due)go.apply(w,a);
      })();
      return w;
    };
  }
  function ahead(){
    var e=done&&document.querySelector('.listing-detail-banner .swiper-pc'),w=e&&e.swiper;
    if(!w||!e.offsetWidth)return;
    if(seen!==w){
      seen=w;
      /* the shared paging file asks for a page's photos by number (js/isg-photo-pages in the northernwi.realestate repo) */
      e.isgLoad=function(p){
        var set=(done&&done.data.pictureTerms||[])[p]||[];
        if(!sizes)return Promise.resolve();
        var f=set.map(function(u,n){return file(u,sizes[n])||'';});
        return Promise.all(f.map(function(v){return v?ready(v).ok:0;})).then(function(){return f;});
      };
      wait(w,'slideNext',1);
      wait(w,'slidePrev',-1);
      w.on('slideChange',function(){ahead();setTimeout(ahead,0);}); /* Lofty adds the page after next a moment later */
      w.on('transitionEnd',ahead);
      w.on('resize',function(){sizes=null;last='';});
    }
    var T=done.data.pictureTerms,at=w.activeIndex||0,slide=slides(e);
    if(T.length<2)return;
    var now=slide[at]||[];
    if(!w.animating&&now.length===5&&now.every(function(i){return i.complete&&i.naturalWidth;})){
      var got=now.map(function(i,n){var m=i.src.match(CUT),z=m&&(m[2]||'');return m&&file(T[at][n],z)===i.src?z:null;});
      if(got.indexOf(null)<0){
        if(last===got.join('|'))sizes=got;
        last=got.join('|');
      }
    }
    for(var k in slide)slide[k].forEach(function(i){
      hold(i);
      if(Math.abs(k-at)>2)return;
      if(i.decoding!=='sync')i.decoding='sync';
      if(i.loading!=='eager')i.loading='eager';
    });
    if(!sizes)return;
    [1,-1].forEach(function(d){
      (slide[at+d]||[]).forEach(function(i,n){
        var f=file((T[at+d]||[])[n],sizes[n]);
        if(f&&i.complete&&i.naturalWidth)i.src=f; /* the first size comes before the final one */
      });
    });
  }
  (function loop(){
    try{look();ahead();}catch(e){}
    setTimeout(loop,!done&&Date.now()-t0<20000?50:400);
  })();
})();

/* ISG: how the listing photos turn when an arrow is pressed (Alex 2026-12-28: "isg idx too.. dont fork what need not be forked between
   the two"). One file for this site and northernwi.realestate, in that site's repo (src/listing-photo-slide), pinned to a commit: to
   change it, change that file, then the address here and in northernwi.realestate's Head box together. Without it Lofty's own arrows work. */
(function(){
  if(!/^\/(listing-detail|sold-listing\/detail)\//.test(location.pathname))return;
  var s=document.createElement('script');
  s.async=true;
  s.src='https://cdn.jsdelivr.net/gh/ISGRE715/northernwi-realestate-site@a6cdec58b679ce2f7a93f14fb9408be0665f7860/js/isg-photo-pages-acdad65c.js';
  document.head.appendChild(s);
})();

/* ISG: homes near this one in place of Hot Listings (Alex 2026-12-27: from a North Dakota listing "the hot listings are all in Wisconsin
   ... that's not very helpful"). Lofty's Hot Listings has no idea where the page's home is. The section now holds up to three homes for
   sale near it, the same type and price first, looking farther out only when there are too few. It stays away where the page already has
   three or more similar homes in Lofty's own row, and when nothing is found. The small cards under the Area Map are gone (Alex 2026-12-29). */
(function(){
  if(!/^\/(listing-detail|sold-listing\/detail)\//.test(location.pathname))return;
  var me=(location.pathname.match(/detail\/(\d+)/)||[])[1],cards=null,asked=0;
  function q(s){return document.querySelector(s);}
  function num(v){v=parseFloat(String(v==null?'':v).replace(/[^0-9.]/g,''));return v>0?v:0;}
  function fact(name){
    var out='';
    document.querySelectorAll('.info-content').forEach(function(r){
      var k=r.querySelector('.info-title'),v=r.querySelector('.info-data');
      if(!out&&k&&v&&k.textContent.trim().toLowerCase()===name)out=v.textContent.trim();
    });
    return out;
  }
  function spot(){
    var f=q('.md-map iframe[src*="maps.google"]'),m=f&&decodeURIComponent(f.src).match(/[?&]q=(-?[0-9.]+),[ +]?(-?[0-9.]+)/);
    return m?[Number(m[1]),Number(m[2])]:null;
  }
  function find(at){
    var cos=Math.cos(at[0]*Math.PI/180),type=fact('property type'),p=q('.detail-info-header .price-number, .md-sold-detail .first-price'),
        price=num(((p&&p.textContent.match(/\$\s*[0-9,]+/))||[])[0]),sqft=num(fact('square footage')),acres=num(fact('acres')),steps=[3,10,25,50,100];
    if(price<5000)price=0; /* a placeholder price says nothing */
    function apart(a,b){return a&&b?Math.min(3,Math.abs(Math.log(a/b))):.3;}
    function look(n,typed){
      var r=steps[n],ring=[];
      for(var d=0;d<=360;d+=20)ring.push({lat:+(at[0]+Math.sin(d*Math.PI/180)*r/69.05).toFixed(5),lng:+(at[1]+Math.cos(d*Math.PI/180)*r/(69.17*cos)).toFixed(5)});
      var c={location:{mapPath:ring}};
      if(typed)c.propertyType=[type];
      function page(i){
        return fetch('/api-site/search/realTimeListings?page='+i+'&pageSize=50&listingSource=all%20listings&condition='+encodeURIComponent(JSON.stringify(c)),{credentials:'same-origin'})
          .then(function(x){if(!x.ok)throw Error(x.status);return x.json();})
          .then(function(j){j=j.data&&!Array.isArray(j.data)?j.data:j;return {L:j.listings||[],n:Number(j.counts)||0};});
      }
      return page(1).then(function(a){
        if(a.n<=50)return a.L;
        return Promise.all([2,3,4].filter(function(i){return (i-1)*50<a.n;}).map(function(i){return page(i).then(function(b){return b.L;}).catch(function(){return [];});}))
          .then(function(b){return [].concat.apply(a.L,b);});
      }).then(function(L){
        var had={},out=L.map(function(x){
          var far=Math.hypot((x.longitude-at[1])*69.17*cos,(x.latitude-at[0])*69.05),cost=num(x.price),ac=num(x.lotSize)/43560;
          return {x:x,far:far,ok:!price||(cost/price>.5&&cost/price<2),
            score:2*(price?apart(price,cost):0)+.8*(sqft?apart(sqft,num(x.sqft)):acres?apart(acres,ac):0)+far/25};
        }).filter(function(p){
          var x=p.x,k=String(x.streetAddress+'|'+x.city).toLowerCase().replace(/[^a-z0-9|]/g,''),st=x.listingStatus||'Active';
          /* this home in a second MLS, a second copy of the same home, a home already under contract, a placeholder price */
          if(String(x.id)===me||!(p.far>=.03)||had[k]||num(x.price)<5000||!/^(active|new|coming|back|price|reactivated|offer show)/i.test(st)||/under contract/i.test(st)||String(x.detailUrl).indexOf('/listing-detail/')!==0)return false;
          return had[k]=1;
        }).sort(function(a,b){return a.score-b.score;});
        var good=out.filter(function(p){return p.ok;});
        if(good.length>=3)return good.slice(0,3);
        if(n<steps.length-1)return look(n+1,typed);
        if(typed&&out.length<3)return look(3,false);
        return good.concat(out.filter(function(p){return !p.ok;})).slice(0,3);
      });
    }
    return look(0,!!type);
  }
  function mk(tag,cls,parent,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;if(parent)parent.appendChild(e);return e;}
  function count(n,word){return n+' '+word+(n===1?'':'s');}
  function draw(L){
    var box=mk('div','isg-closer'),t=mk('div','mg-title mg-container',box);
    mk('h2','',mk('div','mg-content',t),'Similar listings nearby');
    var ul=mk('ul','house-list mg-container',mk('div','list-container',box));
    L.forEach(function(p){
      var x=p.x,li=mk('li','house-card',ul),a=mk('a','',li),ph=mk('div','house-preview',a),info=mk('div','house-info',a),pic=String(x.previewPicture||'');
      li.__isgL=x; /* the card script reads the home from here */
      a.href=x.detailUrl;a.target='_blank';a.rel='noopener noreferrer';
      if(/^https:/.test(pic)){
        var im=mk('img','',ph);im.alt=x.address||'';im.loading='lazy';
        im.onerror=function(){if(im.src!==pic)im.src=pic;else im.remove();};
        im.src=pic.replace('/original_','/w600_original_');
      }
      mk('p','house-status',ph,/^coming/i.test(x.listingStatus||'')?'Coming Soon':'Active');
      mk('p','house-price',info,'$'+num(x.price).toLocaleString('en-US'));
      mk('h3','house-address',info,x.address||[x.streetAddress,x.city,x.state].filter(Boolean).join(', '));
      var by=x.agentName&&x.agentOrganizationName?x.agentName+' of '+x.agentOrganizationName:x.agentOrganizationName||x.agentName;
      if(by)mk('div','house-provided',info,'Listed by '+by);
      var f=mk('div','house-basic',info),ac=num(x.lotSize)/43560,F=/land|lot|acre/i.test(x.propertyType||'')?[]:[num(x.bedrooms)&&count(num(x.bedrooms),'Bed'),num(x.bathrooms)&&count(num(x.bathrooms),'Bath'),num(x.sqft)>1&&num(x.sqft).toLocaleString('en-US')+' SqFt'].filter(Boolean); /* some MLSs file land as 1 bed, 1 bath */
      if(!F.length&&ac)F=[(ac<10?+ac.toFixed(2):Math.round(ac))+' Acres'];
      F.forEach(function(v){mk('span','vertical-line',f,v);});
    });
    return box;
  }
  function tick(){
    var hot=null,own=0;
    document.querySelectorAll('.md-house-listing').forEach(function(s){
      var h=s.querySelector('h2:not(.isg-closer h2)');
      if(s.hasAttribute('data-isg-closer')||(h&&/^\s*hot listings\s*$/i.test(h.textContent)))hot=s;
      else own=s.querySelectorAll('li').length;
    });
    if(!hot)return;
    if(!hot.hasAttribute('data-isg-closer'))hot.setAttribute('data-isg-closer','');
    if(hot.getBoundingClientRect().top>innerHeight*3&&!asked)return;
    if(!asked){
      var at=spot();
      if(!at)return;
      asked=1;
      find(at).then(function(L){if(L.length)cards=draw(L);tick();}).catch(function(){});
    }
    var enough=own>=3,show=!!cards&&!enough;
    if(cards&&cards.parentNode!==hot)hot.appendChild(cards);
    if((hot.getAttribute('data-isg-closer')==='on')!==show)hot.setAttribute('data-isg-closer',show?'on':'');
    /* one or two of Lofty's own matches: this row holds three, so only one row shows */
    document.querySelectorAll('.md-house-listing').forEach(function(s){
      if(s!==hot&&s.hasAttribute('data-isg-few')!==(show&&cards.querySelectorAll('li').length>own))s.toggleAttribute('data-isg-few');
    });
  }
  (function loop(){try{tick();}catch(e){}setTimeout(loop,document.querySelector('[data-isg-closer]')?1000:150);})();
})();

/* ISG: "May be a duplicate" on listing pages (owner 2026-12-23). When a property is for sale under a second MLS number, the page says
   so, marks each detail that differs with what the other listing says, and links to it. MLS values are left as they are. Source:
   ISGRE715/northernwi-realestate-site src/listing-dup/. For a newer build change the commit and file name together. */
(function(){
  if(!/^\/listing-detail\//.test(location.pathname))return;
  var s=document.createElement('script');
  s.async=true;
  s.src='https://cdn.jsdelivr.net/gh/ISGRE715/northernwi-realestate-site@9a6acb0a2ecd9c9401f63738659573683f589be6/js/isg-listing-dup-05b051d6.min.js';
  document.head.appendChild(s);
})();

/* ISG: street addresses in normal lettercase, everywhere this site shows one (Alex 2026-12-27: "RD becomes Rd but not just proper case").
   Lettercase only, never a respelling; a word the MLS already sent in mixed case is left alone. The rules and the list are the ISG proper-case
   table, isg-library/references/proper-case.team.json in ISGRE715/isg-skills: change it there first, then here and in the
   northernwi.realestate listing script, which has the same ISG_addrCase. Only the text changes, never the markup or a link. */
(function(){
  var KEEP=' CTH STH USH US FR FS WI TBD PO ATV NE NW SE SW II III IV VI VII VIII IX XI XII ';
  var WHERE='.address .street,.address-container .street,.address .city,.address-container .city,.address a,.house-address,.house-address a,p.addr,.mg-container .subtitle,.isg-mc__street,.isg-oc__street,.isg-oc__town';
  function part(w,before,after){
    var L=w.toLowerCase(),b=/\d/.test(before),a=/\d/.test(after);
    if(b&&/^(st|nd|rd|th)$/.test(L))return L;
    if(b||a)return w;
    if(before==="'"&&w==='S')return 's';
    if(w.length===1||KEEP.indexOf(' '+w+' ')>-1||/^X+$/.test(w)||(w.length===2&&w[0]===w[1]))return w;
    if(w.length>3&&w.slice(0,2)==='MC')return 'Mc'+w[2]+L.slice(3);
    return w[0]+L.slice(1);
  }
  /* a two-letter county highway right after its road word: County Road PD, Hwy EM */
  function code(w,p,pp){
    return /^[A-Z]{2}$/.test(w)&&!/^(RD|DR|ST|LN|CT|PL|TR|AV)$/.test(w)&&
      (/^(hwy|highway|cth|cty|county|trunk|trk)\.?$/i.test(p)||(/^(rd|road)\.?$/i.test(p)&&/^(county|cty|co)\.?$/i.test(pp)));
  }
  function addrCase(s){
    return String(s||'').split(' ').map(function(w,i,all){
      if(code(w,all[i-1]||'',all[i-2]||''))return w;
      return w.toUpperCase()!==w?w:w.replace(/[A-Z]+/g,function(m,i,all){return part(m,all.charAt(i-1),all.charAt(i+m.length));});
    }).join(' ');
  }
  /* a whole line: the state after the last comma stays as it is ("Duluth, MN 55802") */
  function lineCase(s){
    var m=s.match(/,\s*[A-Z]{2}(\s+\d{5}(-\d{4})?)?\s*$/);
    return m?addrCase(s.slice(0,m.index))+m[0]:addrCase(s);
  }
  window.ISG_addrCase=addrCase;
  function look(){
    document.querySelectorAll(WHERE).forEach(function(e){
      for(var n=e.firstChild;n;n=n.nextSibling){
        if(n.nodeType!==3)continue;
        var was=n.nodeValue,now=lineCase(was),t=was.trim();
        if(now===was)continue;
        n.nodeValue=now;
        if(e.classList.contains('street')&&t&&document.title.indexOf(t)>-1)document.title=document.title.split(t).join(now.trim());
      }
    });
  }
  /* runs before the change is painted, so a list or card never shows the capitals first */
  new MutationObserver(look).observe(document.documentElement,{childList:true,subtree:true,characterData:true});
  look();
})();

/* ISG: two small texts Lofty gets wrong (Alex 2026-12-27, matched to northernwi.realestate). Tour dates: Lofty prints the year
   ("2027") where January 1's weekday belongs. Photo count on computers: "See all 11 photos" reads "11 photos", set in capitals
   by site.css. */
(function(){
  if(!/^\/(listing-detail|sold-listing\/detail)\//.test(location.pathname))return;
  var MON='janfebmaraprmayjunjulaugsepoctnovdec',DAY=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],queued=false;
  function fix(){
    queued=false;
    document.querySelectorAll('.booking-date-content .week').forEach(function(w){
      var y=w.textContent.trim();if(!/^\d{4}$/.test(y))return;
      var box=w.parentElement,d=box.querySelector('.date-day'),m=box.querySelector('.month');
      var i=m?MON.indexOf(m.textContent.trim().slice(0,3).toLowerCase()):-1,n=d?parseInt(d.textContent,10):0;
      if(i<0||i%3||!n)return;
      w.textContent=DAY[new Date(+y,i/3,n).getDay()];
    });
    document.querySelectorAll('.listing-detail-banner .slide-pc .house-count').forEach(function(c){
      [].forEach.call(c.childNodes,function(t){
        if(t.nodeType!==3)return;
        if(/See all/i.test(t.data))t.data=t.data.replace(/See all\s+/i,'');
        /* every page of photos carries its own count: it says which ones are showing (Alex 2026-12-28: "just says X photos on each
           mosaic page never changing"). The words come from the paging file both sites share */
        var m=t.data.match(/(\d+) photos/i),s=c.closest('.swiper-slide'),k=s&&s.getAttribute('data-swiper-slide-index');
        if(!m||!s||!window.isgPhotoWords)return;
        var of=+m[1],p=k===null?[].indexOf.call(s.parentNode.querySelectorAll(':scope > .swiper-slide'),s):+k;
        var say=window.isgPhotoWords(Math.max(0,Math.min(p*5,of-5)),Math.min(5,of),of);
        if(t.data.trim()!==say)t.data=say;
      });
    });
  }
  function soon(){if(!queued){queued=true;requestAnimationFrame(fix);}}
  new MutationObserver(soon).observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-swiper-slide-index']});
  document.addEventListener('isg-photo-words',soon);
  soon();
})();

/* ISG: ONE LISTING CARD, the northernwi.realestate one, on every page here that shows homes (Alex 2026-12-29: "Also not our cards").
   Lofty's card stays in the page, its links, photo arrows and heart included; site.css ("ONE LISTING CARD") shapes it, and this fills in what
   that card shows and Lofty's does not: date label, old price and percent, street and town on two lines, MLS number, labeled facts. The words come
   from the listing data Lofty already holds for the page; date, price and facts follow ISG.cardChips and cardWas on the other site, so change both.
   No data for a card, or no price on it: Lofty's own text stays. The map's own card is the map standard's. */
(function(){
  var MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],by={};
  function mk(tag,cls,parent,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;if(parent)parent.appendChild(e);return e;}
  function money(n){return '$'+Math.round(n).toLocaleString('en-US');}
  function idOf(href){var m=String(href||'').match(/\/(?:listing-detail|sold-listing\/detail|sold-detail)\/(\d+)/)||String(href||'').match(/\/(\d{6,})(?:[\/?#]|$)/);return m?m[1]:'';}
  function read(){
    var S=window.$pinia&&window.$pinia.state.value;
    if(!S)return;
    Object.keys(S).forEach(function(k){
      if(!/^md-(search|house-listing|profile)/.test(k))return;
      var d=S[k]&&(S[k].result||S[k].favoritesData),L=d&&d.listings;
      if(Array.isArray(L))L.forEach(function(x){if(x&&x.id)by[x.id]=x;});
    });
  }
  function when(v){
    if(v==null||v==='')return null;
    var s=String(v),m;
    if(/^\d+$/.test(s)){var n=Number(s);if(!(n>0))return null;var d=new Date(n>1e11?n:n*1000);return [d.getTime(),d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()];}
    m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if(!m)return null;
    var t=Date.parse(s.replace(' ','T'));
    return [isNaN(t)?Date.UTC(+m[1],m[2]-1,+m[3]):t,+m[1],m[2]-1,+m[3]];
  }
  function dated(x){
    var st=String(x.listingStatus||'Active').trim(),open=/^active$|coming/i.test(st);
    if(/sold|coming|closed/i.test(st))return '';
    var was=Number(x.oldPrice||x.oldPriceValue)||0,now=Number(x.price)||0,moved=open&&was>0&&now>0&&was!==now,old=String(x.oldStatusValue||'').trim(),list=when(x.mlsListDateL||x.mlsListingDate);
    var d=[[moved?when(x.priceUpdateTime):null,now<was?'Reduced':'Increased'],
      [when(x.statusUpdateTime),open?(old&&!/^active$|coming/i.test(old)?'Back':'Listed'):'Since'],
      [list,list&&Date.now()-list[0]<30*864e5?'New':'Listed']].filter(function(p){return p[0];}).sort(function(a,b){return b[0][0]-a[0][0];})[0];
    return d?d[1]+' '+MON[d[0][2]]+' '+d[0][3]+(d[0][1]!==new Date().getFullYear()?', '+d[0][1]:''):'';
  }
  function dress(card,photo,info,link){
    var id=idOf(link&&link.getAttribute('href')),x=card.__isgL||by[id],own=info.querySelector('.house-sold-price, .house-price'),m=own&&own.textContent.replace(/\s+/g,'').match(/\$[\d,.]+[KM]?/),bynd=info.querySelector('.house-provided');
    var key=x&&m?[id,m[0],x.listingStatus,x.price,bynd&&bynd.textContent].join('|'):'';
    if((card.getAttribute('data-isg-oc')||'')===key&&(!key||info.querySelector(':scope > .isg-oc')&&photo.querySelector('.isg-oc-price')))return; /* Lofty can swap the photo part alone, after we fill it */
    card.querySelectorAll('.isg-oc,.isg-oc-date,.isg-oc-price,.isg-oc-go').forEach(function(e){e.remove();});
    if(!key){['oc','up','tap'].forEach(function(a){card.removeAttribute('data-isg-'+a);});return;}
    var sold=/sold|closed/i.test(x.listingStatus||'')||!!info.querySelector('.house-sold-price'),paid=Number(m[0].replace(/[$,]/g,'')),ask=Number(x.price)||0;
    var was=sold?ask:/^(active|coming)/i.test(x.listingStatus||'Active')&&!/contract/i.test(x.listingStatus||'')?Number(x.oldPrice||x.oldPriceValue)||0:0;
    var label=sold?'':dated(x);
    if(label)mk('span','isg-oc-date',photo,label);
    var p=mk('span','isg-oc-price',photo,m[0]);
    if(paid>0&&was>0&&was!==paid){mk('s','',p,money(was));mk('small',paid>was?'is-up':'',p,(paid>was?'+':'')+((paid-was)/was*100).toFixed(1)+'%');}
    else if(sold&&paid>0&&was===paid)mk('small','',p,'Sold at asking price');
    var to=info.closest('a')?null:info.querySelector('.house-address a')||link,box=mk(to?'a':'div','isg-oc'),band=mk('div','isg-oc__band',box),row;
    mk('h3','isg-oc__street',band,x.streetAddress||'Address not disclosed');
    row=mk('div','isg-oc__row',band);
    mk('span','isg-oc__town',row,[x.city,[x.state,x.zipCode].filter(Boolean).join(' ')].filter(Boolean).join(', '));
    var n=String(x.mlsListingId||'').replace(/^[A-Za-z]+/,'');
    if(n)mk('span','isg-oc__mls',row,'MLS# '+n);
    if(bynd&&bynd.textContent.trim())mk('div','isg-oc__by',band,bynd.textContent.trim());
    var facts=mk('div','isg-oc__facts',box),ac=(Number(x.lotSize)>0?Number(x.lotSize)/43560:Number(x.totalAvailableAcres))||0,land=/vacant|land/i.test(x.propertyType||'')||/land/i.test(x.primaryType||'');
    function fact(v,w){mk('b','',mk('span','',facts),v).parentNode.appendChild(document.createTextNode(w));}
    if(!land){
      if(Number(x.bedrooms)>0)fact(x.bedrooms,Number(x.bedrooms)===1?'bed':'beds');
      if(Number(x.bathrooms)>0)fact(x.bathrooms,Number(x.bathrooms)===1?'bath':'baths');
      if(Number(x.sqft)>1)fact(Number(x.sqft).toLocaleString('en-US'),'sqft');
    }
    if(ac>=.005)fact(ac.toFixed(2),'acres');
    if(land&&ac>=10&&paid>0)fact(money(paid/ac),'per acre');
    if(to){ /* the lower half opens the home, the way Lofty's own address link does */
      box.href=to.getAttribute('href');
      if(to.target)box.target=to.target;
      box.addEventListener('click',function(e){if(e.ctrlKey||e.metaKey||e.shiftKey||e.button)return;e.preventDefault();e.stopPropagation();to.click();});
    }
    info.appendChild(box);
    mk('span','',mk('span','isg-oc-go',link.contains(photo)||!photo.contains(link)?photo:link),'View Listing');
    card.toggleAttribute('data-isg-up',!!facts.firstChild);
    card.removeAttribute('data-isg-tap');
    card.setAttribute('data-isg-oc',key);
  }
  function run(){
    var a=document.querySelectorAll('.md-search .search-result-house-grid'),b=document.querySelectorAll('.md-house-listing li.house-card'),f=document.querySelectorAll('.md-profile-favorites li.house-grid-item');
    if(!a.length&&!b.length&&!f.length)return;
    read();
    a.forEach(function(c){
      if(c.closest('.marker-pop'))return;
      var t=c.querySelector('.container-top'),i=c.querySelector('.house-detail');
      if(t&&i)dress(c,t,i,t.querySelector('a.house-preview'));
    });
    b.forEach(function(c){
      var t=c.querySelector('.house-preview'),i=c.querySelector('.house-info');
      if(t&&i)dress(c,t,i,c.querySelector('a'));
    });
    f.forEach(function(c){
      var t=c.querySelector('.house-preview'),i=c.querySelector('article');
      if(t&&i)dress(c,t,i,t.closest('a'));
    });
  }
  function safe(){try{run();}catch(e){}}
  /* Lofty reuses a card for another home, so ours is redone in the same moment, before it is painted */
  function watch(){safe();new MutationObserver(safe).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['href']});}
  if(document.body)watch();else document.addEventListener('DOMContentLoaded',watch);

  /* A finger, the same as on northernwi.realestate (its isg-card-view): the first tap lifts the card and shows View Listing, only that button opens
     the home, and a tap anywhere else puts the card back. Told by the finger itself: some Android phones say they can hover. */
  if(!window.PointerEvent)return;
  var up=null,finger=false,px=0,py=0,root=document.documentElement;
  function drop(){if(up)up.removeAttribute('data-isg-tap');up=null;}
  addEventListener('pointerdown',function(e){finger=e.pointerType!=='mouse';px=e.clientX;py=e.clientY;root.classList.toggle('isg-finger',finger);},{capture:true,passive:true});
  /* a scroll ends in pointercancel, so it leaves the card up */
  addEventListener('pointerup',function(e){if(up&&finger&&!up.contains(e.target)&&Math.abs(e.clientX-px)+Math.abs(e.clientY-py)<=12)drop();},{capture:true,passive:true});
  addEventListener('keydown',function(){finger=false;},true);
  addEventListener('click',function(e){
    var t=e.target,card=finger&&t&&t.closest?t.closest('[data-isg-oc]'):null;
    if(!card||t.closest('.icon-fav,.icon-fav-cell,.swiper-prev,.swiper-next,.marker-pop'))return;
    if(card===up&&card.hasAttribute('data-isg-tap')){
      var b=card.querySelector('.isg-oc-go > span'),q=b&&b.getBoundingClientRect();
      if(q&&e.clientX>=q.left&&e.clientX<=q.right&&e.clientY>=q.top&&e.clientY<=q.bottom)return;
      e.preventDefault();e.stopImmediatePropagation();drop();return;
    }
    e.preventDefault();e.stopImmediatePropagation();drop();up=card;card.setAttribute('data-isg-tap','');
  },true);
  addEventListener('pageshow',function(e){if(e.persisted)drop();});
})();

/* MAP STANDARD START: built from src/map-standard in the northernwi-realestate-site repository. Edit it there, never here. */
/* Map bubbles and the card they open on idx.inter-state.realestate. The look is in map-standard.css;
   this marks what the stylesheet can't see: homes under contract drawn as dots, sold maps, and the card's facts and button. */
(function () {
  if (window.isgMapStandard) return;
  window.isgMapStandard = 1;
  var HELD = /pending|contingent|under\s*contract|bump/i, SOLD = /sold|closed/i;
  function homes(m) {
    try { return m.__vueParentComponent.props.data.items || []; } catch (e) { return []; }
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function facts(h) {
    var out = [], acres = parseFloat(h.chimeLotAcreage), sqft = parseFloat(h.sqft);
    if (h.bedrooms > 0) out.push([h.bedrooms, h.bedrooms == 1 ? "bed" : "beds"]);
    if (h.bathrooms > 0) out.push([h.bathrooms, h.bathrooms == 1 ? "bath" : "baths"]);
    if (sqft > 0) out.push([Math.round(sqft).toLocaleString("en-US"), "sq ft"]);
    if (acres > 0) out.push([acres >= 100 ? Math.round(acres) : +acres.toFixed(2), acres == 1 ? "acre" : "acres"]);
    return out;
  }
  /* A card's beds, baths, square feet and acres stay on one line (Alex 2026-12-26: "resize specs on cards as not to wrap like this"). Shared by both sites; build.py puts it in each.
     Too long for the card: the gaps close first, then the text shrinks a little, and only then the words shorten to bd, ba, sqft, ac, as in the map lists.
     The line is measured as drawn, so a visitor's larger text setting is counted too. */
  function isgFacts(e) {
    var short = { bed: 'bd', beds: 'bd', bath: 'ba', baths: 'ba', 'sq ft': 'sqft', acre: 'ac', acres: 'ac' }, k = 1;
    function over() { return e.clientWidth ? e.scrollWidth / e.clientWidth : 0; }
    function shrink(floor) {
      for (var i = 0; i < 4 && over() > 1 && k > floor; i++) { k = Math.max(floor, k / over() * .995); e.style.setProperty('--isg-fit', k.toFixed(3)); }
    }
    e.classList.remove('is-tight'); e.style.removeProperty('--isg-fit');
    if (over() <= 1) return;
    e.classList.add('is-tight'); shrink(.86);
    if (over() <= 1) return;
    [].forEach.call(e.children, function (f) { var t = f.lastChild, s = t && t.nodeType === 3 && short[t.nodeValue.trim()]; if (s) t.nodeValue = s; });
    k = 1; e.style.removeProperty('--isg-fit'); shrink(.5);
  }
  /* each line tells when it is first drawn: its own empty animation starts */
  document.addEventListener('animationstart', function (ev) { if (ev.animationName === 'isg-facts') isgFacts(ev.target); });

  function card(pop, h) {
    var link = pop.querySelector("a.house-preview") || pop.querySelector("a[href]");
    if (!link || !h.streetAddress) return;
    var key = h.id + "|" + h.price + "|" + link.getAttribute("href"), old = pop.querySelector(":scope > .isg-mc");
    if (old && old.dataset.key === key) return;
    if (old) old.remove();
    var paid = pop.querySelector(".house-sold-price, .house-price"), drop = paid && paid.querySelector(".isg-drop");
    var cost = paid && (paid.textContent.match(/\$[\d,.]+[KM]?/) || [])[0]; if (!cost) return;
    var box = el("div", "isg-mc"), body = el("span", "isg-mc__body"), row = el("span", "isg-mc__facts"), price = el("span", "isg-mc__price", cost);
    if (drop && drop.textContent.trim()) price.appendChild(el("small", "", drop.textContent.trim()));
    box.dataset.key = key;
    body.appendChild(price);
    body.appendChild(el("span", "isg-mc__street", h.streetAddress));
    body.appendChild(el("span", "isg-mc__town", [h.city, [h.state, h.zipCode].filter(Boolean).join(" ")].filter(Boolean).join(", ")));
    facts(h).forEach(function (f) {
      var c = el("span", "isg-mc__fact", f[1]);
      c.insertBefore(el("b", "", String(f[0])), c.firstChild);
      row.appendChild(c);
    });
    if (row.firstChild) body.appendChild(row);
    box.appendChild(body);
    var go = el("a", "isg-mc__go", "View Listing");
    go.href = link.href;
    if (link.target) go.target = link.target;
    go.addEventListener("click", function (e) { e.stopPropagation(); });
    box.appendChild(go);
    pop.appendChild(box);
    if (row.firstChild) isgFacts(row);
    pop.setAttribute("data-isg-full", ""); // not a class: Lofty rewrites those
  }
  // Lofty always opens the card above its bubble, where the edge of the map can cut it off: above, below or beside, wherever all of it fits.
  function place(pop) {
    var map = pop.closest(".map-box");
    if (!map || !pop.offsetWidth) return;
    pop.style.cssText = "";
    var box = map.getBoundingClientRect(), pin = pop.parentNode.getBoundingClientRect(), r = pop.getBoundingClientRect(), h = pop.offsetHeight, w = pop.offsetWidth;
    var top = Math.max(box.top, 0) + 8, bottom = Math.min(box.bottom, innerHeight) - 8, left = box.left + 8, right = box.right - 8;
    var above = pin.top - 10 - h >= top, below = pin.bottom + 10 + h <= bottom, after = pin.right + 10 + w <= right, before = pin.left - 10 - w >= left;
    var x = Math.max(left, Math.min(right - w, pin.left + pin.width / 2 - w / 2)), y = pin.top - 10 - h;
    if (!above && below) y = pin.bottom + 10;
    else if (!above && (after || before)) { x = after ? pin.right + 10 : pin.left - 10 - w; y = Math.max(top, Math.min(bottom - h, pin.top + pin.height / 2 - h / 2)); }
    else if (!above && bottom - pin.bottom > pin.top - top) y = pin.bottom + 10;
    pop.style.setProperty("top", Math.round(y - pin.top) + "px", "important");
    pop.style.setProperty("bottom", "auto", "important");
    if (Math.abs(x - r.left) > 1) pop.style.setProperty("margin-left", Math.round(x - r.left) + "px", "important");
  }
  // What's Nearby on listing pages: homes carry a price, shops and towns a name.
  function nearby(gl) {
    if (!gl || !gl.Map || gl.__isgStd) return;
    gl.__isgStd = 1;
    var layer = gl.Map.prototype.addLayer;
    gl.Map.prototype.addLayer = function (l) {
      if (l && l.id === "isg-near-pts") {
        var amber = getComputedStyle(document.documentElement).getPropertyValue("--isg-bub").trim();
        l.paint["circle-color"] = ["case", ["==", ["slice", ["get", "name"], 0, 1], "$"], amber, l.paint["circle-color"]];
      }
      return layer.apply(this, arguments);
    };
  }
  /* THE NUMBERED CIRCLES on Lofty's search maps say only how many homes, so their color comes from what the search asks for: all sold gray, all contingent
     or pending blue, anything else amber. Sold is a page address on idx (/sold-listing and every place under it, a single sold home aside) and status=sold on northernwi.realestate.
     Shared by both sites; build.py puts it in each. Reads the address again only when it has changed. */
  var asked = null;
  function circles() {
    var at = location.pathname + location.search; if (at === asked) return; asked = at;
    var q = new URLSearchParams(location.search), c = {}, is = '', root = document.documentElement;
    try { c = JSON.parse(q.get('condition') || '{}') || {}; } catch (e) { c = {}; }
    var picked = [].concat(c.listingStatus || c.listingstatus || []).join(',').split(',').filter(Boolean);
    if (/^\/sold-listing(?!\/detail)(\/|$)/.test(location.pathname) || q.get('status') === 'sold') is = 'sold';
    else if (picked.length && picked.every(function (s) { return /pending|contingent|contract|bump/i.test(s); })) is = 'held';
    if (is) root.setAttribute('data-isg-many', is); else root.removeAttribute('data-isg-many');
  }
  function look() {
    queued = 0;
    circles();
    nearby(window.__isgGL);
    // the map's own buttons step aside for an open card on phones
    document.querySelectorAll(".site-map").forEach(function (s) { s.toggleAttribute("data-isg-open", !!s.querySelector(".marker-house.active .marker-pop")); });
    document.querySelectorAll(".marker-house").forEach(function (m) {
      var list = homes(m), shape = m.querySelector(".marker-shape, .marker-shape-circle"), pop = m.querySelector(".marker-pop");
      if (!list.length) return;
      var held = list.every(function (h) { return HELD.test(h.listingStatus || "") && !SOLD.test(h.listingStatus || ""); });
      if (shape && shape.classList.contains("is-held") !== held) shape.classList.toggle("is-held", held);
      if (pop && pop.classList.contains("single") && list.length === 1) card(pop, list[0]);
      else if (pop && pop.hasAttribute("data-isg-full")) { pop.removeAttribute("data-isg-full"); var was = pop.querySelector(":scope > .isg-mc"); if (was) was.remove(); }
      if (pop) place(pop);
    });
  }
  var queued = 0;
  function soon() { if (!queued) queued = setTimeout(look, 60); }
  // a card is laid out and placed before it is first painted, so it never jumps; everything else can wait a moment
  function changed(list) {
    var pop = list.some(function (m) { return (m.addedNodes.length && m.target.closest(".marker-pop")) || [].some.call(m.addedNodes, function (n) { return n.nodeType === 1 && (n.matches(".marker-pop") || n.querySelector(".marker-pop")); }); });
    if (pop) { clearTimeout(queued); look(); } else soon();
  }
  new MutationObserver(changed).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  soon();
})();
/* MAP STANDARD END */

/* ISG: "Request a Map" on every listing that is for sale, never on a sold page (Alex 2026-12-27). It sits above Key Details, with the
   listing's map when it has one. The button writes the request into the page's own "Get more information" form and goes to it, so it reaches
   Follow Up Boss the way every question about a listing does, with the property on it. Names no agent. Styles: site.css "MAP REQUEST". */
(function(){
  if(!/^\/listing-detail\/\d+/.test(location.pathname))return;
  var ID='isg-mapreq';
  function street(){
    var e=document.querySelector('.detail-info-header .address .street'),s=e?e.textContent.replace(/\s+/g,' ').replace(/[\s,]+$/,'').trim():'';
    return /undisclosed|not disclosed|address (not|un)/i.test(s)?'':s;
  }
  function ask(){
    var f=document.querySelector('.md-form'),t=f&&f.querySelector('textarea');if(!t)return;
    var want='Map request: please send me a map of '+(street()||'this property')+' showing the property lines.',was=t.value.trim();
    if(was==='I\'m interested in this listing.')was='';  /* Lofty's own starter line, not the visitor's words */
    if(was.indexOf(want)<0){
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,was?want+'\n'+was:want);
      t.dispatchEvent(new Event('input',{bubbles:true}));t.dispatchEvent(new Event('change',{bubbles:true}));
    }
    f.scrollIntoView({block:'center'});
    var empty=[].filter.call(f.querySelectorAll('input'),function(i){return i.offsetWidth&&!i.value&&/^(text|email|tel|)$/.test(i.type);})[0];
    if(empty)empty.focus({preventScroll:true});
  }
  function look(){
    var t=[].filter.call(document.querySelectorAll('.detail-info-group .detail-title'),function(e){return /^key details$/i.test(e.textContent.trim());})[0],key=t&&t.closest('.key-info'),was=document.getElementById(ID);
    if(!key||!document.body.classList.contains('listing-detail')||document.body.classList.contains('listing-detail-sold')||!document.querySelector('.md-form textarea')){if(was)was.remove();return;}
    if(!was){
      was=document.createElement('section');was.id=ID;
      if(!document.getElementById(ID+'-css')){
        var css=document.createElement('style');css.id=ID+'-css';
        css.textContent='#isg-mapreq{grid-column:1/-1}#isg-mapreq.isg-mapreq .mg-container{width:auto;max-width:none;margin:0;padding:0}#isg-mapreq.isg-mapreq .isg-mapreq__box{margin:0 0 32px}'+
          '.isg-dm>#isg-mapreq.isg-mapreq,.isg-lt>#isg-mapreq.isg-mapreq{margin:16px 0 0}.isg-dm #isg-mapreq.isg-mapreq .isg-mapreq__box,.isg-lt #isg-mapreq.isg-mapreq .isg-mapreq__box{margin:0;background:#eee;box-shadow:none}'+
          '.isg-dm.is-lot>#isg-mapreq.isg-mapreq{display:block!important}';
        document.head.appendChild(css);
      }
      was.className='isg-mapreq';
      was.innerHTML='<div class="mg-container"><div class="isg-mapreq__box"><div><h2>Want a map of this property?</h2><p>We’ll send you an aerial map with the property lines drawn on it.</p></div><button type="button">Request a Map</button></div></div>';
      was.querySelector('button').addEventListener('click',ask);
    }
    /* where the listing's map shows, above Key Details: at the foot of the map (land, lake, river, lot or parcel) when there is one, by itself when
       there is none (Alex 2026-12-30: "there is no reason for it to be at the bottom of the listing info on any pages") */
    var card=document.getElementById('isg-land-cta')||[].filter.call(document.querySelectorAll('.isg-lt'),function(e){return !e.closest('.isg-dm');})[0]||document.querySelector('.isg-dm:not(.is-shut)');
    if(card){if(was.parentNode!==card||was.nextElementSibling)card.appendChild(was);}
    else if(was.nextElementSibling!==key)key.parentNode.insertBefore(was,key);
  }
  setInterval(look,500);look();
})();

/* ISG: "We toured this property" / "We sold this property" with a Contact Us button, on listing and sold pages (Alex 2026-12-29). Same file as
   northernwi.realestate, in its repo under src/toured: change the commit and the file name together, on both sites the same day. */
(function(){
  if(!/^\/(listing-detail|sold-listing\/detail)\//.test(location.pathname))return;
  var s=document.createElement('script');
  s.async=true;
  s.src='https://cdn.jsdelivr.net/gh/ISGRE715/northernwi-realestate-site@cc589662395460422e08fb63a36fb2de2bc97efd/js/isg-toured-d398dc28.min.js';
  document.head.appendChild(s);
})();
