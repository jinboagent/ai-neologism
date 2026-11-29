# -*- coding: utf-8 -*-
"""Data check for the words table — run it after every write to a database.

Batch importers, sync scripts and backfills write straight to the database and
bypass the site's own validation (src/lib/sanitize.ts). On 2026-11-28 two
importers wrote verification_json = '{}'; that parses, so nothing rejected the
rows, and every page of those two batches (4,775 published words) returned 500
until somebody opened one by chance. This script is the check that was missing:
it scans every row for the shape the page renderer relies on.

Read-only: the local file is opened with a ?mode=ro URI, Turso through its
HTTP pipeline endpoint with plain SELECTs.

ERROR  — a page would crash, or a row breaks the data contract.
         Exit code 1; fix or backfill before calling the batch done.
WARN   — real but non-breaking debt (empty prose, links to unpublished words).
         Reported, never blocks.

Usage:
  python scripts/check_data.py                  # local file DB
  python scripts/check_data.py --target turso   # production (creds in .env.turso)
"""

import argparse
import json
import re
import sqlite3
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOCAL_DB = ROOT / "data" / "ai-neologism.db"
TURSO_ENV = ROOT / ".env.turso"
PUBLISHED = "published"
ERROR, WARN = "ERROR", "WARN"
HEADINGS = {ERROR: "ERRORS", WARN: "WARNINGS"}
EXAMPLES = 4  # listed per rule

# column -> JSON shape the renderer expects (hydrate() in src/lib/words.ts)
JSON_COLS = {
    "alternatives_json": list,
    "verification_json": dict,
    "references_json": list,
    "related_words": list,
    "categories_json": list,
    "grammar_json": dict,
}
# hydrate() passes these through untouched; the page calls .slice()/.split()
# on them, so a NULL is a 500.
TEXT_COLS = (
    "slug", "word", "part_of_speech", "definition",
    "explanation", "why_this_word", "created_at", "language",
)
IDENTITY_COLS = ("slug", "word", "definition")
# Empty prose renders fine — the batch-8 enrich pass owes these.
PROSE_COLS = ("explanation", "why_this_word")

WORD_COLS = ("id, slug, word, status, language, published_at, "
             + ", ".join(JSON_COLS) + ", " + ", ".join(TEXT_COLS))
REVISIONS_SQL = "SELECT COUNT(*) AS n FROM revisions WHERE created_at IS NULL"


class LocalDb:
    """The local libsql file, opened read-only at the driver level."""

    PAGE = None  # one query carries the whole file

    def __init__(self, path):
        if not path.exists():
            sys.exit(f"check-data: no local database at {path}")
        uri = path.resolve().as_uri() + "?mode=ro"
        self.con = sqlite3.connect(uri, uri=True)
        self.con.row_factory = sqlite3.Row

    def query(self, sql):
        return [dict(r) for r in self.con.execute(sql)]

    def scalar(self, sql):
        row = self.con.execute(sql).fetchone()
        return int(row["n"]) if row else 0

    def close(self):
        self.con.close()


class TursoDb:
    """Production through Turso's HTTP pipeline endpoint — SELECTs only."""

    PAGE = 2000  # paginate by id: one response would carry the whole table

    def __init__(self):
        if not TURSO_ENV.exists():
            sys.exit(f"check-data: no {TURSO_ENV.name} — create it at the repo root "
                     "(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN)")
        env = {}
        for line in TURSO_ENV.read_text(encoding="utf-8").splitlines():
            m = re.match(r"\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$", line)
            if m:
                env[m[1]] = m[2].strip().strip("\"'")
        url, token = env.get("TURSO_DATABASE_URL"), env.get("TURSO_AUTH_TOKEN")
        if not url or not token:
            sys.exit("check-data: .env.turso needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN")
        self.origin = "https://" + url.split("://", 1)[-1]
        self.token = token

    def _post(self, sql):
        body = json.dumps({"requests": [{"type": "execute", "stmt": {"sql": sql}}]}).encode()
        req = urllib.request.Request(
            self.origin + "/v2/pipeline", data=body, method="POST",
            headers={"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                data = json.load(r)
        except urllib.error.HTTPError as e:
            sys.exit(f"check-data: Turso refused the request (HTTP {e.code}) — check .env.turso")
        res = data["results"][0]
        if res.get("type") != "ok":
            sys.exit(f"check-data: Turso query failed: {res.get('error', {}).get('message')}")
        out = res["response"]["result"]
        cols = [c["name"] for c in out["cols"]]
        # Typed cells: {"type": "integer", "value": "42"} — text and numbers
        # both arrive as strings; a NULL cell carries no "value" at all.
        return [dict(zip(cols, (cell.get("value") for cell in row))) for row in out["rows"]]

    def query(self, sql):
        rows, last = [], 0
        while True:
            page = self._post(f"{sql} AND id > {last} ORDER BY id LIMIT {self.PAGE}")
            rows.extend(page)
            if len(page) < self.PAGE:
                return rows
            last = int(page[-1]["id"])

    def scalar(self, sql):
        rows = self._post(sql)
        return int(rows[0]["n"]) if rows else 0

    def close(self):
        pass


class Report:
    """One line per rule: severity, hit count, a few examples."""

    def __init__(self):
        self.rules = {}  # key -> [severity, label, count, examples]
        self.bad_rows = {ERROR: set(), WARN: set()}

    def hit(self, key, label, severity, row_id, example):
        rule = self.rules.setdefault(key, [severity, label, 0, []])
        rule[2] += 1
        self.bad_rows[severity].add(row_id)
        if len(rule[3]) < EXAMPLES:
            rule[3].append(example)

    def dump(self):
        for severity in (ERROR, WARN):
            rules = sorted((r for r in self.rules.values() if r[0] == severity), key=lambda r: -r[2])
            if not rules:
                continue
            print(f"\n{HEADINGS[severity]}")
            for _, label, count, examples in rules:
                print(f"  {count:>6}  {label}")
                if examples:
                    print(f"          e.g. {', '.join(examples)}")

    def exit_code(self, scanned):
        n_err, n_warn = len(self.bad_rows[ERROR]), len(self.bad_rows[WARN])
        if n_err:
            print(f"\nRESULT: FAIL — {n_err:,} of {scanned:,} rows with errors, {n_warn:,} with warnings.")
            return 1
        print(f"\nRESULT: OK — no errors in {scanned:,} rows ({n_warn:,} with warnings).")
        return 0


def check(words, bad_revisions):
    rep = Report()
    published_slugs = {w["slug"] for w in words if w["status"] == PUBLISHED}

    for w in words:
        rid = w["id"]
        where = f"{w['language'] or '?'}/{w['slug']}"
        is_pub = w["status"] == PUBLISHED

        for col, kind in JSON_COLS.items():
            raw = w[col]
            try:
                parsed = json.loads(raw) if isinstance(raw, (str, bytes)) else None
            except ValueError:
                parsed = None
            if not isinstance(parsed, kind):
                rep.hit(f"json:{col}", f"{col} is not valid JSON ({kind.__name__} expected)", ERROR, rid, where)
                continue
            if col == "verification_json" and is_pub:
                verdict = parsed.get("verdict")
                if not (isinstance(verdict, str) and verdict.strip()):
                    rep.hit("verdict", "published word without a novelty verdict", ERROR, rid, where)
            if col == "related_words" and is_pub:
                for target in parsed:
                    if target not in published_slugs:
                        rep.hit("dangling", "related link to a word that is not published",
                                WARN, rid, f"{where} → {target}")

        for col in TEXT_COLS:
            if w[col] is None:
                rep.hit(f"null:{col}", f"NULL {col} (the page calls a string method on it)", ERROR, rid, where)

        if not is_pub:
            continue
        for col in IDENTITY_COLS:
            if w[col] is not None and not str(w[col]).strip():
                rep.hit("empty", f"published word with an empty {col}", ERROR, rid, where)
        for col in PROSE_COLS:
            if w[col] is not None and not str(w[col]).strip():
                rep.hit(f"prose:{col}", f"published word with an empty {col}", WARN, rid, where)
        if w["published_at"] is None:
            rep.hit("pubat", "published word without published_at", ERROR, rid, where)

    if bad_revisions:
        rep.rules["revisions"] = [ERROR, "revisions rows with a NULL created_at (the page slices it)",
                                  bad_revisions, []]

    rep.dump()
    return rep.exit_code(len(words))


def main():
    ap = argparse.ArgumentParser(description="Read-only data check for the words table.")
    ap.add_argument("--target", choices=("local", "turso"), default="local")
    ap.add_argument("--db", default=str(LOCAL_DB), help="local database file (target=local)")
    args = ap.parse_args()

    db = TursoDb() if args.target == "turso" else LocalDb(Path(args.db))
    try:
        words = db.query(f"SELECT {WORD_COLS} FROM words WHERE 1 = 1")
        bad_revisions = db.scalar(REVISIONS_SQL)
    finally:
        db.close()
    print(f"check-data: target={args.target}  rows={len(words):,}")
    sys.exit(check(words, bad_revisions))


if __name__ == "__main__":
    main()
