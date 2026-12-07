#!/usr/bin/env python3
"""Enrich batch8ml rows with why_this_word + explanation via claude CLI.

For each batch8ml row missing why: sends EN sibling data (word, why, definition)
+ target-language coinage → gets back target-language why + explanation.
Saves incrementally. Idempotent.

Usage: python scripts/batch/enrich-batch8-why.py [lang] [--start N]
  lang: de, es, fr (default: de)
"""
import json, sqlite3, subprocess, sys, time
from pathlib import Path

CLAUDE = "C:/Users/jinbo/AppData/Roaming/npm/claude.cmd"
WTR = Path(__file__).resolve().parent.parent.parent / "wordstoreview"
RESULTS_FILE = WTR / "batch-8-why-results.json"
BATCH = 15
TIMEOUT = 180

lang = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] in ("de", "es", "fr") else "de"
start_offset = 0
for a in sys.argv:
    if a.startswith("--start="):
        start_offset = int(a.split("=")[1])

db = sqlite3.connect("data/ai-neologism.db")
c = db.cursor()

# get all batch8ml rows missing why, joined with EN sibling
rows = c.execute("""
    SELECT b.slug, b.word, b.definition, b.concept_id,
           e.word AS en_word, e.why_this_word AS en_why, e.explanation AS en_expl
    FROM words b
    JOIN words e ON e.concept_id = b.concept_id AND e.language = 'en'
    WHERE b.input_type = 'batch8ml'
      AND b.language = ?
      AND (b.why_this_word IS NULL OR b.why_this_word = '')
    ORDER BY b.slug
""", (lang,)).fetchall()

# load prior results
done_slugs = set()
results = []
if RESULTS_FILE.exists():
    results = json.load(open(RESULTS_FILE, encoding="utf-8"))
    done_slugs = {r["slug"] for r in results if r.get("slug")}
    # filter to this language's results only
    results = [r for r in results if r.get("lang") == lang]

todo = [r for r in rows if r[0] not in done_slugs]
if start_offset > 0:
    todo = todo[start_offset:]
print(f"[{lang}] {len(rows)} missing why, {len(done_slugs)} already done, {len(todo)} to enrich")

LANG_NAME = {"de": "German", "es": "Spanish", "fr": "French"}
ok = 0
fail = 0

for i in range(0, len(todo), BATCH):
    chunk = todo[i:i + BATCH]
    items = []
    for r in chunk:
        items.append({
            "slug": r[0],
            "coined_word": r[1],
            "definition": r[2][:150],
            "en_word": r[4],
            "en_why": (r[5] or "")[:200],
        })
    prompt = (
        f"You are writing why_this_word and explanation entries for coined {LANG_NAME[lang]} words "
        f"in a multilingual neologism dictionary. Each word was coined from roots in {LANG_NAME[lang]}. "
        f"Write:\n"
        f"1. why: A one-liner in {LANG_NAME[lang]} explaining the morpheme chain (root1 + root2 — connection). "
        f"Format: [root1] + [root2] — [one-line connection].\n"
        f"2. expl: A 2-3 sentence scene in {LANG_NAME[lang]} that brings the phenomenon to life.\n"
        f"Output ONLY a strict JSON array: "
        f'[{{"slug":"s","why":"w","expl":"e"}}].\n'
        f"Entries: " + json.dumps(items, ensure_ascii=False)
    )
    print(f"[{lang} {i+len(chunk)}/{len(todo)}] claude ({len(chunk)} words)…", flush=True)
    try:
        r = subprocess.run(
            [CLAUDE, "-p", "--output-format", "text"],
            input=prompt, capture_output=True, text=True, timeout=TIMEOUT, encoding="utf-8"
        )
        idx = r.stdout.find("[")
        end_idx = r.stdout.rfind("]") + 1
        if idx >= 0 and end_idx > idx:
            parsed = json.loads(r.stdout[idx:end_idx])
            for p in parsed:
                p["lang"] = lang
            results.extend(parsed)
            ok += len(parsed)
            # incremental save
            json.dump(results, open(RESULTS_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
            print(f"  ✓ {len(parsed)} saved (total {len(results)})", flush=True)
        else:
            fail += len(chunk)
            print(f"  ✗ no JSON (rc={r.returncode})", flush=True)
    except subprocess.TimeoutExpired:
        fail += len(chunk)
        print(f"  ✗ TIMEOUT", flush=True)
    except Exception as e:
        fail += len(chunk)
        print(f"  ✗ {e}", flush=True)
    time.sleep(2)

print(f"\n[{lang}] DONE: ok={ok} fail={fail} total_saved={len(results)}")
