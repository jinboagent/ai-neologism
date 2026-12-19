"use client";

import { usePathname } from "next/navigation";
import { detectLocale } from "@/lib/i18n/core";
import { getDictionary } from "@/lib/i18n";

/**
 * Skip link at the top of every page. The text went missing in e7d739b
 * (2026-11-10) — an empty anchor is invisible to keyboard users, so this
 * restores it. Chrome is localized from the pathname client-side, the same
 * way the header and footer are (the root layout itself stays locale-blind).
 */
export function SkipLink() {
  const t = getDictionary(detectLocale(usePathname() ?? "/"));
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-card focus:px-3 focus:py-2 focus:rounded focus:border focus:border-border"
    >
      {t.skipToContent}
    </a>
  );
}
