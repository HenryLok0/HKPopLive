/* HKPopLive browser app. Vanilla JS, no trackers, no cookies.
   Only localStorage keys: hkpop_lang, hkpop_ticker. */
(function () {
  "use strict";
  var E = window.HKPopEngine, STR = window.HKPopI18n;
  var state = {
    lang: "zh-HK", fdh: "incl", mode: "live", year: 2026, compare: null,
    data: null, border: null, districts: null, extra: null, geo: null,
    districtMetric: "population_2025", selectedDistrict: null,
    projections: {}, playing: false, playTimer: null,
    displayPyr: null, targetPyr: null, tweenStart: 0, tweenFrom: null,
    prevCounts: null, tickerOn: true, pageLoadMs: Date.now(), prevDisplay: null
  };
  var $ = function (id) { return document.getElementById(id); };
  function t(k) { return (STR[state.lang] && STR[state.lang][k]) || STR["zh-HK"][k] || k; }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }
  function fmtSigned(n) { return (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n)); }

  /* ---------- language ---------- */
  function detectLang() {
    var saved = null;
    try { saved = localStorage.getItem("hkpop_lang"); } catch (e) {}
    if (saved && STR[saved]) return saved;
    var nav = (navigator.language || "zh-HK").toLowerCase();
    if (nav.indexOf("zh-cn") === 0 || nav.indexOf("zh-sg") === 0 || nav === "zh") return "zh-CN";
    if (nav.indexOf("zh") === 0) return "zh-HK";
    return "en";
  }
  function applyLang(lang) {
    state.lang = lang;
    document.documentElement.lang = lang;
    document.title = t("site_title");
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    document.querySelectorAll(".lang-switch button").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-lang") === lang);
      b.setAttribute("aria-pressed", b.getAttribute("data-lang") === lang);
    });
    document.querySelectorAll(".method-lang").forEach(function (el) {
      el.hidden = el.getAttribute("data-method") !== lang;
    });
    $("ticker-toggle").textContent = state.tickerOn ? t("ticker_on") : t("ticker_off");
    updateThemeButton();
    $("year-play").textContent = state.playing ? t("pause") : t("play");
    $("year-live").textContent = t("live_now");
    try { localStorage.setItem("hkpop_lang", lang); } catch (e) {}
    renderAll();
  }

  /* ---------- data ---------- */
  function loadJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + " " + r.status);
      return r.json();
    });
  }
  function basePyramid() {
    return state.fdh === "incl" ? state.data.including_fdh : state.data.excluding_fdh;
  }
  function pyramidForYear(year) {
    if (year <= 2026) {
      var hist = state.fdh === "incl" ? state.data.history : state.data.history_excluding_fdh;
      var row = null;
      hist.forEach(function (h) { if (h.year === year) row = h; });
      if (!row) { // excluding-FDH history starts 1982; fall back with note via mode badge
        state.data.history.forEach(function (h) { if (h.year === year) row = h; });
      }
      return row ? { male: row.male, female: row.female } : null;
    }
    var proj = state.projections[state.fdh];
    return proj && proj.years[year] ? proj.years[year] : null;
  }
  function currentPyramid() {
    if (state.mode === "live") return E.livePyramid(basePyramid(), Date.now());
    return pyramidForYear(state.year);
  }

  /* ---------- clock & cards ---------- */
  function fmtDecimal(n, dp) {
    var parts = n.toFixed(dp).split(".");
    return Number(parts[0]).toLocaleString("en-US") + "." + parts[1];
  }
  function flash(el, up) {
    if (!el || (window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    el.classList.remove("flash-up", "flash-down");
    void el.offsetWidth; // restart animation
    el.classList.add(up ? "flash-up" : "flash-down");
  }
  function renderClock() {
    var now = Date.now();
    var snap = E.snapshot(now);
    $("pop-clock").textContent = fmt(snap.population);
    // live-feel layer: fractional expected value ticking every render
    var expPop = E.expectedPopulation(now);
    $("expected-pop").textContent = fmtDecimal(expPop, 4);
    var delta = expPop - E.expectedPopulation(state.pageLoadMs);
    var elapsedSec = Math.max(0, Math.floor((now - state.pageLoadMs) / 1000));
    var mm = Math.floor(elapsedSec / 60), ss = elapsedSec % 60;
    $("since-opened").textContent = t("since_opened") + "：" +
      (delta >= 0 ? "+" : "−") + Math.abs(delta).toFixed(4) +
      " (" + mm + ":" + (ss < 10 ? "0" : "") + ss + ")";
    var rates = E.currentRates(now);
    function wait(stream) {
      return "~" + rates[stream].expected_wait_minutes.toFixed(0) + " " + t("minutes_unit");
    }
    $("next-event").textContent = t("next_expected_event") + "：" +
      t("births") + " " + wait("births") + " · " +
      t("deaths") + " " + wait("deaths") + " · " +
      t("net_migration") + " " + wait("migration");
    // flash when the integer count or a today counter actually changes
    var disp = { population: snap.population,
                 births: snap.today.births.count, deaths: snap.today.deaths.count,
                 migration: snap.today.migration.count };
    if (state.prevDisplay) {
      if (disp.population !== state.prevDisplay.population)
        flash($("pop-clock"), disp.population > state.prevDisplay.population);
      [["births", "today-births"], ["deaths", "today-deaths"],
       ["migration", "today-migration"]].forEach(function (pair) {
        if (disp[pair[0]] !== state.prevDisplay[pair[0]])
          flash($(pair[1]), pair[0] !== "deaths");
      });
    }
    state.prevDisplay = disp;
    $("mini-pop").textContent = fmt(snap.population);
    var map = [["births", "today-births"], ["deaths", "today-deaths"], ["migration", "today-migration"]];
    map.forEach(function (pair) {
      var d = snap.today[pair[0]];
      $(pair[1]).textContent = fmt(d.count);
      $(pair[1] + "-range").textContent =
        t("range_note") + " " + fmt(d.range_low) + "–" + fmt(d.range_high) +
        " · " + t("model_estimate");
    });
    var net = snap.today.births.count - snap.today.deaths.count + snap.today.migration.count;
    $("today-net").textContent = fmtSigned(net);
    var sb = snap.since_baseline;
    $("since-baseline").textContent = t("since_baseline") + "：" +
      t("births") + " " + fmtSigned(sb.births) + " · " + t("deaths") + " −" + fmt(sb.deaths) +
      " · " + t("net_migration") + " " + fmtSigned(sb.migration);
    // ticker on new events
    if (state.prevCounts && state.tickerOn) {
      var msg = null, cls = "ticker";
      if (sb.births > state.prevCounts.births) msg = t("ticker_birth");
      else if (sb.migration > state.prevCounts.migration) msg = t("ticker_migration");
      else if (sb.deaths > state.prevCounts.deaths) { msg = t("ticker_death"); cls = "ticker death"; }
      if (msg) { var el = $("ticker"); el.textContent = msg; el.className = cls; }
    }
    state.prevCounts = sb;
  }

  function renderWaterfall() {
    var rows = [
      [t("births"), 29700, "wf-birth", "+"],
      [t("deaths"), -50100, "wf-death", "−"],
      [t("net_migration"), 39800, "wf-mig", "+"],
      [t("net_change"), 19400, "wf-net", "+"]
    ];
    var max = 50100;
    $("waterfall").innerHTML = rows.map(function (r) {
      var perDay = Math.abs(r[1]) / 365.25;
      return '<div class="wf-row"><span>' + r[0] + '</span>' +
        '<div class="wf-bar-track"><div class="wf-bar ' + r[2] + '" style="width:' +
        (100 * Math.abs(r[1]) / max).toFixed(1) + '%"></div></div>' +
        '<span>' + r[3] + fmt(Math.abs(r[1])) + ' / ' + t("per_day") + ' ' +
        r[3] + perDay.toFixed(0) + '</span></div>';
    }).join("");
  }

  function renderBorder() {
    if (!state.border) return;
    var b = state.border, latest = b.latest;
    $("border-date").textContent = latest.date;
    $("border-in").textContent = fmt(latest.inbound);
    $("border-out").textContent = fmt(latest.outbound);
    var cats = [["hk_residents", "hk_residents"], ["mainland_visitors", "mainland_visitors"],
                ["other_visitors", "other_visitors"]];
    $("border-cards").innerHTML = cats.map(function (c) {
      return '<article class="card"><h3>' + t(c[1]) + ' · ' + t("net_flow") + '</h3>' +
        '<p class="card-num">' + fmtSigned(latest.net[c[0]]) + '</p>' +
        '<p class="card-sub">' + latest.date + ' · ' + t("actual_yesterday") + '</p></article>';
    }).join("");
    $("border-table").querySelector("tbody").innerHTML =
      b.busiest_control_points.map(function (p) {
        return "<tr><td>" + p.name_zh + "</td><td>" + fmt(p.inbound) + "</td><td>" +
          fmt(p.outbound) + "</td><td>" + fmtSigned(p.net) + "</td></tr>";
      }).join("");
  }

  /* ---------- pyramid ---------- */
  var canvas, ctx;
  function drawPyramid(pyr, comparePyr) {
    if (!canvas || !pyr) return;
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth, h = Math.max(420, Math.min(620, w * 0.62));
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    var midX = w / 2, top = 8, bottom = h - 26;
    var rowH = (bottom - top) / 86;
    var maxVal = 0;
    [pyr, comparePyr].forEach(function (p) {
      if (!p) return;
      p.male.concat(p.female).forEach(function (v) { if (v > maxVal) maxVal = v; });
    });
    var scale = (midX - 44) / maxVal;
    ctx.font = "11px sans-serif";
    for (var age = 0; age <= 85; age++) {
      var y = bottom - (age + 1) * rowH;
      ctx.fillStyle = "#2f6fb2";
      ctx.fillRect(midX - pyr.male[age] * scale, y + 0.5, pyr.male[age] * scale, Math.max(1, rowH - 1));
      ctx.fillStyle = "#d96c4f";
      ctx.fillRect(midX, y + 0.5, pyr.female[age] * scale, Math.max(1, rowH - 1));
      if (comparePyr) {
        ctx.strokeStyle = "#14202b"; ctx.lineWidth = 1;
        ctx.strokeRect(midX - comparePyr.male[age] * scale, y + 0.5, comparePyr.male[age] * scale, Math.max(1, rowH - 1));
        ctx.strokeRect(midX, y + 0.5, comparePyr.female[age] * scale, Math.max(1, rowH - 1));
      }
      if (age % 10 === 0 || age === 85) {
        ctx.fillStyle = "#5b6b78"; ctx.textAlign = "center";
        ctx.fillText(age === 85 ? "85+" : String(age), midX, y + rowH - 1);
      }
    }
    ctx.fillStyle = "#5b6b78"; ctx.textAlign = "left";
    ctx.fillText(t("male") + " " + fmt(maxVal), 4, h - 8);
    ctx.textAlign = "right";
    ctx.fillText(t("female") + " " + fmt(maxVal), w - 4, h - 8);
    canvas._geom = { midX: midX, top: top, bottom: bottom, rowH: rowH, scale: scale };
  }
  function refreshPyramid(animate) {
    var target = currentPyramid();
    if (!target) return;
    var compare = state.compare ? pyramidForYear(state.compare) : null;
    var ind = E.indicators(target);
    $("pyramid-total").textContent = t("total") + " " + fmt(ind.total) + " " + t("people") +
      " · " + t("male") + " " + fmt(ind.male) + " · " + t("female") + " " + fmt(ind.female);
    var badge = $("pyramid-mode");
    if (state.mode === "live") { badge.textContent = t("live_now"); badge.className = "badge badge-model"; }
    else if (state.year <= 2026) { badge.textContent = state.year + " · " + t("historical"); badge.className = "badge badge-official"; }
    else { badge.textContent = state.year + " · " + t("projection"); badge.className = "badge badge-model"; }
    renderAgeResult(target);
    renderIndicators();
    var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (animate && state.displayPyr && !reduced) {
      state.tweenFrom = state.displayPyr;
      state.targetPyr = target;
      state.tweenStart = performance.now();
      requestAnimationFrame(tweenStep.bind(null, compare));
    } else {
      state.displayPyr = target;
      drawPyramid(target, compare);
    }
  }
  function tweenStep(compare, now) {
    var k = Math.min(1, (now - state.tweenStart) / 450);
    var from = state.tweenFrom, to = state.targetPyr;
    function mix(a, b) { return a.map(function (v, i) { return v + (b[i] - v) * k; }); }
    var pyr = { male: mix(from.male, to.male), female: mix(from.female, to.female) };
    state.displayPyr = pyr;
    drawPyramid(pyr, compare);
    if (k < 1) requestAnimationFrame(tweenStep.bind(null, compare));
  }
  function renderAgeResult(pyr) {
    pyr = pyr || currentPyramid();
    if (!pyr) return;
    var lo = Math.max(0, Math.min(85, parseInt($("age-from").value, 10) || 0));
    var hi = Math.max(lo, Math.min(85, parseInt($("age-to").value, 10) || 0));
    var m = 0, f = 0, total = 0;
    for (var i = 0; i <= 85; i++) {
      total += pyr.male[i] + pyr.female[i];
      if (i >= lo && i <= hi) { m += pyr.male[i]; f += pyr.female[i]; }
    }
    var label = lo === hi ? (lo === 85 ? "85+" : lo + " " + t("age")) :
      lo + "–" + (hi === 85 ? "85+" : hi) + " " + t("age");
    $("age-result").textContent = label + "：" + fmt(m + f) + " " + t("people") +
      "（" + t("male") + " " + fmt(m) + " · " + t("female") + " " + fmt(f) + "）· " +
      t("of_population") + " " + (100 * (m + f) / total).toFixed(2) + "%";
  }

  /* ---------- indicators & cohort ---------- */
  function renderIndicators() {
    if (!state.data) return;
    var pyr = E.livePyramid(basePyramid(), Date.now());
    var ind = E.indicators(pyr);
    var le = state.data.official.life_expectancy_2025;
    var cards = [
      [t("ind_median"), ind.median_age.toFixed(1) + " " + t("years_unit")],
      [t("ind_sex_ratio"), fmt(ind.sex_ratio)],
      [t("ind_elderly"), fmt(ind.aged_65_plus)],
      [t("ind_elderly_share"), ind.elderly_share_pct.toFixed(1) + "%"],
      [t("ind_dependency"), fmt(ind.overall_dependency)],
      [t("ind_elderly_dep") + " / " + t("ind_child_dep"),
       fmt(ind.elderly_dependency) + " / " + fmt(ind.child_dependency)],
      [t("ind_centenarians"), "≈ " + fmt(ind.centenarians_estimate)],
      [t("ind_life_exp"), t("male") + " " + le.male + " · " + t("female") + " " + le.female]
    ];
    $("indicator-cards").innerHTML = cards.map(function (c) {
      return '<article class="card"><h3>' + c[0] + '</h3><p class="card-num" style="font-size:1.5rem">' +
        c[1] + '</p></article>';
    }).join("");
  }
  function renderCohort() {
    if (!state.data) return;
    var birthYear = parseInt($("birth-year").value, 10);
    if (!birthYear) return;
    var age = Math.max(0, Math.min(85, 2026 - birthYear));
    var pyr = basePyramid();
    var cohorts = pyr.male.map(function (m, i) { return m + pyr.female[i]; });
    var total = cohorts.reduce(function (a, b) { return a + b; }, 0);
    var rank = 1 + cohorts.filter(function (v) { return v > cohorts[age]; }).length;
    var sexRatio = pyr.female[age] ? 1000 * pyr.male[age] / pyr.female[age] : 0;
    var cards = [
      [t("cohort_size") + "（" + (age === 85 ? "85+" : age + " " + t("age")) + "）", fmt(cohorts[age])],
      [t("of_population"), (100 * cohorts[age] / total).toFixed(2) + "%"],
      [t("cohort_rank"), "#" + rank + " · " + t("cohort_rank_of").replace("{n}", "86")],
      [t("sex_ratio_cohort"), fmt(sexRatio)],
      [t("male") + " / " + t("female"), fmt(pyr.male[age]) + " / " + fmt(pyr.female[age])]
    ];
    $("cohort-result").innerHTML = cards.map(function (c) {
      return '<article class="card"><h3>' + c[0] + '</h3><p class="card-num" style="font-size:1.5rem">' +
        c[1] + '</p></article>';
    }).join("") + (age === 85 ? '<p class="note">' + t("cohort_old_note") + "</p>" : "");
  }

  /* ---------- districts ---------- */
  function districtName(d) {
    return state.lang === "en" ? d.name_en :
      state.lang === "zh-CN" ? d.name_zh_cn : d.name_zh_hk;
  }
  function renderDistricts() {
    if (!state.districts) return;
    var grid = $("district-grid");
    grid.innerHTML = "";
    state.districts.districts.forEach(function (d) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "district-btn";
      b.setAttribute("data-code", d.code);
      b.innerHTML = '<span class="d-name"></span><span class="d-pop"></span>';
      b.querySelector(".d-name").textContent = districtName(d);
      b.querySelector(".d-pop").textContent = fmt(d.population_2025) + " " + t("people");
      b.addEventListener("click", function () { selectDistrict(d); });
      grid.appendChild(b);
    });
  }
  function renderDistrictDetail(d) {
    var groups = d.age_groups || {};
    function row(label, val) {
      return "<tr><td>" + label + "</td><td>" + val + "</td></tr>";
    }
    $("district-detail").innerHTML =
      "<h3>" + districtName(d) + (state.lang === "en" ? "" : " " + d.name_en) + "</h3>" +
      '<div class="table-scroll"><table><tbody>' +
      row(t("district_pop") + " (2025)", fmt(d.population_2025)) +
      row(t("male") + " / " + t("female"), fmt(d.male) + " / " + fmt(d.female)) +
      row(t("median_age"), d.median_age_2025 + " " + t("years_unit")) +
      row(t("elderly_share"), d.elderly_share_pct + "%") +
      row(t("density"), fmt(d.density_per_km2)) +
      row(t("land_area"), d.land_area_km2) +
      row(t("age_groups") + " 0–14 / 15–24 / 25–64 / 65+",
        [groups["0-14"], groups["15-24"], groups["25-64"], groups["65_and_over"]]
          .map(function (v) { return fmt(v || 0); }).join(" / ")) +
      "</tbody></table></div>";
  }


  /* ---------- milestones & humanised ---------- */
  function fmtDate(ms) {
    var d = new Date(ms + 8 * 3600 * 1000);
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") +
      "-" + String(d.getUTCDate()).padStart(2, "0");
  }
  function renderMilestones() {
    if (!state.data) return;
    var now = Date.now(), ms = E.milestone(now), snap = E.snapshot(now);
    var ind = E.indicators(E.livePyramid(basePyramid(), now));
    $("milestone-cards").innerHTML = [
      [t("milestone_next"), fmt(ms.target),
       t("milestone_eta").replace("{date}", fmtDate(ms.eta_ms))],
      [t("births_ytd"), fmt(E.birthsYearToDate(now)), t("births_ytd_sub")],
      [t("ind_elderly"), fmt(ind.aged_65_plus),
       ind.elderly_share_pct.toFixed(1) + "% · " + t("model_estimate")]
    ].map(function (c) {
      return '<article class="card"><h3>' + c[0] + '</h3><p class="card-num">' + c[1] +
        '</p><p class="card-sub">' + c[2] + "</p></article>";
    }).join("");
    var items = [
      t("human_elderly").replace("{n}", (100 / ind.elderly_share_pct).toFixed(1)),
      t("human_births").replace("{n}", Math.max(1, Math.round(snap.today.births.count / 25))),
      t("human_median").replace("{n}", ind.median_age.toFixed(0)),
      t("human_female").replace("{n}", fmt(ind.female - ind.male))
    ];
    $("human-list").innerHTML = items.map(function (i) { return "<li>" + i + "</li>"; }).join("");
  }

  /* ---------- share card ---------- */
  function drawShareCard() {
    var now = Date.now(), snap = E.snapshot(now);
    var c = document.createElement("canvas");
    c.width = 1200; c.height = 630;
    var g = c.getContext("2d");
    var grad = g.createLinearGradient(0, 0, 1200, 630);
    grad.addColorStop(0, "#0b3b5e"); grad.addColorStop(1, "#0e7c86");
    g.fillStyle = grad; g.fillRect(0, 0, 1200, 630);
    g.fillStyle = "#7fd1d9"; g.font = "800 54px sans-serif";
    g.fillText("HKPopLive", 70, 110);
    g.fillStyle = "#ffffff"; g.font = "600 34px sans-serif";
    g.fillText(t("clock_label"), 70, 185);
    g.font = "800 128px sans-serif";
    g.fillText(fmt(snap.population), 66, 330);
    g.font = "600 40px sans-serif";
    var net = snap.today.births.count - snap.today.deaths.count + snap.today.migration.count;
    g.fillText(t("today") + "  " + t("births") + " +" + fmt(snap.today.births.count) +
      " · " + t("deaths") + " −" + fmt(snap.today.deaths.count) +
      " · " + t("net_migration") + " " + fmtSigned(snap.today.migration.count) +
      " · " + t("net_change") + " " + fmtSigned(net), 70, 440);
    g.font = "400 32px sans-serif"; g.fillStyle = "#dbe9f2";
    g.fillText(fmtDate(now) + " · " + t("model_estimate") + " · hkpoplive.henrylok.me", 70, 540);
    return c;
  }
  function shareCardBlob(cb) { drawShareCard().toBlob(cb, "image/png"); }

  /* ---------- extra official statistics ---------- */
  function extraLabel(item) {
    return state.lang === "en" ? item.label_en :
      state.lang === "zh-CN" ? item.label_zh_cn : item.label_zh_hk;
  }
  function renderExtra() {
    var e = state.extra, sec = $("extra");
    if (!e) { sec.hidden = true; return; }
    sec.hidden = false;
    function card(title, value, sub) {
      return '<article class="card"><h3>' + title + '</h3><p class="card-num" style="font-size:1.6rem">' +
        value + '</p><p class="card-sub">' + sub + "</p></article>";
    }
    var lab = e.labour, hh = e.households;
    var labPeriod = state.lang === "en" ? lab.period_label_en :
      state.lang === "zh-CN" ? lab.period_label_zh_cn : lab.period_label_zh_hk;
    var hhPeriod = state.lang === "en" ? hh.period_label_en :
      state.lang === "zh-CN" ? hh.period_label_zh_cn : hh.period_label_zh_hk;
    $("extra-cards").innerHTML =
      card(t("marriages") + " (" + e.marriages.year + ")", fmt(e.marriages.value),
        t("crude_rate") + " " + e.marriages.crude_marriage_rate_per_1000_population) +
      card(t("divorces") + " (" + e.divorces.year + ")", fmt(e.divorces.value),
        t("crude_rate") + " " + e.divorces.crude_divorce_rate_per_1000_population) +
      card(t("labour_force") + " (" + labPeriod + ")", fmt(lab.labour_force),
        t("unemployment") + " " + lab.unemployment_rate_pct + "%" +
        (lab.provisional ? " · " + t("provisional") : "")) +
      card(t("households") + " (" + hhPeriod + ")", fmt(hh.domestic_households),
        t("household_size") + " " + hh.avg_household_size);
    var ma = e.births_by_mother_age;
    var maxPct = Math.max.apply(null, ma.groups.map(function (g) { return g.pct; }));
    $("mother-age").innerHTML = ma.groups.map(function (g) {
      return '<div class="bar-row"><span>' + extraLabel(g) + '</span>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' +
        (100 * g.pct / maxPct).toFixed(1) + '%"></div></div>' +
        "<span>" + fmt(g.count) + " · " + g.pct + "%</span></div>";
    }).join("") + '<p class="note">' + ma.year + " · " + t("total") + " " + fmt(ma.total) + "</p>";
    var cd = e.top_causes_of_death;
    var maxCause = cd.causes[0].count;
    $("causes").innerHTML = cd.causes.map(function (g) {
      return '<div class="bar-row"><span>' + g.rank + ". " + extraLabel(g) + '</span>' +
        '<div class="bar-track"><div class="bar-fill cause" style="width:' +
        (100 * g.count / maxCause).toFixed(1) + '%"></div></div>' +
        "<span>" + fmt(g.count) + " · " + g.pct + "%</span></div>";
    }).join("") + '<p class="note">' + cd.year + " · " + t("deaths") + " " + fmt(cd.total_deaths) + "</p>";
  }

  /* ---------- what-if scenario ---------- */
  function renderWhatIf() {
    if (!state.data) return;
    var fert = parseFloat($("fertility-slider").value);
    var mig = parseInt($("migration-slider").value, 10);
    $("fertility-out").textContent = "×" + fert.toFixed(2);
    $("migration-out").textContent = fmtSigned(mig);
    var r = E.projectScenario(state.data.including_fdh, fert, mig);
    $("whatif-result").innerHTML = [
      [t("whatif_result"), fmt(r.total2046)],
      [t("whatif_elderly"), r.elderly_share_pct.toFixed(1) + "%"],
      [t("whatif_median"), r.median_age.toFixed(1) + " " + t("years_unit")]
    ].map(function (c) {
      return '<article class="card"><h3>' + c[0] + '</h3><p class="card-num" style="font-size:1.6rem">' +
        c[1] + "</p></article>";
    }).join("");
  }

  /* ---------- district choropleth (lazy-loaded boundaries) ---------- */
  function selectDistrict(d) {
    state.selectedDistrict = d.code;
    document.querySelectorAll(".district-btn").forEach(function (x) {
      x.classList.toggle("is-active", x.getAttribute("data-code") === d.code);
    });
    document.querySelectorAll("#district-map path").forEach(function (x) {
      x.classList.toggle("is-active", x.getAttribute("data-code") === d.code);
    });
    renderDistrictDetail(d);
  }
  function renderDistrictMap() {
    var host = $("district-map");
    if (!state.geo || !state.districts) { host.innerHTML = ""; return; }
    var byCode = {};
    state.districts.districts.forEach(function (d) { byCode[d.code] = d; });
    var metric = state.districtMetric;
    var vals = state.districts.districts.map(function (d) { return d[metric]; });
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    var minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
    state.geo.features.forEach(function (f) {
      f.geometry.coordinates.forEach(function (ring) {
        ring.forEach(function (pt) {
          if (pt[0] < minLon) minLon = pt[0]; if (pt[0] > maxLon) maxLon = pt[0];
          if (pt[1] < minLat) minLat = pt[1]; if (pt[1] > maxLat) maxLat = pt[1];
        });
      });
    });
    var W = 900, H = 560;
    var sx = W / (maxLon - minLon), sy = H / (maxLat - minLat);
    var scale = Math.min(sx, sy * 1.05);
    function proj(pt) {
      return [((pt[0] - minLon) * scale).toFixed(1),
              (H - (pt[1] - minLat) * scale * 1.05).toFixed(1)];
    }
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    function colour(v) {
      var k = max > min ? (v - min) / (max - min) : 0;
      var lo = dark ? [19, 50, 66] : [214, 233, 242];
      var hi = dark ? [53, 182, 194] : [11, 59, 94];
      return "rgb(" + lo.map(function (c, i) {
        return Math.round(c + (hi[i] - c) * Math.pow(k, 0.6));
      }).join(",") + ")";
    }
    var paths = state.geo.features.map(function (f) {
      var d = byCode[f.properties.code];
      if (!d) return "";
      var path = f.geometry.coordinates.map(function (ring) {
        return ring.map(function (pt, i) {
          var p = proj(pt);
          return (i === 0 ? "M" : "L") + p[0] + " " + p[1];
        }).join("") + "Z";
      }).join("");
      var label = districtName(d) + " " + fmt(d[metric]) +
        (metric === "elderly_share_pct" ? "%" : "");
      return '<path d="' + path + '" fill="' + colour(d[metric]) +
        '" data-code="' + d.code + '" tabindex="0" role="button" aria-label="' + label +
        '"><title>' + label + "</title></path>";
    }).join("");
    host.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" aria-hidden="false">' + paths + "</svg>";
    host.querySelectorAll("path").forEach(function (p) {
      function go() { selectDistrict(byCode[p.getAttribute("data-code")]); }
      p.addEventListener("click", go);
      p.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); go(); }
      });
    });
    if (state.selectedDistrict && byCode[state.selectedDistrict])
      selectDistrict(byCode[state.selectedDistrict]);
  }

  /* ---------- theme ---------- */
  function updateThemeButton() {
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    var b = $("theme-toggle");
    if (!b) return;
    b.textContent = dark ? t("theme_light") : t("theme_dark");
    b.setAttribute("aria-pressed", dark);
  }

  function renderAll() {
    if (!state.data) return;
    renderClock(); renderWaterfall(); renderBorder(); renderMilestones();
    refreshPyramid(false); renderCohort(); renderDistricts(); renderDistrictMap();
    renderExtra(); renderWhatIf();
  }

  /* ---------- events ---------- */
  function initEvents() {
    document.querySelectorAll(".lang-switch button").forEach(function (b) {
      b.addEventListener("click", function () { applyLang(b.getAttribute("data-lang")); });
    });
    $("ticker-toggle").addEventListener("click", function () {
      state.tickerOn = !state.tickerOn;
      this.setAttribute("aria-pressed", state.tickerOn);
      this.textContent = state.tickerOn ? t("ticker_on") : t("ticker_off");
      if (!state.tickerOn) $("ticker").textContent = "";
      try { localStorage.setItem("hkpop_ticker", state.tickerOn ? "1" : "0"); } catch (e) {}
    });
    function setFdh(which) {
      state.fdh = which;
      $("fdh-incl").classList.toggle("is-active", which === "incl");
      $("fdh-excl").classList.toggle("is-active", which === "excl");
      $("fdh-incl").setAttribute("aria-pressed", which === "incl");
      $("fdh-excl").setAttribute("aria-pressed", which === "excl");
      refreshPyramid(true); renderCohort();
    }
    $("fdh-incl").addEventListener("click", function () { setFdh("incl"); });
    $("fdh-excl").addEventListener("click", function () { setFdh("excl"); });
    document.querySelectorAll("#age-presets .seg-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        var parts = b.getAttribute("data-range").split("-");
        $("age-from").value = parts[0]; $("age-to").value = parts[1];
        document.querySelectorAll("#age-presets .seg-btn").forEach(function (x) {
          x.classList.toggle("is-active", x === b);
        });
        renderAgeResult();
      });
    });
    ["age-from", "age-to"].forEach(function (id) {
      $(id).addEventListener("input", function () { renderAgeResult(); });
    });
    var slider = $("year-slider");
    slider.addEventListener("input", function () {
      state.mode = "year"; state.year = parseInt(slider.value, 10);
      $("year-output").textContent = slider.value;
      refreshPyramid(false);
    });
    $("year-live").addEventListener("click", function () {
      stopPlay(); state.mode = "live"; state.year = 2026;
      slider.value = 2026; $("year-output").textContent = "2026";
      refreshPyramid(true);
    });
    $("year-play").addEventListener("click", function () {
      if (state.playing) { stopPlay(); return; }
      state.playing = true;
      this.textContent = t("pause"); this.setAttribute("aria-pressed", "true");
      if (state.mode === "live" || state.year >= 2046) {
        state.year = 1961; state.mode = "year";
      }
      state.playTimer = setInterval(function () {
        state.year += 1;
        if (state.year > 2046) { state.year = 2046; stopPlay(); }
        slider.value = state.year; $("year-output").textContent = state.year;
        refreshPyramid(true);
      }, 650);
    });
    function stopPlay() {
      state.playing = false;
      if (state.playTimer) clearInterval(state.playTimer);
      $("year-play").textContent = t("play");
      $("year-play").setAttribute("aria-pressed", "false");
    }
    $("compare-year").addEventListener("change", function () {
      state.compare = this.value ? parseInt(this.value, 10) : null;
      refreshPyramid(false);
    });
    $("cohort-form").addEventListener("submit", function (ev) {
      ev.preventDefault(); renderCohort();
    });
    $("birth-year").addEventListener("input", renderCohort);
    canvas.addEventListener("mousemove", function (ev) {
      var g = canvas._geom, pyr = state.displayPyr;
      if (!g || !pyr) return;
      var rect = canvas.getBoundingClientRect();
      var x = ev.clientX - rect.left, y = ev.clientY - rect.top;
      var age = Math.floor((g.bottom - y) / g.rowH);
      var tip = $("pyramid-tooltip");
      if (age < 0 || age > 85) { tip.hidden = true; return; }
      var sex = x < g.midX ? "male" : "female";
      tip.hidden = false;
      tip.style.left = x + "px"; tip.style.top = y + "px";
      tip.textContent = (age === 85 ? "85+" : age) + " " + t("age") + " · " + t(sex) +
        " " + fmt(pyr[sex][age]);
    });
    canvas.addEventListener("mouseleave", function () { $("pyramid-tooltip").hidden = true; });
    $("theme-toggle").addEventListener("click", function () {
      var dark = document.documentElement.getAttribute("data-theme") === "dark";
      if (dark) document.documentElement.removeAttribute("data-theme");
      else document.documentElement.setAttribute("data-theme", "dark");
      try { localStorage.setItem("hkpop_theme", dark ? "light" : "dark"); } catch (e) {}
      updateThemeButton(); renderDistrictMap(); refreshPyramid(false);
    });
    $("share-card-btn").addEventListener("click", function () {
      shareCardBlob(function (blob) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "hkpoplive-" + fmtDate(Date.now()) + ".png";
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      });
    });
    $("share-btn").addEventListener("click", function () {
      var url = "https://hkpoplive.henrylok.me/";
      var text = t("share_title") + " " + fmt(E.snapshot(Date.now()).population);
      if (navigator.share) {
        shareCardBlob(function (blob) {
          var file = new File([blob], "hkpoplive.png", { type: "image/png" });
          var payload = { title: t("share_title"), text: text, url: url };
          if (navigator.canShare && navigator.canShare({ files: [file] }))
            payload.files = [file];
          navigator.share(payload).catch(function () {});
        });
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(text + " " + url);
        this.textContent = t("copied");
        var btn = this;
        setTimeout(function () { btn.textContent = t("share_now"); }, 2000);
      }
    });
    $("cohort-copy").addEventListener("click", function () {
      var url = location.origin + location.pathname +
        "?cohort=" + encodeURIComponent($("birth-year").value) + "#cohort";
      if (navigator.clipboard) navigator.clipboard.writeText(url);
      this.textContent = t("copied");
      var btn = this;
      setTimeout(function () { btn.textContent = t("copy_link"); }, 2000);
    });
    ["fertility-slider", "migration-slider"].forEach(function (id) {
      $(id).addEventListener("input", renderWhatIf);
    });
    $("whatif-reset").addEventListener("click", function () {
      $("fertility-slider").value = 1;
      if (state.projections.incl)
        $("migration-slider").value =
          Math.round(state.projections.incl.calibrated_migration_per_year / 5000) * 5000;
      renderWhatIf();
    });
    document.querySelectorAll("#district-metric .seg-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        state.districtMetric = b.getAttribute("data-metric");
        document.querySelectorAll("#district-metric .seg-btn").forEach(function (x) {
          x.classList.toggle("is-active", x === b);
        });
        renderDistrictMap();
      });
    });
    window.addEventListener("scroll", function () {
      $("mini-counter").hidden = window.scrollY < 520;
    }, { passive: true });
    var resizeTimer;
    window.addEventListener("resize", function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { refreshPyramid(false); }, 150);
    });
  }

  function init() {
    canvas = $("pyramid-canvas"); ctx = canvas.getContext("2d");
    try { state.tickerOn = localStorage.getItem("hkpop_ticker") !== "0"; } catch (e) {}
    var compareSel = $("compare-year");
    [1961, 1971, 1981, 1991, 2001, 2011, 2021, 2026, 2036, 2046].forEach(function (y) {
      var o = document.createElement("option");
      o.value = y; o.textContent = y; compareSel.appendChild(o);
    });
    initEvents();
    applyLang(detectLang());
    var cohortParam = new URLSearchParams(location.search).get("cohort");
    if (cohortParam && /^\d{4}$/.test(cohortParam)) $("birth-year").value = cohortParam;
    Promise.all([loadJSON("data/population.json"), loadJSON("data/border.json"),
                 loadJSON("data/districts.json"),
                 loadJSON("data/extra.json").catch(function () { return null; })])
      .then(function (res) {
        state.data = res[0]; state.border = res[1]; state.districts = res[2];
        state.extra = res[3];
        state.projections.incl = E.project(state.data.including_fdh, 8190400);
        state.projections.excl = E.project(state.data.excluding_fdh, 7610000);
        $("migration-slider").value =
          Math.round(state.projections.incl.calibrated_migration_per_year / 5000) * 5000;
        renderAll();
        var mapHost = $("district-map");
        if ("IntersectionObserver" in window) {
          var io = new IntersectionObserver(function (entries) {
            if (entries.some(function (e) { return e.isIntersecting; })) {
              io.disconnect();
              loadJSON("data/districts-geo.json").then(function (geo) {
                state.geo = geo; renderDistrictMap();
              }).catch(function () {});
            }
          }, { rootMargin: "400px" });
          io.observe(mapHost);
        }
        setInterval(renderClock, 250);
        setInterval(function () {
          if (state.mode === "live") refreshPyramid(false);
        }, 1000);
      })
      .catch(function (err) {
        $("pop-clock").textContent = t("load_error");
        if (window.console) console.error(err);
      });
    if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    }
  }
  document.addEventListener("DOMContentLoaded", init);
})();
