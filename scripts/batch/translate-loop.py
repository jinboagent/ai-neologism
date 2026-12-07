#!/usr/bin/env python3
"""Robust loop: translate EN-only pool via claude CLI, 10 words per call.
Saves results incrementally. Skips already-done entries on re-run.
Idempotent — safe to kill and restart.

Usage: python scripts/batch/translate-loop.py [--start N]
"""
import json, subprocess, sys, time, os
from pathlib import Path

CLAUDE = "C:/Users/jinbo/AppData/Roaming/npm/claude.cmd"
WTR = Path(__file__).resolve().parent.parent.parent / "wordstoreview"
BATCH = 10
TIMEOUT = 120
RESULTS_FILE = WTR / "batch-8-loop-results.json"

pool = json.load(open(WTR / "en-only-pool.json", encoding="utf-8"))
start = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 720
remaining = pool[start:]
print(f"pool[{start}:{len(pool)}] = {len(remaining)} to translate")

# load prior results (skip already done)
done_slugs = set()
all_results = []
if RESULTS_FILE.exists():
    all_results = json.load(open(RESULTS_FILE, encoding="utf-8"))
    done_slugs = {r["en_slug"] for r in all_results if r.get("en_slug")}
    print(f"resuming: {len(all_results)} already translated")

todo = [o for o in remaining if o["slug"] not in done_slugs]
print(f"to translate: {len(todo)}")

ok = 0
fail = 0
for i in range(0, len(todo), BATCH):
    chunk = todo[i:i + BATCH]
    items = [{"slug": o["slug"], "pos": o.get("pos", "noun"), "def": o["definition"][:180]} for o in chunk]
    prompt = (
        f"Translate these {len(items)} coined English words into German (de), French (fr), Spanish (es). "
        f"For each, create a NEW coined word (NOT literal — re-derive using that language's roots). "
        f"One-sentence definition in that language. Output ONLY a JSON array: "
        f'[{{"en_slug":"s","de_word":"w","de_glosa":"g","fr_word":"w","fr_glosa":"g","es_word":"w","es_glosa":"g"}}]. '
        f"Words: " + json.dumps(items, ensure_ascii=False)
    )
    print(f"[{i+len(chunk)}/{len(todo)}] calling claude ({len(chunk)} words, prompt {len(prompt)})…", flush=True)
    try:
        r = subprocess.run(
            [CLAUDE, "-p", "--output-format", "text"],
            input=prompt, capture_output=True, text=True, timeout=TIMEOUT, encoding="utf-8"
        )
        idx = r.stdout.find("[")
        end_idx = r.stdout.rfind("]") + 1
        if idx >= 0 and end_idx > idx:
            parsed = json.loads(r.stdout[idx:end_idx])
            all_results.extend(parsed)
            ok += len(parsed)
            # incremental save after EVERY batch
            json.dump(all_results, open(RESULTS_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
            print(f"  ✓ {len(parsed)} saved (total {len(all_results)})", flush=True)
        else:
            fail += len(chunk)
            print(f"  ✗ no JSON (rc={r.returncode}, stdout={len(r.stdout)})", flush=True)
    except subprocess.TimeoutExpired:
        fail += len(chunk)
        print(f"  ✗ TIMEOUT", flush=True)
    except Exception as e:
        fail += len(chunk)
        print(f"  ✗ {e}", flush=True)
    time.sleep(2)

print(f"\nDONE: ok={ok} fail={fail} total={len(all_results)}")
if fail > 0:
    print(f"re-run this script to retry failures (idempotent)")
