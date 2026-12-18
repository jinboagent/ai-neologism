// Apply the batch-3R "form occupied" declines to the live database.
//
// On 2026-11-28 the 16 batch-3 originals whose REVISE slot was re-derived in
// batch-3R were declined in the LOCAL database only (import-3r.mjs first pass
// + decline-3r-originals.mjs): status='declined' plus a return_notes pointer.
// local/sync-to-turso.mjs is insert-only, so the live rows kept their old
// status — 14 sat in the review queue and 2 (crushcardio, leftcall) stayed
// published next to their own replacements. The disposition is recorded in
// wordstoreview/batch-3r-review-verdicts-2026-11-28.md ("Original-slot
// disposition").
//
// The local rows are the source of truth. Each live row gets what the site's
// own admin decline writes (src/app/api/admin/review/route.ts): the status
// update and a reviews row (reviewer 'admin', action 'decline'), in one
// transaction. The UPDATE is guarded by the live status read just before, so a
// row that changed in between is rolled back and reported.
//
// Safety: a row is only declined when the word that replaced it is published on
// live. The replacement is read from the note when it names one, otherwise from
// the "replaces" field of wordstoreview/batch-3r-all.json. Rows without a
// published replacement need --allow-unreplaced (see NOTE_FIXES).
//
// The live rows are backed up to wordstoreview/ before the first write.
//
//   node scripts/batch/apply-3r-declines-turso.mjs                         # dry run (default)
//   node scripts/batch/apply-3r-declines-turso.mjs --commit
//   node scripts/batch/apply-3r-declines-turso.mjs --commit --allow-unreplaced
import { createClient } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "..");
const WTR = path.join(ROOT, "wordstoreview");
const COMMIT = process.argv.includes("--commit");
const ALLOW_UNREPLACED = process.argv.includes("--allow-unreplaced");
const EXPECT = 16;
const NOTE_HEAD = "Form occupied by an existing product/phrase — REVISE slot replaced by ";
const NAMED = /^Form occupied by an existing product\/phrase — REVISE slot replaced by batch-3R re-derivation "([a-z0-9-]+)"\.$/;
const APPLICABLE = ["in_review", "published"];

// Two locals notes overstate what happened (verdicts file, same section):
// funfront's replacement was rejected in the UD sweep, slanglag never got one.
// These rows are declined with the accurate wording instead.
const NOTE_FIXES = {
  funfront: 'Form occupied by an existing product/phrase — REVISE slot re-derived as "smilegrind", which was rejected in the 2026-11-28 UD sweep; no replacement published.',
  slanglag: "Form occupied by an existing product/phrase — flagged REVISE by the 2026-11-28 UD sweep; no batch-3R replacement yet, pending re-derivation.",
};

// Credentials: .env.turso at the repo root (gitignored via the .env* rule).
function readTursoEnv() {
  const file = path.join(ROOT, ".env.turso");
  if (!fs.existsSync(file)) throw new Error(`no ${path.basename(file)} at the repo root (TURSO_DATABASE_URL, TURSO_AUTH_TOKEN)`);
  const env = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) throw new Error(".env.turso needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN");
  return env;
}

async function main() {
  const turso = readTursoEnv();
  const local = createClient({ url: `file:${path.join(ROOT, "data", "ai-neologism.db").replace(/\\/g, "/")}` });
  const remote = createClient({ url: turso.TURSO_DATABASE_URL, authToken: turso.TURSO_AUTH_TOKEN });
  try {
    const targets = (await local.execute({
      sql: "SELECT slug, word, return_notes FROM words WHERE status = 'declined' AND return_notes LIKE ? ORDER BY slug",
      args: [`${NOTE_HEAD}%`],
    })).rows.map((r) => ({ slug: String(r.slug), word: String(r.word), localNote: String(r.return_notes) }));
    console.log(`local declines carrying the batch-3R note: ${targets.length}`);
    if (targets.length !== EXPECT) throw new Error(`expected ${EXPECT}, found ${targets.length} — nothing written`);

    // Which 3R word replaced which original — the "replaces" field names the
    // original with a parenthetical reason, hence the substring match.
    const rederived = JSON.parse(fs.readFileSync(path.join(WTR, "batch-3r-all.json"), "utf8"));

    const live = [];
    for (const t of targets) {
      const rows = (await remote.execute({ sql: "SELECT * FROM words WHERE slug = ?", args: [t.slug] })).rows;
      if (rows.length !== 1) throw new Error(`live row for ${t.slug}: expected 1, found ${rows.length} — nothing written`);
      const named = NAMED.exec(t.localNote)?.[1];
      const fromManifest = rederived.find((e) => String(e.replaces ?? "").toLowerCase().includes(t.word.toLowerCase()))?.word;
      const replacement = named ?? fromManifest ?? null;
      const rep = replacement
        ? (await remote.execute({ sql: "SELECT status FROM words WHERE slug = ? AND language = 'en'", args: [replacement.toLowerCase()] })).rows[0]
        : undefined;
      live.push({
        ...t,
        row: rows[0],
        note: NOTE_FIXES[t.slug] ?? t.localNote,
        replacement,
        replacementLive: rep ? String(rep.status) : null,
      });
    }

    for (const { slug, row, replacement, replacementLive } of live) {
      console.log(`  ${slug.padEnd(18)} live=${String(row.status).padEnd(10)} → declined   replaced by ${replacement ?? "(none)"}: ${replacementLive ?? "not in live DB"}`);
    }

    const unreplaced = live.filter((x) => x.replacementLive !== "published");
    if (unreplaced.length && !ALLOW_UNREPLACED) {
      throw new Error(`no published replacement on live for ${unreplaced.map((x) => x.slug).join(", ")} — nothing written (pass --allow-unreplaced to decline them anyway)`);
    }
    const toDo = live.filter(({ row }) => APPLICABLE.includes(String(row.status)));
    const done = live.filter(({ row }) => row.status === "declined").length;
    const odd = live.filter(({ row }) => !APPLICABLE.includes(String(row.status)) && row.status !== "declined");
    if (odd.length) throw new Error(`unexpected live status: ${odd.map((x) => `${x.slug}=${x.row.status}`).join(", ")} — nothing written`);
    console.log(`\n${COMMIT ? "COMMIT" : "DRY"}: ${toDo.length} to decline, ${done} already declined on live; ${unreplaced.length} without a published replacement${unreplaced.length && ALLOW_UNREPLACED ? " (allowed)" : ""}.`);
    if (!COMMIT || toDo.length === 0) return;

    const backup = path.join(WTR, `turso-backup-3r-declines-${new Date().toISOString().slice(0, 10)}.json`);
    fs.writeFileSync(backup, JSON.stringify({
      taken_at: new Date().toISOString(),
      note: "Live rows as they were before apply-3r-declines-turso.mjs. To undo one: UPDATE words SET status=<status>, return_notes=<return_notes> WHERE id=<id>, and delete its reviews row (reviewer_key_hash='admin', action='decline').",
      rows: toDo.map((x) => x.row),
    }, null, 2));
    console.log(`backup: ${path.relative(ROOT, backup)} (${toDo.length} rows)`);

    let applied = 0;
    for (const { slug, note, row } of toDo) {
      const id = Number(row.id);
      const tx = await remote.transaction("write");
      try {
        const upd = await tx.execute({
          sql: "UPDATE words SET status='declined', return_notes=?, updated_at=datetime('now') WHERE id=? AND status=?",
          args: [note, id, String(row.status)],
        });
        if (Number(upd.rowsAffected) !== 1) throw new Error(`${slug}: live status changed since it was read — rolled back`);
        await tx.execute({
          sql: "INSERT INTO reviews (word_id, reviewer_key_hash, action, reason) VALUES (?, 'admin', 'decline', ?)",
          args: [id, note],
        });
        await tx.commit();
        applied++;
        console.log(`  declined ${slug} (was ${row.status})`);
      } catch (e) {
        await tx.rollback();
        throw e;
      }
    }
    console.log(`applied ${applied}/${toDo.length}`);
  } finally {
    // The embedded libsql client on Windows asserts if the process dies with
    // open handles — close both before returning or throwing.
    local.close();
    remote.close();
  }
}

try {
  await main();
} catch (e) {
  console.error(`apply-3r-declines: ${e.message}`);
  process.exitCode = 1;
}
