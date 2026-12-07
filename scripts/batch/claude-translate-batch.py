#!/usr/bin/env python3
"""Batch-translate remaining EN-only words via claude CLI.

Reads en-only-pool.json, takes a slice, sends to claude -p for de/fr/es
coinages, outputs JSON ready for import-batch8-ml.mjs.

Usage:
  python scripts/batch/claude-translate-batch.py START END OUTPUT_JSON
  python scripts/batch/claude-translate-batch.py 720 780 wordstoreview/batch-8-t13
"""
import json, subprocess, sys, os
from pathlib import Path

WTR = Path(__file__).resolve().parent.parent.parent / "wordstoreview"
CLAUDE = r"C:\Users\jinbo\AppData\Roaming\npm\claude.cmd"

start = int(sys.argv[1])
end = int(sys.argv[2])
out_prefix = sys.argv[3] if len(sys.argv) > 3 else f"wordstoreview/batch-8-t{start//60+1}"

pool = json.load(open(WTR / "en-only-pool.json", encoding="utf-8"))
slice_ = pool[start:end]
print(f"translating {len(slice_)} concepts [{start}:{end}]…")

# Build compact prompt with all concepts
items = [{"slug": o["slug"], "pos": o.get("pos","noun"), "def": o["definition"][:180]} for o in slice_]
schema = [{"en_slug": "the-slug", "de_word": "coined", "de_glosa": "one sentence", "fr_word": "coined", "fr_glosa": "one sentence", "es_word": "coined", "es_glosa": "one sentence"}]
prompt = (
    "You are translating coined English neologisms into German (de), French (fr) and Spanish (es). "
    "For each English word below, create a NEW coined word in each target language — NOT a literal "
    "translation, but a re-derivation using that language's own roots and word-formation patterns "
    "(German compounds, French blends, Spanish suffixes). Also write a one-sentence definition "
    "in that target language. Output ONLY a strict JSON array matching this schema, no markdown, no explanation:\n"
    + json.dumps(schema, ensure_ascii=False)
    + "\n\nWords to translate:\n"
    + json.dumps(items, ensure_ascii=False)
)

# Write prompt to temp file to avoid shell escaping issues
prompt_file = WTR / "batch-8-translate-prompt.txt"
prompt_file.write_text(prompt, encoding="utf-8")

print("calling claude CLI…")
r = subprocess.run(
    [CLAUDE, "-p", prompt_file.read_text(encoding="utf-8"), "--output-format", "text"],
    capture_output=True, text=True, timeout=600, encoding="utf-8"
)

out = r.stdout.strip()
idx = out.find("[")
end_idx = out.rfind("]") + 1
if idx >= 0 and end_idx > idx:
    parsed = json.loads(out[idx:end_idx])
    print(f"parsed {len(parsed)} translations")
    # split into per-language files
    for lang in ("de", "fr", "es"):
        rows = []
        for p in parsed:
            if p.get("en_slug") and p.get(f"{lang}_word") and p.get(f"{lang}_glosa"):
                rows.append({"en": p["en_slug"], "pos": "noun", "word": p[f"{lang}_word"], "glosa": p[f"{lang}_glosa"]})
        out_file = f"{out_prefix}-{lang}.json"
        json.dump(rows, open(WTR / out_file, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"  wrote {out_file}: {len(rows)} entries")
else:
    print("FAILED to parse output. Raw:")
    print(out[:1000])
    sys.exit(1)
