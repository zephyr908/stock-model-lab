# -*- coding: utf-8 -*-
"""给服务器版生成「按日期取一小份」的切片数据。

只读冻结产物与真实日 K，不重训、不选参、不重评考核池、不编造未揭晓结果。
输出 deploy/data/：scope.json / rate.json / day/<日期>.json / recommend/<日期>.json，
由部署包一并进仓库，服务器本地存盘，网页按日期取当天那一小份。
用法：python deploy/export_server_data.py
"""
import csv
import datetime
import glob
import json
import os
import re
import sys

sys.stdout.reconfigure(encoding="utf-8")
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BT = os.path.join(BASE, "backtest")
MB = os.path.join(BASE, "data", "mainboard_vault")
LAB = os.path.join(BASE, "model-lab")
OUT = os.path.join(BASE, "deploy", "data")
DAY = os.path.join(OUT, "day")
REC = os.path.join(OUT, "recommend")
FZ = os.path.join(BT, "selection_score_mainboard_freeze.json")
TGT = os.path.join(BT, "selection_score_mainboard_targets.json")
TOP = 20


def jsvar(p):
    s = open(p, encoding="utf-8").read()
    return json.loads(s[s.index("=") + 1:].strip().rstrip(";"))


def dump(fp, obj):
    with open(fp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def opens(sym):
    out = {}
    p = os.path.join(MB, "daily", sym + "_nofq.csv")
    if not os.path.isfile(p):
        return out
    with open(p, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            m = re.search(r"\d{4}-\d{2}-\d{2}", r["date"] or "")
            if not m:
                continue
            try:
                v = float(r["open"])
                if v > 0:
                    out[m.group(0)] = v
            except (KeyError, ValueError, TypeError):
                pass
    return out


def main():
    os.makedirs(DAY, exist_ok=True)
    os.makedirs(REC, exist_ok=True)
    SC = json.load(open(os.path.join(MB, "scope.json"), encoding="utf-8"))
    codes = SC["codes"]
    assert len(codes) == 3194
    scope = {"protocol": "lab_mainboard_scope_v1", "票池": len(codes),
             "at": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
             "codes": codes, "names": SC["names"], "st": SC["st"], "star_st": SC["star_st"]}
    dump(os.path.join(OUT, "scope.json"), scope)
    R = jsvar(os.path.join(LAB, "lab-mainboard-rate.js"))
    dump(os.path.join(OUT, "rate.json"), R)
    for p in sorted(glob.glob(os.path.join(MB, "recommend_*.json"))):
        d = json.load(open(p, encoding="utf-8"))
        dump(os.path.join(REC, d["date"] + ".json"), d)
    if not (os.path.isfile(FZ) and os.path.isfile(TGT) and
            os.path.isfile(os.path.join(MB, "trading_days.json"))):
        print("LAB_SERVER_DATA_EMPTY 冻结产物未出，只写清单/胜率/推荐，日切片留空")
        return
    F = json.load(open(FZ, encoding="utf-8"))
    T = json.load(open(TGT, encoding="utf-8"))
    assert T["master_sha256"] == F["master_sha256"] and T["codes"] == codes
    sha = F["master_sha256"]
    D = T["dates"]
    TD = json.load(open(os.path.join(MB, "trading_days.json"), encoding="utf-8"))["days"]
    AX = TD
    px = {c: opens(SC["syms"][c]) for c in codes}
    idx = {d: i for i, d in enumerate(D)}
    n = 0
    for i, d in enumerate(D):
        row = [(T["scores"][c][i], T["hit"][c][i]) for c in codes]
        row = [(p, y, c) for c, (p, y) in zip(codes, row) if p is not None and y is not None]
        if len(row) < 30:
            continue
        row.sort(key=lambda x: -x[0])
        fut = [x for x in AX if x > d][:3]
        picks = []
        for p, y, c in row[:TOP]:
            b = px[c]
            buy = b.get(d)
            os_ = [b.get(x) for x in fut]
            picks.append({"code": c, "name": SC["names"][c], "score": round(float(p), 6),
                          "buy": buy, "os": os_, "hit": int(y) if y is not None else None})
        dump(os.path.join(DAY, d + ".json"),
             {"protocol": "lab_mainboard_day_v1", "date": d, "freeze_sha": sha,
              "票池": len(codes), "可判分": len(row), "前20": picks})
        n += 1
    print("LAB_SERVER_DATA_OK 清单 %d 只 / 日切片 %d 天（每天前 %d 名）/ 推荐台账 %d 天 / 冻结 %s" %
          (len(codes), n, TOP, len(glob.glob(os.path.join(REC, "*.json"))), sha[:12]))
    print("  %s" % OUT)


if __name__ == "__main__":
    main()
