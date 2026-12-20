import Link from "next/link";
import { WordTable } from "@/components/word-table";
import { ShareRow } from "@/components/share-row";
import { alphabetIndex, listByLetter } from "@/lib/words";
import { localePath, type Locale } from "@/lib/i18n/core";
import { getDictionary } from "@/lib/i18n";

/** The letters a browse URL may carry: ASCII A–Z plus the German initials
 * (matches the filter alphabetIndex and listByLetter apply). */
export const BROWSE_LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "Ä", "Ö", "Ü"];

/**
 * /browse: the letter navigation only — one row of links with counts. The
 * words themselves live on the per-letter pages (/browse/A …), so no visitor
 * downloads a multi-megabyte dictionary dump anymore (the single-page index
 * was 5.7 MB; this overview is a few KB and each letter page ~200 KB).
 */
export async function BrowseOverview({ locale }: { locale: Locale }) {
  const t = getDictionary(locale);
  // One pass over the language's published partition. The old single-page
  // index walked it once per letter on top of that (26–30 scans, ≈ 70–80k
  // billed rows per render) while being force-dynamic — the main drain behind
  // the 2026-12-16 Turso read-quota outage.
  const letters = await alphabetIndex(locale);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <h1 className="word-title text-2xl font-bold">{t.indexTitle}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t.indexSub}</p>
      <ShareRow locale={locale} path="/browse" title={t.indexTitle} text={t.indexSub} label={t.sharePage} className="mt-3" />

      {letters.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-border bg-card p-6 text-center">
          <p className="text-muted-foreground">{t.indexEmpty}</p>
          <Link href="/contribute" className="mt-2 inline-block text-primary hover:underline">
            {t.indexCoinFirst}
          </Link>
        </div>
      ) : (
        <nav aria-label="Alphabet" className="mt-4 flex flex-wrap gap-1.5">
          {letters.map((l) => (
            <Link
              key={l.letter}
              href={`${localePath(locale, "/browse")}/${l.letter}`}
              className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-border bg-card text-sm font-medium hover:border-primary hover:text-primary transition-colors"
            >
              {l.letter}
              <span className="ml-1 text-xs text-muted-foreground">{l.words.length}</span>
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

/**
 * /browse/{letter}: one letter's published words (owner decision 2026-12-20:
 * split the single-page index into letter pages).
 */
export async function BrowseLetter({ locale, letter }: { locale: Locale; letter: string }) {
  const t = getDictionary(locale);
  const words = await listByLetter(letter, locale);
  const at = BROWSE_LETTERS.indexOf(letter);
  const prev = at > 0 ? BROWSE_LETTERS[at - 1] : null;
  const next = at >= 0 && at < BROWSE_LETTERS.length - 1 ? BROWSE_LETTERS[at + 1] : null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <Link href={localePath(locale, "/browse")} className="text-sm text-muted-foreground hover:text-primary">
        ← {t.indexTitle}
      </Link>
      <h1 className="word-title mt-2 text-2xl font-bold">
        {letter}
        <span className="ml-2 text-sm font-normal text-muted-foreground">{t.indexCount(words.length)}</span>
      </h1>

      {words.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-border bg-card p-6 text-center">
          <p className="text-muted-foreground">{t.indexEmpty}</p>
          <Link href="/contribute" className="mt-2 inline-block text-primary hover:underline">
            {t.indexCoinFirst}
          </Link>
        </div>
      ) : (
        <div className="mt-4">
          <WordTable words={words} showDate={false} locale={locale} />
        </div>
      )}

      <nav aria-label="Alphabet" className="mt-6 flex justify-between text-sm">
        {prev ? (
          <Link
            href={`${localePath(locale, "/browse")}/${prev}`}
            className="rounded-lg border border-border bg-card px-3 py-1.5 hover:border-primary hover:text-primary"
          >
            ← {prev}
          </Link>
        ) : <span />}
        {next ? (
          <Link
            href={`${localePath(locale, "/browse")}/${next}`}
            className="rounded-lg border border-border bg-card px-3 py-1.5 hover:border-primary hover:text-primary"
          >
            {next} →
          </Link>
        ) : <span />}
      </nav>
    </div>
  );
}
