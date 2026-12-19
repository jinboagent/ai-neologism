// Share links for the share row. Client-safe: no server imports.
//
// Every target is a plain link to the platform's own "compose" page, so no
// third-party script loads until the visitor clicks — nothing is tracked
// beforehand and no cookie banner is needed. The platforms that draw a preview
// card (Facebook, LinkedIn, X, Telegram, WhatsApp, iMessage…) read the Open
// Graph tags the pages already emit, including the per-entry card image.

import { localePath, type Locale } from "@/lib/i18n/core";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export type ShareTargetId =
  | "x"
  | "facebook"
  | "whatsapp"
  | "bluesky"
  | "threads"
  | "linkedin"
  | "telegram"
  | "reddit"
  | "email";

export type ShareContent = {
  locale: Locale;
  /** Site path without the locale prefix, e.g. "/words/x" — localePath adds it. */
  path: string;
  /** What the page is: a headword, a page title. */
  title: string;
  /** The sentence that goes with the link — a definition, a page subtitle. Falls back to the title. */
  text?: string;
};

/** The platforms, in display order. Brand names are proper nouns — never translated. */
export const SHARE_TARGETS: { id: ShareTargetId; name: string }[] = [
  { id: "x", name: "X" },
  { id: "facebook", name: "Facebook" },
  { id: "whatsapp", name: "WhatsApp" },
  { id: "bluesky", name: "Bluesky" },
  { id: "threads", name: "Threads" },
  { id: "linkedin", name: "LinkedIn" },
  { id: "telegram", name: "Telegram" },
  { id: "reddit", name: "Reddit" },
  { id: "email", name: "Email" },
];

/** One line, single spaces — a definition may carry line breaks. */
function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Cut to at most `max` characters: on a word boundary when one sits in the
 * last 40%, and never through a surrogate pair (a definition may hold an emoji).
 */
export function clip(text: string, max: number): string {
  const s = oneLine(text);
  if (s.length <= max) return s;
  let head = s.slice(0, max - 1);
  const space = head.lastIndexOf(" ");
  if (space > max * 0.6) head = head.slice(0, space);
  const last = head.charCodeAt(head.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) head = head.slice(0, -1);
  return `${head}…`;
}

/** Absolute canonical URL, built from SITE_URL like every other outgoing URL. */
export function shareUrl({ locale, path }: Pick<ShareContent, "locale" | "path">): string {
  const p = localePath(locale, path);
  return p === "/" ? SITE_URL : `${SITE_URL}${p}`;
}

/** The sentence that accompanies the link on the text-first platforms and in the OS share sheet. */
export function shareMessage(c: ShareContent): string {
  return oneLine(c.text ?? c.title);
}

const enc = encodeURIComponent;

export function shareLinks(c: ShareContent): Record<ShareTargetId, string> {
  const url = shareUrl(c);
  const msg = shareMessage(c);
  // Each platform has its own length limit, and the ones that take the URL
  // inside the text count it against the same budget.
  // X counts a link as 23 of its 280 characters, and a longer tweet pushes the
  // preview card below "Show more" — so the sentence stays well under that.
  const x = clip(msg, 200);
  // Bluesky: 300. Threads: 500.
  const bluesky = clip(msg, 300 - url.length - 1);
  const threads = clip(msg, 500 - url.length - 1);
  // The site-level row (footer) shares the homepage: its title already is the site name.
  const subject = c.title === SITE_NAME ? c.title : `${c.title} · ${SITE_NAME}`;
  return {
    x: `https://x.com/intent/tweet?text=${enc(x)}&url=${enc(url)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`,
    whatsapp: `https://wa.me/?text=${enc(`${clip(msg, 600)} ${url}`)}`,
    bluesky: `https://bsky.app/intent/compose?text=${enc(`${bluesky} ${url}`)}`,
    threads: `https://www.threads.com/intent/post?text=${enc(`${threads} ${url}`)}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`,
    // Telegram trims the text that accompanies a link at about 200 characters.
    telegram: `https://t.me/share/url?url=${enc(url)}&text=${enc(clip(msg, 200))}`,
    reddit: `https://www.reddit.com/submit?url=${enc(url)}&title=${enc(clip(msg, 300))}`,
    email: `mailto:?subject=${enc(subject)}&body=${enc(`${msg}\r\n\r\n${url}`)}`,
  };
}
