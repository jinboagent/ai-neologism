# Share rows — social share buttons on entries, pages and the footer

**Date:** 2026-12-19 · **Status:** shipped (d3b77b5 + 80eb0b8, deployed and prod-verified) · **Requested by:** site owner
Owner's words: "把这样一个词条下面 生成一些 social media分享的快捷键。你可以自己决定哪些 social media、可以决定在哪些其他的页面生成这些快捷键。" — platforms and placement delegated to ZCode.

## Problem / goal

Word pages had no way to be passed on: no share links, no copy button, and the
page's own preview assets (Open Graph tags, per-entry card image) were never
surfaced to visitors. The owner wants the dictionary shared more widely.

## Decided behavior

- **Nine targets, plain links only**: X, Facebook, WhatsApp, Bluesky, Threads,
  LinkedIn, Telegram, Reddit, Email. Each is an `<a>` to the platform's own
  compose page (`intent` URLs) opening in a new tab — **no third-party widget
  script ever loads**, nothing is sent anywhere until a link is clicked
  (EU-privacy-clean, no cookie-banner implications, CSP untouched). Threads is
  undocumented by Meta; it stays last-but-one and its loss would cost nothing.
- **Placement**: the entry share row joins the votes inside the published-only
  actions band (unpublished queue items have nobody to share them with);
  site-level row in the footer identity column (always shares the homepage,
  even on owner pages — leaks nothing); page-level rows on /index, /popularity,
  /about, the games hub and every game page (each shares its own URL).
- **Per-platform message**: text-first platforms (X, WhatsApp, Bluesky,
  Threads, Telegram, Reddit, Email) carry `"word" — definition` in the page's
  language with German/Spanish/French quote marks; card-building platforms
  (Facebook, LinkedIn) carry the URL alone and read the Open Graph tags.
  Every parameter value is URL-encoded; lengths clipped per platform (X 200,
  Bluesky 300 − URL, Threads 500 − URL, Telegram 200, Reddit 300), on a word
  boundary, never through a surrogate pair.
- **Copy link button** with a `role="status"` announcement; on failure
  (no Clipboard API / permission refused) it shows the URL in a selected
  input instead. On touch devices that offer the Web Share API the row shows
  the **OS share sheet** instead of the per-platform links (one tap = every
  installed app); decided via `useSyncExternalStore` (no effect-driven
  re-render), first paint keeps the links for non-JS visitors
  (`scripting:` media guard).
- **Labels fully localized** (10 new keys × 4 dictionaries; `shareQuote`
  carries the per-language quote style). Brand names are proper nouns.
- **Icons**: official Simple Icons paths (CC0, v16.41.0) generated into
  `share-icons.tsx` by script — no hand transcription; link/share/mail in the
  house Lucide style. No emoji icons.
- **Card-image cache (share-adjacent cost fix)**: both entry
  `opengraph-image` routes now export `revalidate = 21600`. Before, they
  rendered per request — every link-preview crawler fetch re-ran Satori AND
  re-read the word (verified live: 4 GETs = 4 `X-Vercel-Cache: MISS`; ~1,350
  fetches last week, 1,050 of them Meta's AI crawler, now denied at the edge).
  Definitions are stable, so a post-edit card may lag ≤ 6 h; a deploy refreshes
  instantly (new build hash → new image URL).
- **Privacy page** documents the plain-link sharing (one sentence, EN page).
- **Skip-link regression fix** (found during this work): the layout's skip
  link has been empty since e7d739b (2026-11-10) — restored as `<SkipLink />`,
  localized from the pathname like the rest of the client chrome
  (`t.skipToContent` already existed ×4).
- **Lint hygiene**: `.vercel/**` added to eslint globalIgnores — the compiled
  launchers of past `vercel build` runs reported 29 phantom errors and broke
  the release gate for any commit.

## Acceptance criteria

- [x] Entry pages (all four languages) show the share row, published-only,
      with aria-labelled platform links and a working copy button
- [x] Footer row shares the homepage on every page; page rows on /index,
      /popularity, /about, /games and all five game pages
- [x] All share hrefs carry the canonical SITE_URL of the page being viewed
      (EN root, others `/{locale}`-prefixed), fully URL-encoded
- [x] Mobile: coarse-pointer + Web Share API → OS sheet button replaces the
      links; otherwise the links wrap cleanly at 390 px
- [x] Card images served from cache (ISR 6h), exposure table updated
- [x] tsc 0 · vitest 488 (18 new) · eslint 0 errors · e2e 345 (8 new)

## Implementation

- `src/lib/share.ts` — targets, URL/message builders, per-platform clipping.
- `src/components/share-row.tsx` — the row (client); `share-icons.tsx` — glyphs.
- `src/components/{word-page,index-page,popularity-page,about-page,games-page,game-page}.tsx`,
  `site-footer.tsx` — placement.
- `src/lib/i18n/{en,de,es,fr}.ts` — 10 share keys each.
- `src/app/globals.css` — mobile/coarse-pointer mode rules for `.share-row`.
- `src/app/{words,[locale]/words}/[slug]/opengraph-image.tsx` — `revalidate`.
- `src/components/skip-link.tsx` + `src/app/layout.tsx` — skip-link restore.
- `src/app/privacy/page.tsx`, `docs/RUNBOOK.md`, `eslint.config.mjs`.
- Tests: `tests/lib/share.test.ts` (18), `scripts/test.mjs` (+8 checks).

## Verification

- Gates in order: `tsc` clean → vitest **488/488** → eslint **0 errors**
  (27 pre-existing warnings in untouched files) → e2e **345/345** on a live
  dev server, including: EN entry row links, DE/ES/FR labels, footer row,
  skip-link text, privacy sentence, games hub + per-game URL.
- Harness audit (`audit.py ../ai-neologism`): **0 critical / 2 warn / 50 info**
  — both warns are the standing R22 token-rotation reminders, unchanged.
- Browser (headless Chromium + Playwright): **22/22** — clipboard write-back
  reads back the exact URL, "Copied!" state flips, German row says
  "Teilen / Link kopieren / Auf X teilen" and links to the German URL, game
  pages share their own path, footer row shares `/`, skip link reads
  "Skip to content". Screenshots eyeballed at 1280 px and 390 px.
- Live-platform probes (2026-12-19): X, WhatsApp, Bluesky, Threads, LinkedIn,
  Telegram, Reddit share URLs all answer; Facebook's sharer serves the login
  dialog to a logged-out visitor (verified in a real browser; the 400 seen
  from scripts is bot-blocking, not a broken link). `facebookexternalhit`
  fetches entry pages 200 with full OG tags; firewall has no rule touching
  link-preview crawlers (AI-bot deny does not match them).
- Post-deploy (2026-12-19, commits d3b77b5 + 80eb0b8): share rows live on
  production in all four languages + games; skip-link text live. Card cache
  fix needed a second commit — with only `revalidate` exported, the build
  marked both entry card routes **ƒ Dynamic** (the same unresolved-param rule
  as the game pages) and prod answered MISS on every fetch; after
  `generateStaticParams` (EN: empty, localized: UI_LOCALES) the routes build
  as ISR and prod serves **HIT** from the 2nd fetch on, including a cold
  slug. Word-page ISR (300s) unaffected.
