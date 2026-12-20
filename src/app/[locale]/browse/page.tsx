import { notFound } from "next/navigation";
import { BrowseOverview } from "@/components/pages/index-page";
import { isLocale, UI_LOCALES } from "@/lib/i18n/core";
import { getDictionary } from "@/lib/i18n";
import { localizedAlternates } from "@/lib/i18n/meta";

// ISR (1 h) — see the root browse page for the rationale (renamed off /index:
// app/index/page.tsx collided with "/" in the build output, app/index.html;
// words live on the per-letter pages now).
export const revalidate = 3600;

export function generateStaticParams() {
  return UI_LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale) || locale === "en") return {};
  const t = getDictionary(locale);
  return { title: t.metaIndexTitle, alternates: localizedAlternates(locale, "/browse") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale) || locale === "en") notFound();
  return <BrowseOverview locale={locale} />;
}
