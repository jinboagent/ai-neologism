#!/usr/bin/env python3
"""Batch-translate ALL remaining EN-only words via claude CLI.

Chunks pool[720:1503] into 30-word batches, sends each to claude -p,
collects results, splits into per-language import files, runs import.

Usage: python scripts/batch/translate-all-remaining.py
"""
import json, subprocess, sys, time
from pathlib import Path

CLAUDE = "C:/Users/jinbo/AppData/Roaming/npm/claude.cmd"
WTR = Path(__file__).resolve().parent.parent.parent / "wordstoreview"
BATCH_SIZE = 30
POOL_START = 720  # T13 onwards

pool = json.load(open(WTR / "en-only-pool.json", encoding="utf-8"))
remaining = pool[POOL_START:]
total = len(remaining)
print(f"remaining concepts: {total} ({total // BATCH_SIZE + 1} batches of {BATCH_SIZE})")

all_results = []
failures = []

for i in range(0, total, BATCH_SIZE):
    chunk = remaining[i:i + BATCH_SIZE]
    batch_num = POOL_START // BATCH_SIZE + 2 + i // BATCH_SIZE
    items = [{"slug": o["slug"], "pos": o.get("pos", "noun"), "def": o["definition"][:180]} for o in chunk]
    prompt = (
        f"Translate these {len(items)} coined English neologisms into German (de), French (fr), Spanish (es). "
        f"For each, create a NEW coined word (NOT literal translation — re-derive using that language's roots). "
        f"One-sentence definition in that language. Output ONLY a JSON array: "
        f'[{{"en_slug":"s","de_word":"w","de_glosa":"g","fr_word":"w","fr_glosa":"g","es_word":"w","es_glosa":"g"}}]. '
        f"Words: " + json.dumps(items, ensure_ascii=False)
    )
    print(f"\nbatch {i//BATCH_SIZE + 1}/{(total-1)//BATCH_SIZE + 1} ({len(chunk)} words, prompt {len(prompt)} chars)…")
    try:
        r = subprocess.run(
            [CLAUDE, "-p", "--output-format", "text"],
            input=prompt, capture_output=True, text=True, timeout=300, encoding="utf-8"
        )
        idx = r.stdout.find("[")
        end_idx = r.stdout.rfind("]") + 1
        if idx >= 0 and end_idx > idx:
            parsed = json.loads(r.stdout[idx:end_idx])
            all_results.extend(parsed)
            print(f"  ✓ {len(parsed)} translations")
        else:
            print(f"  ✗ no JSON in output (rc={r.returncode})")
            failures.extend(chunk)
            # fallback: retry once after pause
            time.sleep(5)
            r = subprocess.run(
                [CLAUDE, "-p", "--output-format", "text"],
                input=prompt, capture_output=True, text=True, timeout=300, encoding="utf-8"
            )
            idx = r.stdout.find("[")
            end_idx = r.stdout.rfind("]") + 1
            if idx >= 0 and end_idx > idx:
                parsed = json.loads(r.stdout[idx:end_idx])
                all_results.extend(parsed)
                print(f"  ✓ retry {len(parsed)} translations")
                failures = failures[:-len(chunk)]
            else:
                print(f"  ✗✗ retry also failed")
    except Exception as e:
        print(f"  ✗ ERROR: {e}")
        failures.extend(chunk)
    time.sleep(2)  # breathing room between batches

print(f"\n=== TOTAL: {len(all_results)} / {total} translations ===")
if failures:
    print(f"failures: {[f['slug'] for f in failures]}")

# save raw results
json.dump(all_results, open(WTR / "batch-8-auto-all.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
# save failures for manual retry
if failures:
    json.dump([{"slug": f["slug"], "definition": f.get("definition", "")} for f in failures],
              open(WTR / "batch-8-auto-failures.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"saved → batch-8-auto-all.json ({len(all_results)})")
