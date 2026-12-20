import { notFound } from "next/navigation";
import { PopularityPage } from "@/components/pages/popularity-page";
import { isLocale, UI_LOCALES } from "@/lib/i18n/core";
import { getDictionary } from "@/lib/i18n";
import { localizedAlternates } from "@/lib/i18n/meta";

// ISR (5 min), one prerender per locale — see src/app/popularity/page.tsx.
export const revalidate = 300;

export function generateStaticParams() {
  return UI_LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale) || locale === "en") return {};
  const t = getDictionary(locale);
  return { title: t.metaPopularityTitle, alternates: localizedAlternates(locale, "/popularity") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale) || locale === "en") notFound();
  return <PopularityPage locale={locale} />;
}
