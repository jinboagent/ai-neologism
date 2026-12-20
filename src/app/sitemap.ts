import type { MetadataRoute } from "next";
import { qAll } from "@/lib/db";
import { SITE_URL } from "@/lib/site";
import { LOCALES, localePath, type Locale } from "@/lib/i18n/core";

// ISR (6 h): regenerated at most six times a day (and immediately on publish —
// the review routes call revalidatePath("/", "layout")), so words approved through
// the admin queue still appear without a redeploy, but Googlebot's repeated
// fetches no longer scan the whole words table each time (hourly was ≈ 250k
// billed rows a day for one file).
export const revalidate = 21600;

// SQLite's datetime('now') yields "YYYY-MM-DD HH:MM:SS" in UTC with no zone
// marker; append one so Date parses it as UTC instead of the server's locale.
function toUtcDate(sqlite: string): Date {
  return new Date(`${sqlite.replace(" ", "T")}Z`);
}

// Chrome pages that exist in every locale (the action/owner pages stay EN-only).
// /popularity is deliberately NOT listed (data-protection review 2026-12-20, finding A):
// it is the one chrome page whose every render reads the words table, and a sitemap
// entry with changeFrequency "daily" reads as an invitation to crawl it around the
// clock. The page stays public and linked; it is just not advertised to crawlers.
const CHROME: { path: string; changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"]; priority: number }[] = [
  { path: "/", changeFrequency: "daily", priority: 1 },
  { path: "/browse", changeFrequency: "daily", priority: 0.9 },
  { path: "/games", changeFrequency: "daily", priority: 0.7 },
  { path: "/seeds", changeFrequency: "daily", priority: 0.6 },
  { path: "/contribute", changeFrequency: "weekly", priority: 0.6 },
  { path: "/sources", changeFrequency: "weekly", priority: 0.5 },
  { path: "/criteria", changeFrequency: "monthly", priority: 0.5 },
  { path: "/about", changeFrequency: "monthly", priority: 0.5 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
  { path: "/impressum", changeFrequency: "yearly", priority: 0.3 },
];
const LOCALIZED = new Set(["/", "/browse", "/games", "/criteria", "/about"]);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const rows = await qAll<{ slug: string; language: string; concept_id: number | null; updated_at: string }>(
    "SELECT slug, language, concept_id, updated_at FROM words WHERE status = 'published' ORDER BY id"
  );

  const entries: MetadataRoute.Sitemap = [];
  for (const page of CHROME) {
    const base = { changeFrequency: page.changeFrequency, priority: page.priority };
    if (LOCALIZED.has(page.path)) {
      // All four locales + x-default → EN.
      const languages: Record<string, string> = { "x-default": `${SITE_URL}${page.path}` };
      for (const l of LOCALES) languages[l] = `${SITE_URL}${localePath(l, page.path)}`;
      entries.push({ url: `${SITE_URL}${localePath("en", page.path)}`, ...base, alternates: { languages } });
      for (const l of ["de", "es", "fr"] as Locale[]) {
        entries.push({ url: `${SITE_URL}${localePath(l, page.path)}`, ...base, alternates: { languages } });
      }
    } else {
      entries.push({ url: `${SITE_URL}${page.path}`, ...base });
    }
  }

  // Word entries: EN at the root, localized siblings under /{locale}. hreflang
  // languages come from each entry's concept family (only published members).
  const byConcept = new Map<number, typeof rows>();
  for (const r of rows) {
    if (r.concept_id == null) continue;
    const list = byConcept.get(r.concept_id) ?? [];
    list.push(r);
    byConcept.set(r.concept_id, list);
  }
  for (const r of rows) {
    const url = r.language === "en" ? `${SITE_URL}/words/${r.slug}` : `${SITE_URL}/${r.language}/words/${r.slug}`;
    const family = r.concept_id != null ? (byConcept.get(r.concept_id) ?? []) : [];
    const entry: MetadataRoute.Sitemap[number] = {
      url,
      lastModified: toUtcDate(r.updated_at),
      changeFrequency: "weekly",
      priority: 0.8,
    };
    if (family.length > 0) {
      const languages: Record<string, string> = {};
      for (const m of family) {
        languages[m.language] = m.language === "en" ? `${SITE_URL}/words/${m.slug}` : `${SITE_URL}/${m.language}/words/${m.slug}`;
      }
      languages["x-default"] = `${SITE_URL}/words/${(family.find((m) => m.language === "en") ?? family[0]).slug}`;
      entry.alternates = { languages };
    }
    entries.push(entry);
  }

  return entries;
}
