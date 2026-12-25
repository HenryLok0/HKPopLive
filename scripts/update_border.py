#!/usr/bin/env python3
"""Fetch Immigration Department daily passenger traffic and build data/border.json.

These are passenger trips through control points, NOT changes in the resident
population: the same person crossing twice is counted twice. The site presents
them separately from the resident-population clock.

Used by .github/workflows/update-data.yml (daily) and locally by build_data.py.
Exits non-zero on validation failure so a bad upstream file never gets committed.
"""
import csv, json, os, sys, urllib.request, collections, datetime

URL = "https://www.immd.gov.hk/opendata/hkt/transport/immigration_clearance/statistics_on_daily_passenger_traffic.csv"
CATS = ["hk_residents", "mainland_visitors", "other_visitors"]


def parse(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))
    header, body = rows[0], rows[1:]
    if len(header) < 7:
        raise ValueError(f"unexpected header: {header}")
    by_date = collections.defaultdict(list)
    for r in body:
        if len(r) < 7 or not r[0].strip():
            continue
        by_date[r[0].strip()].append(r)
    if not by_date:
        raise ValueError("no data rows")

    def dkey(s):
        return datetime.datetime.strptime(s, "%d-%m-%Y").date()

    dates = sorted(by_date, key=dkey)
    series = []
    for ds in dates[-14:]:
        net = {c: 0 for c in CATS}
        inn = out = 0
        for r in by_date[ds]:
            direction = r[2].strip()
            vals = [int(r[3] or 0), int(r[4] or 0), int(r[5] or 0)]
            sign = 1 if direction == "入境" else -1
            for c, v in zip(CATS, vals):
                net[c] += sign * v
            if sign > 0:
                inn += int(r[6] or 0)
            else:
                out += int(r[6] or 0)
        series.append({"date": dkey(ds).isoformat(), "net": net,
                       "net_total": inn - out, "inbound": inn, "outbound": out})

    latest = dates[-1]
    points = {}
    for r in by_date[latest]:
        p = points.setdefault(r[1].strip(), {"name_zh": r[1].strip(), "inbound": 0, "outbound": 0})
        p["inbound" if r[2].strip() == "入境" else "outbound"] += int(r[6] or 0)
    busiest = sorted(points.values(), key=lambda p: -(p["inbound"] + p["outbound"]))[:8]
    for p in busiest:
        p["total"] = p["inbound"] + p["outbound"]
        p["net"] = p["inbound"] - p["outbound"]

    last = series[-1]
    if last["inbound"] <= 0 or last["outbound"] <= 0:
        raise ValueError("latest day has zero flow; refusing to publish")
    return {
        "meta": {
            "source": "Immigration Department, Statistics on Daily Passenger Traffic (DATA.GOV.HK)",
            "source_url": URL,
            "definition": "Passenger trips through control points. The same person crossing twice is counted twice; this is not a change in resident population.",
            "latest_date": last["date"],
        },
        "latest": last,
        "last_14_days": series,
        "busiest_control_points": busiest,
    }


def build(csv_path, out_path):
    payload = parse(csv_path)
    with open(out_path, "w") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print("border latest", payload["latest"])
    return payload


if __name__ == "__main__":
    src = sys.argv[1] if len(sys.argv) > 1 else "/tmp/immd.csv"
    if src.startswith("http"):
        urllib.request.urlretrieve(URL, "/tmp/immd.csv")
        src = "/tmp/immd.csv"
    build(src, os.path.join(os.path.dirname(__file__), "..", "data", "border.json"))
