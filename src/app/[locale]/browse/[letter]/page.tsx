import { notFound } from "next/navigation";
import { BrowseLetter, BROWSE_LETTERS } from "@/components/pages/index-page";
import { isLocale, UI_LOCALES } from "@/lib/i18n/core";
import { getDictionary } from "@/lib/i18n";
import { localizedAlternates } from "@/lib/i18n/meta";

// ISR (1 day) — see the root browse page; the alphabet is prerendered at
// build time per locale, publishes mark it stale at once.
export const revalidate = 86400;

export function generateStaticParams() {
  return UI_LOCALES.flatMap((locale) => BROWSE_LETTERS.map((letter) => ({ locale, letter })));
}

function normalize(raw: string): string | null {
  // The segment can arrive percent-encoded (a literal Ä in a URL is %C3%84 on
  // the wire); decode first, then upper-case and match the supported letters.
  let candidate = raw;
  try {
    candidate = decodeURIComponent(raw);
  } catch {
    // malformed escape — fall through to the literal match
  }
  const letter = candidate.trim().toUpperCase();
  return BROWSE_LETTERS.includes(letter) ? letter : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; letter: string }>;
}) {
  const { locale, letter: raw } = await params;
  const letter = normalize(raw);
  if (!isLocale(locale) || locale === "en" || !letter) return {};
  const t = getDictionary(locale);
  return {
    title: `${letter} · ${t.metaIndexTitle}`,
    alternates: localizedAlternates(locale, `/browse/${letter}`),
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ locale: string; letter: string }>;
}) {
  const { locale, letter: raw } = await params;
  const letter = normalize(raw);
  if (!isLocale(locale) || locale === "en" || !letter) notFound();
  return <BrowseLetter locale={locale} letter={letter} />;
}
