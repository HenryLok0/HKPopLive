#!/usr/bin/env python3
"""Build HKPopLive static data files from raw open-data downloads in data-raw/.

Sources (fetched 2026-12-25):
  csd-110-01002.json   C&SD Table 110-01002  Population by sex and age (single year, 85+ top-coded)
  csd-110-01002A.json  C&SD Table 110-01002A Mid-year population excl. foreign domestic helpers, by sex and age
  csd-110-06811.json   C&SD Table 110-06811  District land-based non-institutional population by sex and age
  csd-110-06831.json   C&SD Table 110-06831  Median age by district
  csd-110-02001.json   C&SD Table 110-02001  Land area / land population / density by district
  immd.csv             Immigration Department daily passenger traffic
Figures in C&SD tables are in thousands rounded to 0.1k; we convert to persons
and reconcile sex totals to the official headline totals by proportional
scaling, documenting the adjustment in the output metadata.
"""
import csv, json, collections, os, sys

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "data-raw")
OUT = os.path.join(ROOT, "data")
os.makedirs(OUT, exist_ok=True)

AGES = list(range(85)) + ["85+"]  # 0..84, 85+


def age_key(a):
    return "85_and_over" if a == "85+" else ("zero" if a == 0 else str(a))


def load(tid):
    with open(os.path.join(RAW, f"csd-{tid}.json")) as f:
        return json.load(f)["dataSet"]


def pyramid(ds, period):
    """Return {'male':[persons...], 'female':[...]} for a period, Number ('000)."""
    out = {"male": [0] * len(AGES), "female": [0] * len(AGES)}
    for r in ds:
        if r["period"] != period or r["svDesc"] != "Number ('000)":
            continue
        if r["SEX"] not in ("M", "F"):
            continue
        a = str(r["AGE"])
        if a == "":
            continue
        idx = 85 if a == "85_and_over" else (0 if a == "zero" else int(a))
        out["male" if r["SEX"] == "M" else "female"][idx] = round((r["figure"] or 0) * 1000)
    return out


def reconcile(pyr, official):
    """Scale each sex proportionally so totals match official headline totals."""
    notes = {}
    for sex in ("male", "female"):
        s = sum(pyr[sex])
        target = official[sex]
        if s != target:
            scaled = [round(v * target / s) for v in pyr[sex]]
            diff = target - sum(scaled)
            # absorb residual into the largest cohort
            i = max(range(len(scaled)), key=lambda k: scaled[k])
            scaled[i] += diff
            notes[sex] = {"table_sum": s, "official": target, "residual_absorbed": diff}
            pyr[sex] = scaled
    return pyr, notes


def main():
    ds_incl = load("110-01002")
    ds_excl = load("110-01002A")

    official_incl = {"male": 3411200, "female": 4107100}  # mid-2026 provisional headline
    incl, notes_incl = reconcile(pyramid(ds_incl, "202606"), official_incl)
    # Excl-FDH official totals are the table's own sex totals (no separate headline);
    # reconcile to the table total rows.
    excl_raw = pyramid(ds_excl, "202606")
    excl_totals = {}
    for r in ds_excl:
        if r["period"] == "202606" and r["svDesc"] == "Number ('000)" and str(r["AGE"]) == "" and r["SEX"] in ("M", "F"):
            excl_totals["male" if r["SEX"] == "M" else "female"] = round(r["figure"] * 1000)
    excl, notes_excl = reconcile(excl_raw, excl_totals)

    history = []
    for year in range(1961, 2027):
        p = pyramid(ds_incl, f"{year}06")
        if sum(p["male"]) == 0:
            continue
        history.append({"year": year, "male": p["male"], "female": p["female"]})
    history_excl = []
    for year in range(1982, 2027):
        p = pyramid(ds_excl, f"{year}06")
        if sum(p["male"]) == 0:
            continue
        history_excl.append({"year": year, "male": p["male"], "female": p["female"]})

    population = {
        "meta": {
            "generated": "2026-12-25",
            "baseline_label": "Mid-2026 provisional (C&SD, released 2026-08-18)",
            "baseline_instant_hkt": "2026-07-01T00:00:00+08:00",
            "source_tables": ["110-01002", "110-01002A"],
            "unit_note": "C&SD publishes thousands to 0.1k; converted to persons and reconciled to official sex totals by proportional scaling.",
            "reconciliation": {"including_fdh": notes_incl, "excluding_fdh": notes_excl},
            "age_note": "Single year of age 0-84 plus 85+ top-coded group, as published.",
        },
        "official": {
            "total": 7518300, "male": 3411200, "female": 4107100,
            "births_mid2025_mid2026": 29700,
            "deaths_mid2025_mid2026": 50100,
            "net_migration_mid2025_mid2026": 39800,
            "net_change_mid2025_mid2026": 19400,
            "births_2025_male": 16200, "births_2025_female": 14900,
            "life_expectancy_2025": {"male": 83.3, "female": 88.7},
        },
        "ages": [str(a) for a in AGES],
        "including_fdh": incl,
        "excluding_fdh": excl,
        "history": history,
        "history_excluding_fdh": history_excl,
        "projection_anchors": {
            "source": "C&SD Hong Kong Population Projections 2022-2046 (2021 base, released 2023-08-15)",
            "total_2046": 8190400,
            "elderly_share_2046_excl_fdh_pct": 36.0,
            "median_age_2046": 53.4,
            "note": "Year-by-year pyramids after 2026 are a cohort-component model anchored to these C&SD 2046 headline figures; they are not official C&SD single-age projections.",
        },
    }
    with open(os.path.join(OUT, "population.json"), "w") as f:
        json.dump(population, f, separators=(",", ":"))

    # CSV download: baseline pyramid
    with open(os.path.join(ROOT, "population-by-age-sex.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["age", "male_including_fdh", "female_including_fdh",
                    "male_excluding_fdh", "female_excluding_fdh",
                    "reference", "source"])
        for i, a in enumerate(AGES):
            w.writerow([a, incl["male"][i], incl["female"][i],
                        excl["male"][i], excl["female"][i],
                        "mid-2026 provisional", "C&SD Tables 110-01002 / 110-01002A"])

    api = {
        "name": "HKPopLive static API",
        "version": 1,
        "generated": "2026-12-25",
        "description": "Hong Kong resident population baseline, vital-event rates and open-data endpoints. Live figures on the site are a deterministic model from the mid-2026 official baseline; see methodology.",
        "baseline": {"label": "mid-2026 provisional", "total": 7518300, "male": 3411200, "female": 4107100},
        "annual_rates_mid2025_mid2026": {"births": 29700, "deaths": 50100, "net_migration": 39800, "net_change": 19400},
        "endpoints": {
            "population_by_age_sex_json": "data/population.json",
            "population_by_age_sex_csv": "population-by-age-sex.csv",
            "border_daily_json": "data/border.json",
            "districts_json": "data/districts.json",
        },
        "sources": ["C&SD Tables 110-01002, 110-01002A, 110-02001, 110-06811, 110-06831",
                    "Immigration Department daily passenger traffic (DATA.GOV.HK)"],
        "licence_note": "Data under the respective Hong Kong open-data terms with attribution; site code all rights reserved.",
    }
    with open(os.path.join(ROOT, "api.json"), "w") as f:
        json.dump(api, f, indent=2)

    build_districts()
    build_border()
    print("incl totals", sum(incl["male"]), sum(incl["female"]))
    print("excl totals", sum(excl["male"]), sum(excl["female"]), excl_totals)
    print("history years", history[0]["year"], "-", history[-1]["year"], len(history))


DISTRICT_ZH = {
    "Central and Western": ("中西區", "中西区", "Hong Kong Island"),
    "Wan Chai": ("灣仔區", "湾仔区", "Hong Kong Island"),
    "Eastern": ("東區", "东区", "Hong Kong Island"),
    "Southern": ("南區", "南区", "Hong Kong Island"),
    "Yau Tsim Mong": ("油尖旺區", "油尖旺区", "Kowloon"),
    "Sham Shui Po": ("深水埗區", "深水埗区", "Kowloon"),
    "Kowloon City": ("九龍城區", "九龙城区", "Kowloon"),
    "Wong Tai Sin": ("黃大仙區", "黄大仙区", "Kowloon"),
    "Kwun Tong": ("觀塘區", "观塘区", "Kowloon"),
    "Tsuen Wan": ("荃灣區", "荃湾区", "New Territories"),
    "Tuen Mun": ("屯門區", "屯门区", "New Territories"),
    "Yuen Long": ("元朗區", "元朗区", "New Territories"),
    "North": ("北區", "北区", "New Territories"),
    "Tai Po": ("大埔區", "大埔区", "New Territories"),
    "Sai Kung": ("西貢區", "西贡区", "New Territories"),
    "Sha Tin": ("沙田區", "沙田区", "New Territories"),
    "Kwai Tsing": ("葵青區", "葵青区", "New Territories"),
    "Islands": ("離島區", "离岛区", "New Territories"),
}


def build_districts():
    ds_age = load("110-06811")
    ds_med = load("110-06831")
    ds_area = load("110-02001")
    districts = {}
    for r in ds_age:
        if r["period"] != "2025" or r["svDesc"] != "No. ('000)" or not r["DC"]:
            continue
        d = districts.setdefault(r["DCDesc"], {"code": r["DC"], "name_en": r["DCDesc"]})
        if r["SEX"] == "" and str(r["AGE"]) == "":
            d["population_2025"] = round(r["figure"] * 1000)
        if r["SEX"] == "" and str(r["AGE"]) in ("0-14", "15-24", "25-64", "65_and_over"):
            d.setdefault("age_groups", {})[str(r["AGE"])] = round(r["figure"] * 1000)
        if str(r["AGE"]) == "" and r["SEX"] in ("M", "F"):
            d["male" if r["SEX"] == "M" else "female"] = round(r["figure"] * 1000)
    for r in ds_med:
        if r["period"] != "2025" or not r.get("DC"):
            continue
        # both-sexes median age row
        if r.get("SEX") in ("", None) and r.get("sv") == "MED_AGE_POP":
            if r["DCDesc"] in districts:
                districts[r["DCDesc"]]["median_age_2025"] = r["figure"]
    for r in ds_area:
        if r["period"] != "2025" or not r["DC"]:
            continue
        d = districts.get(r["DCDesc"])
        if not d:
            continue
        if r["sv"] == "LA":
            d["land_area_km2"] = r["figure"]
        elif "Persons per" in r["svDesc"]:
            d["density_per_km2"] = r["figure"]
        elif "Number" in r["svDesc"]:
            d["land_population_2025"] = round(r["figure"] * 1000)
    out = []
    for name, d in districts.items():
        zh, zhs, region = DISTRICT_ZH[name]
        d.update({"name_zh_hk": zh, "name_zh_cn": zhs, "region": region})
        if d.get("population_2025") and d.get("age_groups", {}).get("65_and_over"):
            d["elderly_share_pct"] = round(100 * d["age_groups"]["65_and_over"] / d["population_2025"], 1)
        out.append(d)
    out.sort(key=lambda d: d["code"])
    payload = {
        "meta": {
            "year": 2025,
            "definition": "Land-based non-institutional population (excludes institutional and marine population); not directly comparable with the territory-wide resident population estimate.",
            "sources": ["C&SD Table 110-06811", "C&SD Table 110-06831", "C&SD Table 110-02001"],
            "generated": "2026-12-25",
        },
        "districts": out,
    }
    with open(os.path.join(OUT, "districts.json"), "w") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print("districts", len(out), "median ages set:", sum(1 for d in out if "median_age_2025" in d))


def build_border():
    sys.path.insert(0, os.path.dirname(__file__))
    import update_border
    update_border.build(os.path.join(RAW, "immd.csv"), os.path.join(OUT, "border.json"))


if __name__ == "__main__":
    main()
