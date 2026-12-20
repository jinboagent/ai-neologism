import { WordTable } from "@/components/word-table";
import { ShareRow } from "@/components/share-row";
import { PopularityTabs } from "@/components/popularity-tabs";
import { popularity, type PopularityLens } from "@/lib/words";
import type { Locale } from "@/lib/i18n/core";
import { getDictionary } from "@/lib/i18n";

// ISR (revalidate = 300, set on the route): all four lens tables are computed
// once per revalidation window and edge-cached; the tabs only toggle visibility
// client-side. Replaces the force-dynamic page that re-rendered on every
// request (data-protection review 2026-12-20, finding A) — crawlers that
// ignore robots now cost one function call per window, not one per request.
// Old ?lens=… links keep working: the query is ignored, the page opens on the
// first lens.
const LENS_ORDER: PopularityLens[] = ["trending", "endorsed", "contested", "verified"];

export async function PopularityPage({ locale }: { locale: Locale }) {
  const t = getDictionary(locale);
  const labels: Record<PopularityLens, string> = {
    trending: t.lensTrending,
    endorsed: t.lensEndorsed,
    contested: t.lensContested,
    verified: t.lensVerified,
  };
  const blurbs: Record<PopularityLens, string> = {
    trending: t.lensTrendingBlurb,
    endorsed: t.lensEndorsedBlurb,
    contested: t.lensContestedBlurb,
    verified: t.lensVerifiedBlurb,
  };
  const words = new Map<PopularityLens, Awaited<ReturnType<typeof popularity>>>();
  for (const lens of LENS_ORDER) words.set(lens, await popularity(lens, 10, locale));

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <h1 className="word-title text-2xl font-bold">{t.popTitle}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t.popSub}</p>
      <ShareRow locale={locale} path="/popularity" title={t.popTitle} text={t.popSub} label={t.sharePage} className="mt-3" />
      <PopularityTabs tabs={LENS_ORDER.map((lens) => ({ key: lens, label: labels[lens], blurb: blurbs[lens] }))}>
        {LENS_ORDER.map((lens) => {
          const w = words.get(lens)!;
          return (
            <section key={lens} className="mt-4">
              {w.length === 0 ? (
                <p className="mt-5 rounded-lg border border-dashed border-border bg-card p-5 text-muted-foreground">{t.popEmpty}</p>
              ) : (
                <WordTable words={w} numbered locale={locale} />
              )}
            </section>
          );
        })}
      </PopularityTabs>
    </div>
  );
}
