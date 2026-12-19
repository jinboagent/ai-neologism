import { describe, expect, it } from "vitest";
import { clip, SHARE_TARGETS, shareLinks, shareMessage, shareUrl, type ShareContent } from "@/lib/share";
import { SITE_NAME, SITE_URL } from "@/lib/site";

const entry: ShareContent = {
  locale: "en",
  path: "/words/printertraitor",
  title: "printertraitor",
  text: '"printertraitor" — The shared office printer that works for everyone except the person printing the urgent thing.',
};
const ENTRY_URL = `${SITE_URL}/words/printertraitor`;

/** Read one query parameter back out of a share link. */
function param(href: string, name: string): string | null {
  return new URL(href).searchParams.get(name);
}

describe("clip", () => {
  it("returns a string that already fits unchanged", () => {
    expect(clip("abcde", 5)).toBe("abcde");
    expect(clip("abc", 5)).toBe("abc");
  });

  it("collapses line breaks and runs of spaces into single spaces", () => {
    expect(clip("a\n\nb   c\t\td", 100)).toBe("a b c d");
  });

  it("cuts on a word boundary with an ellipsis and never exceeds the limit", () => {
    const out = clip("one two three four five six seven", 20);
    expect(out).toBe("one two three four…");
    expect(out.length).toBeLessThanOrEqual(20);
  });

  it("cuts hard when no space sits near the end", () => {
    const out = clip("a".repeat(300), 40);
    expect(out).toBe(`${"a".repeat(39)}…`);
  });

  it("never splits an emoji (surrogate pair) in half", () => {
    expect(clip("😀".repeat(100), 10)).toBe("😀😀😀😀…");
  });
});

describe("shareUrl", () => {
  it("builds the canonical URL: English at the root, other languages prefixed", () => {
    expect(shareUrl(entry)).toBe(ENTRY_URL);
    expect(shareUrl({ locale: "de", path: "/words/druckerverraeter" })).toBe(`${SITE_URL}/de/words/druckerverraeter`);
  });

  it("gives the homepage its canonical form without a trailing slash", () => {
    expect(shareUrl({ locale: "en", path: "/" })).toBe(SITE_URL);
    expect(shareUrl({ locale: "fr", path: "/" })).toBe(`${SITE_URL}/fr`);
  });
});

describe("shareLinks", () => {
  it("returns exactly one link per listed target", () => {
    const ids = SHARE_TARGETS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(shareLinks(entry)).sort()).toEqual([...ids].sort());
  });

  it("links every platform on its own https host, email by mailto", () => {
    const links = shareLinks(entry);
    expect(links.email.startsWith("mailto:")).toBe(true);
    const hosts = SHARE_TARGETS.filter((t) => t.id !== "email").map((t) => new URL(links[t.id]).host);
    expect(hosts).toEqual([
      "x.com",
      "www.facebook.com",
      "wa.me",
      "bsky.app",
      "www.threads.com",
      "www.linkedin.com",
      "t.me",
      "www.reddit.com",
    ]);
  });

  it("gives the card-building platforms the URL alone — they read the Open Graph tags", () => {
    const links = shareLinks(entry);
    expect(param(links.facebook, "u")).toBe(ENTRY_URL);
    expect([...new URL(links.facebook).searchParams.keys()]).toEqual(["u"]);
    expect(param(links.linkedin, "url")).toBe(ENTRY_URL);
    expect([...new URL(links.linkedin).searchParams.keys()]).toEqual(["url"]);
  });

  it("puts the sentence and the URL together on the text-first platforms", () => {
    const links = shareLinks(entry);
    const post = `${entry.text} ${ENTRY_URL}`;
    expect(param(links.whatsapp, "text")).toBe(post);
    expect(param(links.bluesky, "text")).toBe(post);
    expect(param(links.threads, "text")).toBe(post);
    expect(param(links.x, "text")).toBe(entry.text);
    expect(param(links.x, "url")).toBe(ENTRY_URL);
  });

  it("sends Telegram the link with a short text, Reddit the link with a title", () => {
    const links = shareLinks(entry);
    expect(param(links.telegram, "url")).toBe(ENTRY_URL);
    expect(param(links.telegram, "text")).toBe(entry.text);
    expect(param(links.reddit, "url")).toBe(ENTRY_URL);
    expect(param(links.reddit, "title")).toBe(entry.text);
  });

  it("addresses the email with the entry name and the site, and puts the link in the body", () => {
    const links = shareLinks(entry);
    expect(param(links.email, "subject")).toBe(`printertraitor · ${SITE_NAME}`);
    expect(param(links.email, "body")).toBe(`${entry.text}\r\n\r\n${ENTRY_URL}`);
  });

  it("does not name the site twice when the page being shared IS the site", () => {
    const home = { locale: "en" as const, path: "/", title: SITE_NAME, text: "Words for what we feel but can't name yet." };
    expect(param(shareLinks(home).email, "subject")).toBe(SITE_NAME);
  });

  it("shares the language edition the visitor is reading", () => {
    const links = shareLinks({ locale: "de", path: "/words/druckerverraeter", title: "Druckerverräter" });
    const deUrl = `${SITE_URL}/de/words/druckerverraeter`;
    expect(param(links.facebook, "u")).toBe(deUrl);
    expect(param(links.bluesky, "text")).toBe(`Druckerverräter ${deUrl}`);
  });

  it("falls back to the title when the page has no sentence of its own", () => {
    const links = shareLinks({ locale: "en", path: "/about", title: "About & methodology" });
    expect(shareMessage({ locale: "en", path: "/about", title: "About & methodology" })).toBe("About & methodology");
    expect(param(links.reddit, "title")).toBe("About & methodology");
    expect(param(links.whatsapp, "text")).toBe(`About & methodology ${SITE_URL}/about`);
  });

  it("keeps a definition with URL-sensitive characters inside its own parameter", () => {
    const sneaky = `A & b #c "d" 'e' +f?g=h — café äöü „naïve“ &url=https://evil.example`;
    const links = shareLinks({ ...entry, text: sneaky });
    for (const id of ["whatsapp", "bluesky", "threads", "telegram"] as const) {
      expect(param(links[id], "text")).toContain(sneaky);
    }
    expect(param(links.x, "text")).toBe(sneaky);
    // The "&url=" inside the definition must not become a second url parameter.
    expect(new URL(links.x).searchParams.getAll("url")).toEqual([ENTRY_URL]);
  });

  it("cuts a long definition to each platform's own limit", () => {
    const links = shareLinks({ ...entry, text: "word ".repeat(200) });
    const endsWithEllipsis = (s: string | null) => s !== null && s.endsWith("…");

    const xText = param(links.x, "text")!;
    expect(xText.length).toBeLessThanOrEqual(200);
    expect(endsWithEllipsis(xText)).toBe(true);

    // Bluesky: 300 characters including the URL; Threads: 500. Both carry the
    // URL at the end, so the ellipsis sits just before it.
    const cutBefore = (s: string) => s.slice(0, -(ENTRY_URL.length + 1));
    const blueskyText = param(links.bluesky, "text")!;
    expect(blueskyText.length).toBeLessThanOrEqual(300);
    expect(blueskyText.endsWith(` ${ENTRY_URL}`)).toBe(true);
    expect(endsWithEllipsis(cutBefore(blueskyText))).toBe(true);
    const threadsText = param(links.threads, "text")!;
    expect(threadsText.length).toBeLessThanOrEqual(500);
    expect(endsWithEllipsis(cutBefore(threadsText))).toBe(true);

    expect(param(links.telegram, "text")!.length).toBeLessThanOrEqual(200);
    expect(param(links.reddit, "title")!.length).toBeLessThanOrEqual(300);
  });
});
