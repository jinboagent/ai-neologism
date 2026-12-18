#!/usr/bin/env python3
"""Back-sync renames: compare Turso (authoritative) vs local by concept_id+language,
report/update local rows where slug or word differs.

  python scripts/batch/back-sync-renames.py            (report only)
  python scripts/batch/back-sync-renames.py --apply    (update local)
"""
import json, sqlite3, sys, os
from pathlib import Path

APPLY = "--apply" in sys.argv
WTR = Path("wordstoreview")

def read_turso_env():
    env = {}
    for line in open(".env.turso", encoding="utf-8").read().splitlines():
        m = __import__("re").match(r"^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$", line)
        if m:
            env[m.group(1)] = m.group(2).strip().strip("'\"")
    return env

env = read_turso_env()
# reuse node for Turso read (python has no libsql) — dump Turso published rows to json via node
import subprocess
dump = subprocess.run(
    ["node", "-e", """
import { createClient } from '@libsql/client';
import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.turso','utf8').split(/\\r?\\n/)) {
  const m = line.match(/^\\s*([A-Z0-9_]+)\\s*=\\s*(.*)\\s*$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}
const db = createClient({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN });
const r = await db.execute("SELECT concept_id, language, slug, word, status FROM words WHERE status='published' AND concept_id IS NOT NULL");
fs.writeFileSync('wordstoreview/turso-dump.json', JSON.stringify(r.rows.map(x=>({c:Number(x.concept_id),l:String(x.language),s:String(x.slug),w:String(x.word)}))), 'utf8');
console.log('dumped', r.rows.length);
"""],
    capture_output=True, text=True, encoding="utf-8",
)
print(dump.stdout.strip() or dump.stderr[:300])

turso = json.load(open(WTR / "turso-dump.json", encoding="utf-8"))
tmap = {(t["c"], t["l"]): (t["s"], t["w"]) for t in turso}

local = sqlite3.connect("data/ai-neologism.db")
rows = local.execute("""
    SELECT concept_id, language, slug, word FROM words
    WHERE status='published' AND concept_id IS NOT NULL AND slug NOT LIKE 'zztest%'
""").fetchall()

mismatches = []
for cid, lang, slug, word in rows:
    t = tmap.get((cid, lang))
    if t and (t[0] != slug or t[1] != word):
        mismatches.append({"concept_id": cid, "language": lang,
                           "local_slug": slug, "turso_slug": t[0],
                           "local_word": word, "turso_word": t[1]})

print(f"mismatches: {len(mismatches)}")
for m in mismatches[:25]:
    print(f"  [{m['language']}] {m['local_slug']} → {m['turso_slug']}")
if len(mismatches) > 25:
    print(f"  … and {len(mismatches)-25} more")

json.dump(mismatches, open(WTR / "back-sync-renames.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)

if APPLY:
    backup = []
    for m in mismatches:
        cur = local.execute("SELECT slug, word FROM words WHERE concept_id=? AND language=? AND status='published'",
                            (m["concept_id"], m["language"])).fetchone()
        backup.append({**m, "before": cur})
        local.execute("UPDATE words SET slug=?, word=?, updated_at=datetime('now') WHERE concept_id=? AND language=? AND status='published'",
                      (m["turso_slug"], m["turso_word"], m["concept_id"], m["language"]))
    local.commit()
    stamp = "2026-12-12"
    json.dump(backup, open(WTR / f"back-sync-backup-{stamp}.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"APPLIED {len(mismatches)} renames to local; backup → back-sync-backup-{stamp}.json")
else:
    print("DRY — re-run with --apply")
