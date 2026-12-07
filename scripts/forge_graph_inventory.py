# -*- coding: utf-8 -*-
"""Inventory the English lexicon for R12 竞速锻造 (Speed Forge).

The game's win-check is deterministic: assembled morphemes must equal the
target word, judged against a PRECOMPUTED construction graph extracted from
why_this_word. This script measures how big that graph can be today:
  - published EN words and why_this_word coverage
  - parse rate (>=2 morpheme candidates from "X + Y" patterns; chains supported)
  - exact-rebuild rate (concat(morphemes) == word) -> directly playable pool
  - fusion near-misses (§1.10 seam-distortion candidates)
  - morpheme family sizes (element-tray supply + decoy borrow capacity)

Parse approach mirrors game/demo/_build/gen_data.py (PAIR_RE), extended so
chains like "a + b + c" yield all three tokens: any letter token touching a
'+' counts as a candidate. DB is opened READ-ONLY.

Usage: python -I scripts/forge_graph_inventory.py [--db PATH] [--language en]
Prints a summary and writes docs/reports/<date>-forge-graph-inventory.{md,json}.
"""
import argparse
import io
import json
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent
TOK = re.compile(r"[A-Za-z][A-Za-z\-']*")
# token adjacent to a '+' on either side (covers "a + b" and chains "a + b + c")
TOUCH_PLUS = re.compile(r"[A-Za-z][A-Za-z\-']*\s*\+|\+\s*[A-Za-z][A-Za-z\-']*")


def candidates(why):
    """Morpheme candidates = letter tokens immediately adjacent to a '+'.

    Handles pairs ("scroll + grief") and chains ("a + b + c"): for each '+'
    in the text, take the token ending just before it and the token starting
    just after it. (An earlier regex version consumed the '+' on the first
    alternative, which silently dropped the right-hand token of every pair.)
    """
    why = why or ""
    ms = []
    for plus in re.finditer(r"\+", why):
        lm = re.search(r"([A-Za-z][A-Za-z\-']*)\s*$", why[:plus.start()])
        rm = re.match(r"\s*([A-Za-z][A-Za-z\-']*)", why[plus.end():])
        for t in (lm.group(1) if lm else "", rm.group(1) if rm else ""):
            t = t.strip("-'").lower()
            if t and t not in ms:
                ms.append(t)
    return ms


def clean(s):
    return re.sub(r"[^a-z]", "", s.lower())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=str(ROOT / "data" / "ai-neologism.db"))
    ap.add_argument("--language", default="en")
    args = ap.parse_args()

    uri = Path(args.db).resolve().as_uri() + "?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    rows = con.execute(
        "SELECT word, why_this_word, status, part_of_speech, categories_json "
        "FROM words WHERE language = ?", (args.language,)
    ).fetchall()

    status_counts = Counter(st for _, _, st, _, _ in rows)
    pub = [r for r in rows if r[2] == "published"]

    parsed = {}            # word -> morphemes (>=2 candidates)
    buckets = defaultdict(list)   # exact / fusion / fail / zero-cand
    no_why = []
    single = {}
    fam = defaultdict(set)

    for word, why, _st, pos, cats in pub:
        w = clean(word)
        if not (why or "").strip():
            no_why.append(word)
            continue
        ms = [m for m in candidates(why) if m != w]
        if len(ms) >= 2:
            parsed[word] = {"ms": ms, "pos": pos or ""}
            for m in ms:
                fam[m].add(word)
            c = "".join(ms)
            if c == w:
                buckets["exact"].append(word)
            elif (c and w and c[0] == w[0] and c[-1] == w[-1]
                  and abs(len(c) - len(w)) <= 2):
                buckets["fusion"].append(word)
            else:
                buckets["fail"].append(word)
        elif len(ms) == 1:
            single[word] = ms[0]
        else:
            buckets["zero-cand"].append(word)

    exact_set = set(buckets["exact"])
    fam_sizes = {m: len(ws) for m, ws in fam.items()}
    top_fams = sorted(fam_sizes.items(), key=lambda kv: (-kv[1], kv[0]))
    # decoy borrow capacity: every element of the word is shared with other words
    pool = [wd for wd in buckets["exact"]]
    dec2 = [wd for wd in pool if min(fam_sizes[m] for m in parsed[wd]["ms"]) >= 2]
    dec3 = [wd for wd in pool if min(fam_sizes[m] for m in parsed[wd]["ms"]) >= 3]

    n_pub, n_parsed = len(pub), len(parsed)
    n_exact = len(buckets["exact"])
    pct = lambda a, b: f"{(100 * a / b):.1f}%" if b else "n/a"

    L = []
    L.append(f"# R12 构词图盘点 — {args.language}（{date.today().isoformat()}）")
    L.append("")
    L.append(f"来源：`{Path(args.db).name}`（只读），脚本 `scripts/forge_graph_inventory.py`。")
    L.append("解析口径复用 demo 的 gen_data.py（why_this_word 中的 X + Y 模式，扩展支持链式），")
    L.append("**近似口径**——生产抽取脚本需与 engine.ts 语素语义对齐。")
    L.append("")
    L.append("## 总量")
    L.append(f"- {args.language} 全部行：{len(rows)}；状态分布：{dict(status_counts)}")
    L.append(f"- published：{n_pub}")
    L.append(f"- 无 why_this_word：{len(no_why)}（{pct(len(no_why), n_pub)}）")
    L.append(f"- why 有但解析不出元素：{len(buckets['zero-cand'])}")
    L.append(f"- 只解析出 1 个元素（无法双元素拼装）：{len(single)}")
    L.append(f"- 解析出 ≥2 元素：{n_parsed}（{pct(n_parsed, n_pub)}）")
    L.append("")
    L.append("## 可玩池（判分口径）")
    L.append(f"- **精确重建（concat == word，直接可入谜题池）：{n_exact}（{pct(n_exact, n_pub)}）**")
    L.append(f"- 融合疑似（首尾字母同、长度差 ≤2，§1.10 接缝候选）：{len(buckets['fusion'])}")
    L.append(f"- 重建失败（暂不入池）：{len(buckets['fail'])}")
    L.append(f"- 精确池中每个元素都有 ≥2 家族成员（可借干扰件）：{len(dec2)}")
    L.append(f"- 精确池中每个元素都有 ≥3 家族成员（借件更从容）：{len(dec3)}")
    L.append("")
    L.append("## 语素家族 Top 30（元素盘供给）")
    L.append("")
    L.append("| 语素 | 覆盖词数 |")
    L.append("|---|---|")
    for m, n in top_fams[:30]:
        L.append(f"| {m} | {n} |")
    L.append("")
    L.append("## 样例")
    L.append("")
    L.append(f"- exact（前 15）：{', '.join(buckets['exact'][:15])}")
    L.append(f"- fusion（前 15）：{', '.join(buckets['fusion'][:15])}")
    L.append(f"- fail（前 15）：{', '.join(buckets['fail'][:15])}")
    L.append(f"- single（前 15）：{', '.join(list(single)[:15])}")
    L.append("")
    L.append("## 备注")
    L.append("- 精确池即 R12 谜题池的直接上游；fusion 池需按 §1.10 逐条人工确认接缝形态后可回池。")
    L.append("- JSON 版（words.morphemes + families）已随报告写出，供抽取脚本直接消费。")

    report = "\n".join(L)
    out_dir = ROOT / "docs" / "reports"
    out_dir.mkdir(parents=True, exist_ok=True)
    md_path = out_dir / f"{date.today().isoformat()}-forge-graph-inventory.md"
    md_path.write_text(report, encoding="utf-8")

    data = {
        "generated": date.today().isoformat(),
        "language": args.language,
        "counts": {
            "rows": len(rows),
            "published": n_pub,
            "no_why": len(no_why),
            "zero_cand": len(buckets["zero-cand"]),
            "single_morpheme": len(single),
            "parsed_ge2": n_parsed,
            "exact": n_exact,
            "fusion": len(buckets["fusion"]),
            "fail": len(buckets["fail"]),
            "decoy_min2": len(dec2),
            "decoy_min3": len(dec3),
        },
        "words": {wd: {"ms": parsed[wd]["ms"],
                       "bucket": ("exact" if wd in exact_set else
                                  "fusion" if wd in buckets["fusion"] else "fail")}
                  for wd in parsed},
        "families": {m: sorted(ws) for m, ws in fam.items()},
    }
    json_path = out_dir / f"{date.today().isoformat()}-forge-graph-inventory.json"
    json_path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")

    print(report)
    print(f"\nwrote {md_path}")
    print(f"wrote {json_path}")


if __name__ == "__main__":
    main()
