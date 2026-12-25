#!/usr/bin/env node
/* HKPopLive test suite: node tests/run-tests.js */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");
const E = require(path.join(root, "assets/engine.js"));
const STR = require(path.join(root, "assets/i18n.js"));
const pop = require(path.join(root, "data/population.json"));
const border = require(path.join(root, "data/border.json"));
const districts = require(path.join(root, "data/districts.json"));

let passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log("ok - " + name); }
  catch (e) { console.error("FAIL - " + name + ": " + e.message); process.exitCode = 1; }
}
const sum = (a) => a.reduce((x, y) => x + y, 0);

/* --- data reconciliation --- */
check("baseline totals reconcile to official headline", () => {
  assert.strictEqual(sum(pop.including_fdh.male), 3411200);
  assert.strictEqual(sum(pop.including_fdh.female), 4107100);
  assert.strictEqual(sum(pop.including_fdh.male) + sum(pop.including_fdh.female), 7518300);
});
check("excluding-FDH totals reconcile and are smaller", () => {
  assert.strictEqual(sum(pop.excluding_fdh.male), 3406100);
  assert.strictEqual(sum(pop.excluding_fdh.female), 3756500);
  assert.ok(sum(pop.excluding_fdh.female) < sum(pop.including_fdh.female) - 300000);
});
check("86 age groups (0-84 + 85+), no negative counts", () => {
  for (const pyr of [pop.including_fdh, pop.excluding_fdh]) {
    assert.strictEqual(pyr.male.length, 86);
    assert.strictEqual(pyr.female.length, 86);
    assert.ok(pyr.male.concat(pyr.female).every((v) => v >= 0));
  }
});
check("history covers 1961-2026, excl-FDH from 1982", () => {
  assert.strictEqual(pop.history[0].year, 1961);
  assert.strictEqual(pop.history[pop.history.length - 1].year, 2026);
  assert.strictEqual(pop.history_excluding_fdh[0].year, 1982);
  const y2026 = pop.history[pop.history.length - 1];
  assert.strictEqual(sum(y2026.male) + sum(y2026.female), 7518300);
});
check("18 districts with population, median age, density", () => {
  assert.strictEqual(districts.districts.length, 18);
  for (const d of districts.districts) {
    assert.ok(d.population_2025 > 0, d.name_en);
    assert.ok(d.median_age_2025 >= 35 && d.median_age_2025 <= 60, d.name_en);
    assert.ok(d.density_per_km2 > 0, d.name_en);
    assert.ok(d.elderly_share_pct > 5 && d.elderly_share_pct < 45, d.name_en);
  }
});
check("border data sane and labelled as trips", () => {
  assert.ok(border.latest.inbound > 0 && border.latest.outbound > 0);
  assert.strictEqual(border.latest.net_total, border.latest.inbound - border.latest.outbound);
  assert.ok(/not a change in resident population/.test(border.meta.definition));
  assert.strictEqual(border.last_14_days.length, 14);
});

/* --- deterministic model --- */
const T = Date.UTC(2026, 11, 25, 8, 30, 0); // 2026-12-25 16:30 HKT
check("same instant gives identical snapshot (deterministic seed)", () => {
  const a = E.snapshot(T), b = E.snapshot(T);
  assert.deepStrictEqual(a, b);
});
check("population = baseline + births - deaths + migration", () => {
  const s = E.snapshot(T);
  assert.strictEqual(s.population,
    7518300 + s.since_baseline.births - s.since_baseline.deaths + s.since_baseline.migration);
});
check("today counters monotonic within the day", () => {
  const midnight = E.hktMidnightMs(T);
  let prev = { births: -1, deaths: -1, migration: -1 };
  for (let t = midnight; t < midnight + 86400000; t += 3600000) {
    const s = E.snapshot(t);
    for (const k of ["births", "deaths", "migration"]) {
      assert.ok(s.today[k].count >= prev[k], k + " went backwards");
      prev[k] = s.today[k].count;
    }
  }
});
check("daily expected flows near official annual rates", () => {
  const midnight = E.hktMidnightMs(T);
  const b = E.expected("births", midnight, midnight + 86400000);
  const d = E.expected("deaths", midnight, midnight + 86400000);
  const m = E.expected("migration", midnight, midnight + 86400000);
  assert.ok(b > 55 && b < 110, "births/day " + b);
  assert.ok(d > 110 && d < 170, "deaths/day " + d);
  assert.ok(m > 80 && m < 140, "migration/day " + m);
});
check("uncertainty ranges bracket the count", () => {
  const s = E.snapshot(T);
  for (const k of ["births", "deaths", "migration"]) {
    assert.ok(s.today[k].range_low <= s.today[k].count);
    assert.ok(s.today[k].range_high >= s.today[k].count);
  }
});
check("live pyramid total equals clock population, no negatives", () => {
  const pyr = E.livePyramid(pop.including_fdh, T);
  const total = sum(pyr.male) + sum(pyr.female);
  assert.ok(Math.abs(total - E.snapshot(T).population) < 2, total);
  assert.ok(pyr.male.concat(pyr.female).every((v) => v >= 0));
});
check("indicators plausible", () => {
  const ind = E.indicators(pop.including_fdh);
  assert.ok(ind.median_age > 46 && ind.median_age < 51, ind.median_age);
  assert.ok(ind.elderly_share_pct > 23 && ind.elderly_share_pct < 26);
  assert.ok(ind.sex_ratio > 820 && ind.sex_ratio < 845);
  assert.ok(ind.centenarians_estimate > 500 && ind.centenarians_estimate < 8000);
});
check("death weights sum to official annual deaths and skew old", () => {
  const dw = E.deathWeights(pop.including_fdh);
  const total = sum(dw.male) + sum(dw.female);
  assert.ok(Math.abs(total - 50100) < 1, total);
  const old = sum(dw.male.slice(65)) + sum(dw.female.slice(65));
  assert.ok(old / total > 0.75, "65+ share of deaths " + old / total);
});
check("migration profile concentrated at working ages, sums to 1", () => {
  const p = E.migrationProfile();
  assert.ok(Math.abs(sum(p) - 1) < 1e-9);
  assert.ok(sum(p.slice(20, 55)) > 0.65);
});
check("projection hits 2046 anchor and ages", () => {
  const pr = E.project(pop.including_fdh, 8190400);
  assert.ok(Math.abs(pr.total2046 - 8190400) < 1000, pr.total2046);
  const ind46 = E.indicators(pr.years[2046]);
  const ind26 = E.indicators(pop.including_fdh);
  assert.ok(ind46.elderly_share_pct > ind26.elderly_share_pct + 5);
  assert.ok(ind46.median_age > ind26.median_age + 3);
});

/* --- i18n & files --- */
check("i18n keys complete across zh-HK / zh-CN / en", () => {
  const base = Object.keys(STR["zh-HK"]).sort();
  for (const lang of ["zh-CN", "en"]) {
    assert.deepStrictEqual(Object.keys(STR[lang]).sort(), base, lang);
  }
  for (const lang of Object.keys(STR)) {
    for (const k of base) assert.ok(STR[lang][k].length > 0, lang + ":" + k);
  }
});
check("every data-i18n key in index.html exists", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length > 30);
  for (const k of keys) assert.ok(STR["zh-HK"][k], "missing key " + k);
});
check("JS files parse", () => {
  for (const f of ["assets/engine.js", "assets/i18n.js", "assets/app.js", "sw.js"]) {
    new Function(fs.readFileSync(path.join(root, f), "utf8"));
  }
});
check("no personal email or trackers in shipped files", () => {
  const files = ["index.html", "embed.html", "README.md", "assets/app.js",
    "assets/engine.js", "assets/i18n.js", "api.json"];
  for (const f of files) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) continue;
    const s = fs.readFileSync(p, "utf8");
    assert.ok(!/muse\.ai/.test(s), f + " contains muse.ai");
    assert.ok(!/google-analytics|gtag\(|facebook\.net|hotjar/.test(s), f + " tracker");
  }
});
check("CSV download reconciles", () => {
  const lines = fs.readFileSync(path.join(root, "population-by-age-sex.csv"), "utf8")
    .trim().split("\n").slice(1);
  assert.strictEqual(lines.length, 86);
  let m = 0, f = 0;
  for (const line of lines) {
    const c = line.split(",");
    m += Number(c[1]); f += Number(c[2]);
  }
  assert.strictEqual(m, 3411200);
  assert.strictEqual(f, 4107100);
});


/* --- live-feel expected value --- */
check("expected population ticks continuously and monotonically (net)", () => {
  const t0 = Date.UTC(2026, 11, 25, 8, 53, 0);
  const a = E.expectedPopulation(t0), b = E.expectedPopulation(t0 + 1000),
        c = E.expectedPopulation(t0 + 3600000);
  assert.ok(b > a && c > b, "expected value should rise second by second");
  assert.ok(c - a > 0 && c - a < 10, "hourly drift sane, got " + (c - a));
  const week = E.expectedPopulation(t0 + 7 * 86400000) - a;
  assert.ok(Math.abs(week / 7 - 53) < 20, "weekly drift ~ net 53/day, got " + week / 7);
  assert.ok(Math.abs(a - E.snapshot(t0).population) < 1000,
    "expected value stays near seeded integer count");
});
check("expected() matches expectedCumulative difference", () => {
  const t0 = Date.UTC(2026, 11, 25, 0, 0, 0), t1 = t0 + 86400000;
  for (const stream of ["births", "deaths", "migration"]) {
    const d = E.expectedCumulative(stream, t1) - E.expectedCumulative(stream, t0);
    assert.ok(Math.abs(E.expected(stream, t0, t1) - d) < 1e-9);
    assert.ok(d > 0);
  }
});
check("current rates and expected waits are sane", () => {
  const r = E.currentRates(Date.UTC(2026, 11, 25, 8, 53, 0)); // 16:53 HKT
  assert.ok(r.births.per_day > 50 && r.births.per_day < 130);
  assert.ok(r.deaths.per_day > 90 && r.deaths.per_day < 200);
  assert.ok(r.migration.per_day > 40 && r.migration.per_day < 200);
  for (const k of ["births", "deaths", "migration"]) {
    assert.ok(r[k].expected_wait_minutes > 3 && r[k].expected_wait_minutes < 60);
    assert.ok(Math.abs(r[k].expected_wait_minutes - 1440 / r[k].per_day) < 0.01);
  }
});


/* --- improvement batches: milestones, scenario, extra data, geo --- */
check("milestone is next 10k with sane ETA", () => {
  const m = E.milestone(Date.UTC(2026, 11, 25, 9, 0, 0));
  assert.strictEqual(m.target % 10000, 0);
  assert.ok(m.target > m.expected_now && m.target - m.expected_now <= 10000);
  assert.ok(m.days > 0 && m.days < 400, "days " + m.days);
  assert.ok(Math.abs(m.net_per_day - 53.1) < 1);
});
check("births year-to-date is model-sane", () => {
  const n = E.birthsYearToDate(Date.UTC(2026, 11, 25, 9, 0, 0));
  assert.ok(n > 20000 && n < 40000, "births YTD " + n);
  const later = E.birthsYearToDate(Date.UTC(2027, 5, 30, 16, 0, 0));
  assert.ok(later > 5000 && later < 25000, "2027 H1 births " + later);
});
check("what-if scenario responds to fertility and migration", () => {
  const pop = JSON.parse(fs.readFileSync(path.join(root, "data/population.json"), "utf8"));
  const base = E.projectScenario(pop.including_fdh, 1, 80000);
  const lowFert = E.projectScenario(pop.including_fdh, 0.5, 80000);
  const noMig = E.projectScenario(pop.including_fdh, 1, 0);
  assert.ok(lowFert.total2046 < base.total2046);
  assert.ok(lowFert.elderly_share_pct > base.elderly_share_pct);
  assert.ok(noMig.total2046 < base.total2046 - 1000000);
  assert.ok(base.total2046 > 7500000 && base.total2046 < 9000000);
});
check("extra.json reconciles and carries sources", () => {
  const e = JSON.parse(fs.readFileSync(path.join(root, "data/extra.json"), "utf8"));
  assert.ok(e.marriages.value > 0 && e.marriages.source);
  assert.ok(e.divorces.value > 0 && e.divorces.source);
  const maSum = e.births_by_mother_age.groups.reduce((a, g) => a + g.count, 0);
  assert.ok(Math.abs(maSum - e.births_by_mother_age.total) <= 10, "mother-age sum " + maSum);
  const causeSum = e.top_causes_of_death.causes.reduce((a, g) => a + g.count, 0) +
    e.top_causes_of_death.other_causes;
  assert.strictEqual(causeSum, e.top_causes_of_death.total_deaths);
  assert.ok(e.labour.unemployment_rate_pct > 0 && e.labour.source);
  assert.ok(e.households.domestic_households > 0 && e.households.avg_household_size > 0);
});
check("district boundaries match district codes", () => {
  const geo = JSON.parse(fs.readFileSync(path.join(root, "data/districts-geo.json"), "utf8"));
  const dist = JSON.parse(fs.readFileSync(path.join(root, "data/districts.json"), "utf8"));
  assert.strictEqual(geo.features.length, 18);
  const codes = geo.features.map(f => f.properties.code).sort();
  assert.deepStrictEqual(codes, dist.districts.map(d => d.code).sort());
  for (const f of geo.features) {
    assert.ok(f.geometry.coordinates.length >= 1);
    for (const ring of f.geometry.coordinates) {
      assert.ok(ring.length >= 4);
      assert.deepStrictEqual(ring[0], ring[ring.length - 1], "ring closed");
    }
  }
  assert.ok(fs.statSync(path.join(root, "data/districts-geo.json")).size < 500000);
});
check("social preview is 1200x630 (SVG committed; PNG optional)", () => {
  const svg = fs.readFileSync(path.join(root, "docs/social-preview.svg"), "utf8");
  assert.ok(svg.includes('width="1200"') && svg.includes('height="630"'), "SVG dimensions");
  const pngPath = path.join(root, "docs/social-preview.png");
  if (!fs.existsSync(pngPath)) {
    console.log("     (skip PNG check: docs/social-preview.png not in repo)");
    return;
  }
  const buf = fs.readFileSync(pngPath);
  assert.strictEqual(buf.readUInt32BE(16), 1200);
  assert.strictEqual(buf.readUInt32BE(20), 630);
});

console.log("\n" + passed + " checks passed" + (process.exitCode ? " (with failures)" : ""));
