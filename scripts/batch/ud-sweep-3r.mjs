// UD + Wiktionary sweep over the batch-3R replacement candidates.
// Reads word list from wordstoreview/batch-3r-all.json (not the DB — these are
// pre-insert candidates). Same API discipline as ud-sweep.mjs.
//
//   node scripts/batch/ud-sweep-3r.mjs
//
import fs from "node:fs";

const entries = JSON.parse(fs.readFileSync("wordstoreview/batch-3r-all.json", "utf8"));
const words = entries.map((e) => e.word);
console.log(`sweeping ${words.length} batch-3R candidates…`);

const udHits = [];
let done = 0;
const CONC = 10;
const queue = [...words];
await Promise.all(Array.from({ length: CONC }, async () => {
  const udOne = async (word) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(`https://api.urbandictionary.com/v0/define?term=${encodeURIComponent(word)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const j = await res.json();
        if (j.list && j.list.length > 0) {
          udHits.push({ word, definitions: j.list.slice(0, 2).map((d) => d.definition.replace(/[\r\n]+/g, " ").slice(0, 220)) });
        }
        done++;
        if (done % 100 === 0) console.log(`  UD ${done}/${words.length}`);
        return;
      } catch (e) {
        if (attempt === 2) console.log(`  UD FAIL ${word}: ${e.message}`);
        else await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
      }
    }
  };
  while (queue.length) await udOne(queue.shift());
}));

const wtHits = [];
for (let i = 0; i < words.length; i += 50) {
  const chunk = words.slice(i, i + 50);
  const titles = chunk.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("|");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`https://en.wiktionary.org/w/api.php?action=query&format=json&formatversion=2&titles=${encodeURIComponent(titles)}`);
      const j = await res.json();
      for (const page of j.query.pages) {
        if (!("missing" in page)) wtHits.push({ word: page.title.toLowerCase(), note: "Wiktionary entry exists" });
      }
      break;
    } catch (e) {
      if (attempt === 2) console.log(`  WT FAIL batch ${i}: ${e.message}`);
      else await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
    }
  }
}

fs.writeFileSync("wordstoreview/ud-sweep-3r-results.json", JSON.stringify({ udHits, wtHits, sweptAt: new Date().toISOString() }, null, 2));
console.log(`\nUD hits: ${udHits.length}  |  Wiktionary hits: ${wtHits.length}`);
for (const h of udHits) console.log(`  UD  ${h.word}: ${h.definitions[0]}`);
for (const h of wtHits) console.log(`  WT  ${h.word}`);
