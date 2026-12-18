// Find dangling related_words references on Turso: slugs referenced in
// related_words arrays that do NOT exist as published words.
//
//   node scripts/batch/find-dangling-related.mjs
//
import { createClient } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";

function readTursoEnv() {
  const file = path.join(process.cwd(), ".env.turso");
  const env = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return env;
}
const env = readTursoEnv();
const remote = createClient({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN });

const published = new Set(
  (await remote.execute("SELECT slug FROM words WHERE status='published'")).rows.map((r) => String(r.slug))
);
console.log(`published slugs: ${published.size}`);

const rows = await remote.execute("SELECT id, slug, language, related_words FROM words WHERE related_words IS NOT NULL AND related_words != '[]'");
let danglingTotal = 0;
const report = [];
for (const row of rows.rows) {
  let arr;
  try { arr = JSON.parse(String(row.related_words)); } catch { continue; }
  if (!Array.isArray(arr)) continue;
  const bad = arr.filter((s) => !published.has(String(s)));
  if (bad.length > 0) {
    danglingTotal += bad.length;
    report.push({ id: row.id, slug: String(row.slug), lang: String(row.language), bad, keep: arr.filter((s) => published.has(String(s))) });
  }
}
console.log(`rows with dangling refs: ${report.length}, total dangling refs: ${danglingTotal}`);
for (const r of report) {
  console.log(`  [${r.lang}] ${r.slug}: bad=[${r.bad.join(", ")}] keep=[${r.keep.join(", ")}]`);
}
fs.writeFileSync("wordstoreview/dangling-related-report.json", JSON.stringify(report, null, 1), "utf8");
console.log("report → wordstoreview/dangling-related-report.json");
