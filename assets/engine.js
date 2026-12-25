/* HKPopLive deterministic population model.
   Pure functions, no DOM: shared by the browser app and the Node test suite.

   Model summary (see methodology section on the site):
   - Baseline: C&SD mid-2026 provisional resident population 7,518,300 at
     2026-07-01 00:00 HKT.
   - Births / deaths / net migration are non-homogeneous Poisson processes
     with month, weekday and hour-of-day weights, discretised into 5-minute
     slots. Each slot's count is drawn from a seeded hash of (stream, slot),
     so every visitor at the same instant sees identical numbers and a
     refresh never resets the counters.
   - Annual rates are the official mid-2025 to mid-2026 flows:
     births 29,700, deaths 50,100, net migration +39,800.
*/
(function (global) {
  "use strict";

  var BASELINE_MS = Date.UTC(2026, 5, 30, 16, 0, 0); // 2026-07-01 00:00 HKT
  var SLOT_MS = 5 * 60 * 1000;
  var RATES = { births: 29700, deaths: 50100, migration: 39800 }; // per year
  var BIRTH_MALE_SHARE = 16200 / 31100; // 2025 births by sex
  var DEATH_MALE_SHARE = 28600 / 51500; // 2025 deaths by sex (rounded C&SD)
  var MIGRATION_MALE_SHARE = 0.47; // model assumption, documented

  // Relative weights, normalised to mean 1 at runtime.
  var HOUR = {
    // births peak in daytime (scheduled deliveries), trough overnight
    births: [0.55,0.5,0.48,0.48,0.5,0.58,0.72,0.9,1.15,1.3,1.35,1.3,1.2,1.25,1.3,1.28,1.2,1.1,1.0,0.92,0.85,0.75,0.66,0.6],
    // deaths peak in the morning, trough in the evening
    deaths: [0.95,0.92,0.9,0.9,0.95,1.05,1.15,1.2,1.18,1.12,1.08,1.05,1.02,1.0,0.98,0.96,0.94,0.92,0.9,0.9,0.9,0.92,0.94,0.95],
    migration: [0.25,0.18,0.15,0.15,0.2,0.35,0.6,0.95,1.25,1.4,1.45,1.45,1.4,1.4,1.42,1.4,1.35,1.25,1.1,0.95,0.8,0.65,0.5,0.35]
  };
  var WEEKDAY = { // index 0 = Sunday (HKT)
    births: [0.78, 1.08, 1.1, 1.1, 1.08, 1.05, 0.85],
    deaths: [1.0, 1.01, 1.0, 1.0, 1.0, 1.0, 0.99],
    migration: [0.92, 1.02, 1.02, 1.02, 1.02, 1.04, 0.96]
  };
  var MONTH = { // index 0 = January; deaths higher in winter
    births: [1.02, 0.98, 1.0, 0.99, 1.0, 0.99, 1.0, 1.01, 1.03, 1.03, 1.0, 0.99],
    deaths: [1.1, 1.08, 1.05, 1.0, 0.97, 0.94, 0.93, 0.93, 0.95, 0.98, 1.02, 1.07],
    migration: [0.98, 0.98, 1.02, 1.0, 1.0, 1.04, 1.04, 1.02, 1.02, 1.0, 0.98, 0.96]
  };
  function normalised(arr) {
    var m = arr.reduce(function (a, b) { return a + b; }, 0) / arr.length;
    return arr.map(function (v) { return v / m; });
  }
  ["births", "deaths", "migration"].forEach(function (k) {
    HOUR[k] = normalised(HOUR[k]);
    WEEKDAY[k] = normalised(WEEKDAY[k]);
    MONTH[k] = normalised(MONTH[k]);
  });

  function hash32(n) {
    n = (n ^ 61) ^ (n >>> 16);
    n = (n + (n << 3)) | 0;
    n = n ^ (n >>> 4);
    n = Math.imul(n, 0x27d4eb2d);
    n = n ^ (n >>> 15);
    return n >>> 0;
  }
  function slotUniform(streamSalt, slot) {
    // two independent hashes combined for a well-mixed uniform in [0,1)
    var h = hash32((slot | 0) ^ streamSalt) ^ hash32(Math.floor(slot / 4294967296) + streamSalt * 7919);
    return (h >>> 0) / 4294967296;
  }
  function poisson(lambda, u) {
    // inverse-CDF; lambda here is always < ~1 (5-minute slots)
    var p = Math.exp(-lambda), cdf = p, k = 0;
    while (u > cdf && k < 20) { k++; p *= lambda / k; cdf += p; }
    return k;
  }

  var SALTS = { births: 0x9e3779b9, deaths: 0x85ebca6b, migration: 0xc2b2ae35 };

  function hktParts(ms) {
    var d = new Date(ms + 8 * 3600 * 1000); // shift to HKT, read as UTC
    return { year: d.getUTCFullYear(), month: d.getUTCMonth(), date: d.getUTCDate(),
             weekday: d.getUTCDay(), hour: d.getUTCHours() };
  }
  function slotLambda(stream, slotStartMs) {
    var p = hktParts(slotStartMs);
    var perYear = RATES[stream];
    var slotsPerYear = 365.25 * 24 * 12;
    return (perYear / slotsPerYear) * HOUR[stream][p.hour] *
           WEEKDAY[stream][p.weekday] * MONTH[stream][p.month];
  }
  function slotCount(stream, slot) {
    return poisson(slotLambda(stream, BASELINE_MS + slot * SLOT_MS),
                   slotUniform(SALTS[stream], slot));
  }
  // Cumulative events from baseline up to time ms (completed slots only,
  // plus the current partial slot once its events are "due" — we count a
  // slot's events spread evenly inside the slot for a livelier clock).
  var prefixCache = { births: [0], deaths: [0], migration: [0] };
  function cumulative(stream, ms) {
    if (ms <= BASELINE_MS) return 0;
    var elapsedSlots = (ms - BASELINE_MS) / SLOT_MS;
    var full = Math.floor(elapsedSlots);
    var prefix = prefixCache[stream];
    while (prefix.length <= full) {
      var s = prefix.length - 1;
      prefix.push(prefix[s] + slotCount(stream, s));
    }
    var frac = elapsedSlots - full;
    return prefix[full] + Math.floor(slotCount(stream, full) * frac + 1e-9);
  }
  // Expected cumulative events (integral of intensity) from baseline to ms,
  // with a prefix cache of slot intensities so per-second calls stay cheap.
  var lambdaPrefix = { births: [0], deaths: [0], migration: [0] };
  function expectedCumulative(stream, ms) {
    if (ms <= BASELINE_MS) return 0;
    var elapsedSlots = (ms - BASELINE_MS) / SLOT_MS;
    var full = Math.floor(elapsedSlots);
    var prefix = lambdaPrefix[stream];
    while (prefix.length <= full) {
      var i = prefix.length - 1;
      prefix.push(prefix[i] + slotLambda(stream, BASELINE_MS + i * SLOT_MS));
    }
    var frac = elapsedSlots - full;
    return prefix[full] + slotLambda(stream, BASELINE_MS + full * SLOT_MS) * frac;
  }
  function expected(stream, fromMs, toMs) {
    // expected count (integral of intensity) between two instants
    if (toMs <= fromMs) return 0;
    return expectedCumulative(stream, toMs) - expectedCumulative(stream, fromMs);
  }
  // Expected-value population (fractional): baseline plus expected flows.
  // Ticks continuously; the headline integer remains the seeded Poisson count.
  function expectedPopulation(ms) {
    return 7518300 + expectedCumulative("births", ms)
                   - expectedCumulative("deaths", ms)
                   + expectedCumulative("migration", ms);
  }
  // Instantaneous rates at ms and mean waiting time to the next event.
  function currentRates(ms) {
    var out = {};
    ["births", "deaths", "migration"].forEach(function (stream) {
      var perHour = slotLambda(stream, ms) * 12; // 12 five-minute slots/hour
      out[stream] = { per_hour: perHour, per_day: perHour * 24,
                      expected_wait_minutes: perHour > 0 ? 60 / perHour : Infinity };
    });
    out.net_per_day = out.births.per_day - out.deaths.per_day + out.migration.per_day;
    return out;
  }
  function hktMidnightMs(ms) {
    var p = hktParts(ms);
    return Date.UTC(p.year, p.month, p.date) - 8 * 3600 * 1000;
  }

  // Next 10,000-person milestone at the long-run expected net rate.
  function milestone(ms) {
    var exp = expectedPopulation(ms);
    var target = Math.ceil((exp + 1) / 10000) * 10000;
    var netPerDay = (RATES.births - RATES.deaths + RATES.migration) / 365.25;
    var days = netPerDay > 0 ? (target - exp) / netPerDay : Infinity;
    return { target: target, expected_now: exp, net_per_day: netPerDay,
             days: days, eta_ms: ms + days * 86400000 };
  }
  // Model births since 1 Jan (HKT) of the current year. For 2026 the
  // pre-baseline half year uses the expected rate; after that, seeded counts.
  function birthsYearToDate(ms) {
    var p = hktParts(ms);
    var jan1 = Date.UTC(p.year, 0, 1) - 8 * 3600 * 1000;
    if (jan1 >= BASELINE_MS) return cumulative("births", ms) - cumulative("births", jan1);
    var preBaselineExpected = RATES.births * (BASELINE_MS - jan1) / (365.25 * 86400000);
    return Math.round(preBaselineExpected) + cumulative("births", ms);
  }

  function snapshot(ms) {
    var births = cumulative("births", ms);
    var deaths = cumulative("deaths", ms);
    var migration = cumulative("migration", ms);
    var midnight = hktMidnightMs(ms);
    function today(stream) {
      var count = cumulative(stream, ms) - cumulative(stream, midnight);
      var exp = expected(stream, midnight, ms);
      var half = 1.96 * Math.sqrt(Math.max(exp, 0.01));
      return { count: count, expected_so_far: exp,
               range_low: Math.max(0, Math.round(count - half)),
               range_high: Math.round(count + half) };
    }
    return {
      at: ms,
      population: 7518300 + births - deaths + migration,
      since_baseline: { births: births, deaths: deaths, migration: migration,
                        net: births - deaths + migration },
      today: { births: today("births"), deaths: today("deaths"), migration: today("migration") }
    };
  }

  /* ---- age structure helpers ---- */
  // Gompertz-style annual mortality probability by single age, sex-adjusted,
  // normalised by callers so total deaths match the official annual flow.
  function mortalityQ(age, sex, exact) {
    var a = (!exact && age >= 85) ? 88 : age; // representative age for 85+ group
    var q;
    if (a === 0) q = 0.0016;
    else if (a < 15) q = 0.00012;
    else q = 0.00015 + 0.000026 * Math.exp(0.115 * (a - 15));
    if (sex === "male") q *= 1.15; else q *= 0.6;
    return Math.min(q, 0.65);
  }
  function deathWeights(pyramid) {
    // expected deaths by age/sex, scaled to official annual deaths and sex split
    var out = { male: [], female: [] };
    ["male", "female"].forEach(function (sex) {
      var raw = pyramid[sex].map(function (pop, age) { return pop * mortalityQ(age, sex); });
      var sum = raw.reduce(function (x, y) { return x + y; }, 0);
      var target = RATES.deaths * (sex === "male" ? DEATH_MALE_SHARE : 1 - DEATH_MALE_SHARE);
      out[sex] = raw.map(function (v) { return v * target / sum; });
    });
    return out;
  }
  function migrationProfile() {
    // share of net migrants by age: concentrated at working ages, small child bump
    var w = [];
    for (var age = 0; age <= 85; age++) {
      var a = age >= 85 ? 88 : age;
      var v = Math.exp(-Math.pow(a - 33, 2) / (2 * 13 * 13)) +
              0.22 * Math.exp(-Math.pow(a - 7, 2) / (2 * 5 * 5)) +
              0.05 * Math.exp(-Math.pow(a - 62, 2) / (2 * 8 * 8));
      w.push(v);
    }
    var sum = w.reduce(function (x, y) { return x + y; }, 0);
    return w.map(function (v) { return v / sum; });
  }

  // Live pyramid: birthday ageing shift + cumulative births/deaths/migration
  function livePyramid(base, ms) {
    var snap = snapshot(ms);
    var years = Math.max(0, (ms - BASELINE_MS) / (365.25 * 86400000));
    var whole = Math.floor(years), frac = years - whole;
    function shifted(arr) {
      var out = new Array(arr.length).fill(0);
      for (var i = 0; i < arr.length; i++) {
        var j = Math.min(i + whole, arr.length - 1);
        out[j] += arr[i] * (1 - frac);
        out[Math.min(j + 1, arr.length - 1)] += arr[i] * frac;
      }
      return out;
    }
    var pyr = { male: shifted(base.male), female: shifted(base.female) };
    var dw = deathWeights(base);
    var yearsElapsed = snap.since_baseline.deaths / RATES.deaths;
    ["male", "female"].forEach(function (sex) {
      for (var i = 0; i < pyr[sex].length; i++) {
        pyr[sex][i] -= dw[sex][i] * yearsElapsed;
      }
    });
    pyr.male[0] += snap.since_baseline.births * BIRTH_MALE_SHARE;
    pyr.female[0] += snap.since_baseline.births * (1 - BIRTH_MALE_SHARE);
    var prof = migrationProfile();
    for (var i = 0; i < prof.length; i++) {
      pyr.male[i] += snap.since_baseline.migration * MIGRATION_MALE_SHARE * prof[i];
      pyr.female[i] += snap.since_baseline.migration * (1 - MIGRATION_MALE_SHARE) * prof[i];
    }
    ["male", "female"].forEach(function (sex) {
      pyr[sex] = pyr[sex].map(function (v) { return Math.max(0, v); });
    });
    return pyr;
  }

  function indicators(pyr) {
    var total = 0, male = 0, female = 0, cum = 0, median = 0;
    var byAge = pyr.male.map(function (m, i) { return m + pyr.female[i]; });
    byAge.forEach(function (v) { total += v; });
    pyr.male.forEach(function (v) { male += v; });
    pyr.female.forEach(function (v) { female += v; });
    for (var i = 0; i < byAge.length; i++) {
      if (cum + byAge[i] >= total / 2) {
        median = i + (byAge[i] ? (total / 2 - cum) / byAge[i] : 0);
        break;
      }
      cum += byAge[i];
    }
    function range(lo, hi) {
      var s = 0;
      for (var i = lo; i <= Math.min(hi, byAge.length - 1); i++) s += byAge[i];
      return s;
    }
    var young = range(0, 14), working = range(15, 64), old = range(65, 85);
    // centenarian model estimate: survival tail beyond 85 under mortalityQ
    var surv = 1, tailShare = 0, weights = [];
    for (var a = 85; a <= 110; a++) {
      weights.push(surv * Math.pow(0.94, a - 85)); // older cohorts were smaller
      surv *= (1 - Math.min(0.7, mortalityQ(a, "female", true) * 1.2));
    }
    var wsum = weights.reduce(function (x, y) { return x + y; }, 0);
    tailShare = weights.slice(15).reduce(function (x, y) { return x + y; }, 0) / wsum;
    return {
      total: total, male: male, female: female,
      median_age: median,
      sex_ratio: female ? 1000 * male / female : 0,
      aged_0_14: young, aged_15_64: working, aged_65_plus: old,
      elderly_share_pct: 100 * old / total,
      child_dependency: 1000 * young / working,
      elderly_dependency: 1000 * old / working,
      overall_dependency: 1000 * (young + old) / working,
      centenarians_estimate: Math.round(byAge[85] * tailShare)
    };
  }

  /* Cohort-component projection 2027-2046, anchored to C&SD 2046 headline
     total (8,190,400). Net migration is calibrated (constant per year) so
     the 2046 total matches the anchor; births rise gradually reflecting
     C&SD's assumed fertility rebound. This is a model, not an official
     single-age projection. */
  function runProjection(base, migrationPerYear, fertilityMultiplier) {
    var pyr = { male: base.male.slice(), female: base.female.slice() };
    var years = {};
    for (var year = 2027; year <= 2046; year++) {
      var t = (year - 2026) / 20;
      var births = RATES.births * (1 + 0.28 * t) * fertilityMultiplier;
      var next = { male: new Array(86).fill(0), female: new Array(86).fill(0) };
      ["male", "female"].forEach(function (sex) {
        for (var age = 0; age <= 85; age++) {
          var q = mortalityQ(age, sex) * Math.pow(0.995, year - 2026);
          var survivors = pyr[sex][age] * (1 - q);
          next[sex][Math.min(age + 1, 85)] += survivors;
        }
      });
      next.male[0] += births * BIRTH_MALE_SHARE;
      next.female[0] += births * (1 - BIRTH_MALE_SHARE);
      var prof = migrationProfile();
      for (var i = 0; i < 86; i++) {
        next.male[i] += migrationPerYear * MIGRATION_MALE_SHARE * prof[i];
        next.female[i] += migrationPerYear * (1 - MIGRATION_MALE_SHARE) * prof[i];
      }
      pyr = next;
      years[year] = { male: pyr.male.slice(), female: pyr.female.slice() };
    }
    var total = pyr.male.concat(pyr.female).reduce(function (x, y) { return x + y; }, 0);
    return { years: years, total2046: total, pyramid2046: pyr };
  }
  function project(base, anchorTotal2046) {
    var lo = -20000, hi = 200000, mid, res;
    for (var iter = 0; iter < 40; iter++) {
      mid = (lo + hi) / 2;
      res = runProjection(base, mid, 1);
      if (res.total2046 < anchorTotal2046) lo = mid; else hi = mid;
    }
    res.calibrated_migration_per_year = Math.round(mid);
    return res;
  }
  // What-if scenario (not a forecast): user-chosen fertility and migration.
  function projectScenario(base, fertilityMultiplier, migrationPerYear) {
    var res = runProjection(base, migrationPerYear, fertilityMultiplier);
    var ind = indicators(res.pyramid2046);
    return { total2046: res.total2046, elderly_share_pct: ind.elderly_share_pct,
             median_age: ind.median_age, aged_65_plus: ind.aged_65_plus };
  }

  var api = {
    BASELINE_MS: BASELINE_MS, RATES: RATES,
    BIRTH_MALE_SHARE: BIRTH_MALE_SHARE, DEATH_MALE_SHARE: DEATH_MALE_SHARE,
    cumulative: cumulative, expected: expected, snapshot: snapshot,
    expectedCumulative: expectedCumulative, expectedPopulation: expectedPopulation,
    currentRates: currentRates,
    hktMidnightMs: hktMidnightMs, mortalityQ: mortalityQ,
    deathWeights: deathWeights, migrationProfile: migrationProfile,
    livePyramid: livePyramid, indicators: indicators, project: project,
    milestone: milestone, birthsYearToDate: birthsYearToDate,
    projectScenario: projectScenario
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.HKPopEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
