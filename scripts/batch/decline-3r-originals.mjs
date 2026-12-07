// Decline the 4 remaining form-occupied batch-3 REVISE originals whose
// replacements shipped in batch-3R (glancegains, trailpreamble, screwheirloom,
// searchsediment). Idempotent: only touches rows still in_review.
import { createClient } from "@libsql/client";
const db = createClient({ url: `file:data/ai-neologism.db`.replace(/\\/g, "/") });
const ORIGINALS = {
  crushcardio: "glancegains",
  leftcall: "trailpreamble",
  orphanbolt: "screwheirloom",
  seosludge: "searchsediment",
};
let n = 0;
for (const [slug, replacement] of Object.entries(ORIGINALS)) {
  const res = await db.execute({
    sql: "UPDATE words SET status='declined', return_notes = ?, updated_at = datetime('now') WHERE slug = ? AND status='in_review'",
    args: [`Form occupied by an existing product/phrase — REVISE slot replaced by batch-3R re-derivation "${replacement}".`, slug],
  });
  if (Number(res.rowsAffected) > 0) { console.log(`declined ${slug} → ${replacement}`); n++; }
  else console.log(`skip ${slug} (not in_review)`);
}
console.log(`declined ${n}/4`);
