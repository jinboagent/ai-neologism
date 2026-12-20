import { PopularityPage } from "@/components/pages/popularity-page";
import { getDictionary } from "@/lib/i18n";
import { localizedAlternates } from "@/lib/i18n/meta";

// ISR (5 min): the four lens tables are computed once per revalidation window
// and edge-cached. Replaces force-dynamic, which re-rendered (and after the
// data-cache window, re-scanned) on every request (data-protection review
// 2026-12-20, finding A).
export const revalidate = 300;

export function generateMetadata() {
  const t = getDictionary("en");
  return { title: t.metaPopularityTitle, alternates: localizedAlternates("en", "/popularity") };
}

export default function Page() {
  return <PopularityPage locale="en" />;
}
