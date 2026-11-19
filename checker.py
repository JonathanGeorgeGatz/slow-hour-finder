#!/usr/bin/env python3
"""The Slow Hour Finder — independent referee (EP34).
Implements RULES.md from scratch: integer cents / integer minutes, round-half-up.
Usage: checker.py sales.csv timesheet.csv [--target 30] [--min-staff 1] [--ot-threshold 40] [--ot-mult 1.5]
Prints a canonical JSON result for cross-implementation comparison.
"""
import sys, json, re, argparse
from datetime import date

def div_hu(num, den):
    if num < 0:
        return -div_hu(-num, den)
    return (2 * num + den) // (2 * den)

DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
MONEY_RE = re.compile(r"^(-?)(\d+)(?:\.(\d{1,2}))?$")
RATE_RE = re.compile(r"^(\d+)(?:\.(\d{1,2}))?$")
STAMP_RE = re.compile(r"^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$")

def valid_date(s):
    m = DATE_RE.match(s)
    if not m:
        return None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        return date(y, mo, d)
    except ValueError:
        return None

def epoch_day(dt):  # days since 1970-01-01 via proleptic ordinal (independent of the JS algorithm)
    return dt.toordinal() - date(1970, 1, 1).toordinal()

def parse_money(s):
    m = MONEY_RE.match(s.strip())
    if not m:
        return None
    frac = (m.group(3) or "")
    cents = int(m.group(2)) * 100 + (int((frac + "0")[:2]) if frac else 0)
    return -cents if m.group(1) == "-" else cents

def parse_rate(s):
    m = RATE_RE.match(s.strip())
    if not m:
        return None
    frac = (m.group(2) or "")
    return int(m.group(1)) * 100 + (int((frac + "0")[:2]) if frac else 0)

def parse_stamp(s):
    m = STAMP_RE.match(s.strip())
    if not m:
        return None
    dt = valid_date(m.group(1))
    if dt is None:
        return None
    hh, mm = int(m.group(2)), int(m.group(3))
    if hh > 23 or mm > 59:
        return None
    return epoch_day(dt) * 1440 + hh * 60 + mm

def split_csv(text):
    lines = text.replace("\r", "").split("\n")
    while lines and lines[-1] == "":
        lines.pop()
    return [l.split(",") for l in lines]

def run(sales_text, ts_text, target_pct=30.0, min_staff=1, ot_threshold=40.0, ot_mult=1.5):
    bp = round(target_pct * 100)
    ot_threshold_min = round(ot_threshold * 60)
    mult_tenths = round(ot_mult * 10)
    ref_s, ref_t = [], []

    rows = split_csv(sales_text)[1:]
    s_tot = len(rows)
    parsed, seen = [], {}
    for i, f in enumerate(rows):
        row = i + 2
        if len(f) != 3:
            ref_s.append(row); continue
        dt = valid_date(f[0].strip())
        if dt is None:
            ref_s.append(row); continue
        ht = f[1].strip()
        if not re.match(r"^\d{1,2}$", ht) or int(ht) > 23:
            ref_s.append(row); continue
        cents = parse_money(f[2])
        if cents is None:
            ref_s.append(row); continue
        ed = epoch_day(dt)
        key = (ed, int(ht))
        parsed.append((row, ed, int(ht), cents, key))
        seen[key] = seen.get(key, 0) + 1
    accepted = []
    for row, ed, hour, cents, key in parsed:
        if seen[key] > 1:
            ref_s.append(row)
        else:
            accepted.append((ed, hour, cents))
    ref_s.sort()

    rows = split_csv(ts_text)[1:]
    t_tot = len(rows)
    shifts = []
    for i, f in enumerate(rows):
        row = i + 2
        if len(f) != 6:
            ref_t.append(row); continue
        rate = parse_rate(f[2])
        if rate is None:
            ref_t.append(row); continue
        tin, tout = parse_stamp(f[3]), parse_stamp(f[4])
        if tin is None or tout is None:
            ref_t.append(row); continue
        if tout <= tin or tout - tin > 16 * 60:
            ref_t.append(row); continue
        b = f[5].strip()
        if not re.match(r"^\d+$", b) or int(b) >= tout - tin:
            ref_t.append(row); continue
        shifts.append({"row": row, "emp": f[0].strip(), "rate": rate, "tin": tin, "tout": tout, "brk": int(b)})

    untrusted = (s_tot > 0 and len(ref_s) * 10 > s_tot) or (t_tot > 0 and len(ref_t) * 10 > t_tot)
    share = lambda n, t: div_hu(n * 1000, t) / 10 if t else 0

    for sh in shifts:
        buckets = []
        m = sh["tin"]
        while m < sh["tout"]:
            edge = (m // 60 + 1) * 60
            end = min(edge, sh["tout"])
            buckets.append({"ed": m // 1440, "hour": (m // 60) % 24, "raw": end - m})
            m = end
        M = sh["tout"] - sh["tin"]
        parts = []
        base_sum = 0
        for idx, b in enumerate(buckets):
            num = sh["brk"] * b["raw"]
            q = num // M
            base_sum += q
            parts.append([idx, q, num % M])
        left = sh["brk"] - base_sum
        for p in sorted(parts, key=lambda p: (-p[2], p[0])):
            if left <= 0:
                break
            p[1] += 1
            left -= 1
        for idx, q, _ in parts:
            buckets[idx]["paid"] = buckets[idx]["raw"] - q
        sh["buckets"] = buckets
        sh["paid_min"] = M - sh["brk"]

    by_emp = {}
    for sh in shifts:
        by_emp.setdefault(sh["emp"], []).append(sh)
    for lst in by_emp.values():
        lst.sort(key=lambda s: (s["tin"], s["row"]))
        wk = {}
        for sh in lst:
            ed = sh["tin"] // 1440
            monday = ed - date.fromordinal(ed + date(1970, 1, 1).toordinal()).weekday()
            cum_start = wk.get(monday, 0)
            cum_end = cum_start + sh["paid_min"]
            sh["ot_min"] = max(0, cum_end - max(ot_threshold_min, cum_start))
            wk[monday] = cum_end
            ot = sh["ot_min"]
            pay = [None] * len(sh["buckets"])
            for i in range(len(sh["buckets"]) - 1, -1, -1):
                b = sh["buckets"][i]
                o = min(ot, b["paid"]); ot -= o
                pay[i] = {"ed": b["ed"], "hour": b["hour"], "reg": b["paid"] - o, "ot": o}
            sh["bucket_pay"] = pay

    labor_by_shift = 0
    for sh in shifts:
        reg = sh["paid_min"] - sh["ot_min"]
        sh["cents"] = div_hu(sh["rate"] * reg, 60) + div_hu(sh["rate"] * sh["ot_min"] * mult_tenths, 600)
        labor_by_shift += sh["cents"]
        acc = 0
        pays = []
        for bp2 in sh["bucket_pay"]:
            c = div_hu(sh["rate"] * bp2["reg"], 60) + div_hu(sh["rate"] * bp2["ot"] * mult_tenths, 600)
            pays.append(c); acc += c
        if pays:
            pays[-1] += sh["cents"] - acc
        sh["pays"] = pays

    eds = [ed for ed, _, _ in accepted]
    min_ed, max_ed = (min(eds), max(eds)) if eds else (1, 0)
    occ = [0] * 7
    for ed in range(min_ed, max_ed + 1):
        occ[date.fromordinal(ed + date(1970, 1, 1).toordinal()).weekday()] += 1
    wd_of = lambda ed: date.fromordinal(ed + date(1970, 1, 1).toordinal()).weekday()

    win = {}
    for ed, hour, cents in accepted:
        k = wd_of(ed) * 24 + hour
        w = win.setdefault(k, {"sales": 0, "labor": 0})
        w["sales"] += cents
    out_frame = 0
    for sh in shifts:
        for bp2, c in zip(sh["bucket_pay"], sh["pays"]):
            if bp2["ed"] < min_ed or bp2["ed"] > max_ed:
                out_frame += c
                continue
            k = wd_of(bp2["ed"]) * 24 + bp2["hour"]
            w = win.setdefault(k, {"sales": 0, "labor": 0})
            w["labor"] += c

    low_rate = min((sh["rate"] for sh in shifts), default=0)
    floor_per_hour = low_rate * min_staff

    windows = []
    for k in sorted(win):
        w = win[k]
        sales, labor = w["sales"], w["labor"]
        if sales == 0 and labor == 0:
            continue
        wd, hour = k // 24, k % 24
        occs = occ[wd]
        floor_cap = div_hu(floor_per_hour * occs * 105, 100)
        if sales == 0 and labor > 0:
            verdict = "prep"
        elif labor == 0:
            verdict = "healthy"
        else:
            heavy = True if sales <= 0 else labor * 10000 > sales * bp
            slow = True if sales <= 0 else labor * 10000 > sales * bp * 2
            if heavy and labor <= floor_cap:
                verdict = "floor"
            elif slow:
                verdict = "slow"
            elif heavy:
                verdict = "heavy"
            else:
                verdict = "healthy"
        target_c = div_hu(sales * bp, 10000) if sales > 0 else 0
        over = max(0, labor - target_c) if verdict in ("slow", "heavy") else 0
        pct10 = div_hu(labor * 1000, sales) if sales > 0 else None
        windows.append({"wd": wd, "hour": hour, "sales": sales, "labor": labor,
                        "verdict": verdict, "over": over, "pct10": pct10})

    slow_over = sum(w["over"] for w in windows if w["verdict"] == "slow")
    heavy_over = sum(w["over"] for w in windows if w["verdict"] == "heavy")
    counts = {}
    for w in windows:
        counts[w["verdict"]] = counts.get(w["verdict"], 0) + 1

    sales_total = sum(c for _, _, c in accepted)
    audits_pass = (
        sum(w["labor"] for w in windows) + out_frame == labor_by_shift
        and sum(w["sales"] for w in windows) == sales_total
        and all(sum(b["paid"] for b in sh["buckets"]) == sh["paid_min"] for sh in shifts)
        and not untrusted
    )

    return {
        "untrusted": untrusted or not audits_pass,
        "shares": {"sales": share(len(ref_s), s_tot), "timesheet": share(len(ref_t), t_tot)},
        "refusalRows": {"sales": ref_s, "timesheet": ref_t},
        "totals": {"salesCents": sales_total, "laborCents": labor_by_shift, "outFrameCents": out_frame,
                   "slowOverCents": slow_over, "heavyOverCents": heavy_over,
                   "stuckOverCents": slow_over + heavy_over},
        "counts": counts,
        "windows": windows,
        "floorPerHourCents": floor_per_hour,
    }

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("sales"); ap.add_argument("timesheet")
    ap.add_argument("--target", type=float, default=30.0)
    ap.add_argument("--min-staff", type=int, default=1)
    ap.add_argument("--ot-threshold", type=float, default=40.0)
    ap.add_argument("--ot-mult", type=float, default=1.5)
    a = ap.parse_args()
    res = run(open(a.sales).read(), open(a.timesheet).read(),
              a.target, a.min_staff, a.ot_threshold, a.ot_mult)
    print(json.dumps(res, sort_keys=True))
