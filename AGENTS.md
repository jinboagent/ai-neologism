<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Data writes and the release gate

Scripts that write to the database (batch importers, `local/sync-to-turso.mjs`,
backfills, one-off fixes) bypass the site's own validation — the `sanitize*`
functions in `src/lib/sanitize.ts` only guard the form and API doors. On
2026-11-28 two importers wrote `verification_json = '{}'`; nothing rejected the
rows, and 4,775 published word pages returned 500 for a day because no one
opened a page of the new words. Hence:

1. **Run the data check after every write to a database** — it is read-only.
   `python scripts/check_data.py` for the local file DB,
   `python scripts/check_data.py --target turso` for production. An `ERROR`
   line blocks: fix or backfill before going on (`WARN` lines are known debt
   and do not block).
2. **A batch is done when its pages render, not when its rows are inserted.**
   Import → local check → push → Turso check → open ~10 random pages of the new
   batch on the live site (every language the batch covers) and confirm 200 →
   only then report "done", quoting the check output and the sampled URLs.
3. **Release gate order is fixed:** `tsc → vitest → eslint → e2e` — one step
   green before the next; never commit or push on a red step. The e2e suite
   (`scripts/test.mjs`) opens one real word page per language × source; give
   any new page type the same treatment.
4. **A new importer copies the INSERT of the previous batch's importer**
   instead of retyping it. Every `*_json` column needs its real shape — a
   placeholder `{}` is how this started.

Standing rules (multilingual discipline, gotchas) live in `CONVENTIONS.md`.
