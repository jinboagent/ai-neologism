import { notFound } from "next/navigation";
import { BrowseLetter, BROWSE_LETTERS } from "@/components/pages/index-page";
import { getDictionary } from "@/lib/i18n";
import { localizedAlternates } from "@/lib/i18n/meta";

// ISR (1 day): a letter's words change only when the dictionary changes, and
// every publish marks these pages stale at once (revalidatePath). Prerendering
// the whole alphabet at build time keeps request-time database reads at zero.
export const revalidate = 86400;

export function generateStaticParams() {
  return BROWSE_LETTERS.map((letter) => ({ letter }));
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

export async function generateMetadata({ params }: { params: Promise<{ letter: string }> }) {
  const { letter: raw } = await params;
  const letter = normalize(raw);
  const t = getDictionary("en");
  if (!letter) return { title: t.metaIndexTitle };
  return {
    title: `${letter} · ${t.metaIndexTitle}`,
    alternates: localizedAlternates("en", `/browse/${letter}`),
  };
}

export default async function Page({ params }: { params: Promise<{ letter: string }> }) {
  const { letter: raw } = await params;
  const letter = normalize(raw);
  if (!letter) notFound();
  return <BrowseLetter locale="en" letter={letter} />;
}
