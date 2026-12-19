"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getDictionary } from "@/lib/i18n";
import { SHARE_TARGETS, shareLinks, shareMessage, shareUrl, type ShareContent, type ShareTargetId } from "@/lib/share";
import { IconCheck } from "./icons";
import { IconLink, IconShare, TARGET_ICONS } from "./share-icons";

type ShareMode = "pending" | "native" | "links";

const COARSE = "(pointer: coarse)";

function subscribeCoarse(callback: () => void) {
  window.matchMedia(COARSE).addEventListener("change", callback);
  return () => window.matchMedia(COARSE).removeEventListener("change", callback);
}

function readShareMode(): ShareMode {
  // "native" only where the OS share sheet actually exists (coarse pointer +
  // Web Share API): every installed app is one tap away there, so the
  // per-platform links add nothing. Everything else keeps the links.
  return window.matchMedia(COARSE).matches && typeof navigator.share === "function" ? "native" : "links";
}

/**
 * Share row: copy link, one link per platform, and — on phones — the OS share
 * sheet. Plain links only, so no third-party widget script ever loads (see
 * src/lib/share.ts). A client component because of its two buttons; the
 * platform links are in the server-rendered HTML either way.
 *
 * The mode is an external "store" via useSyncExternalStore: the server render
 * (serverSnapshot) keeps "pending" — the per-platform links, hidden on coarse
 * pointers by the .share-row rules in globals.css until hydration decides —
 * and the client snapshot lands without an effect-driven re-render.
 */
export function ShareRow({ locale, path, title, text, label, className = "" }: Props) {
  const t = getDictionary(locale);
  const url = shareUrl({ locale, path });
  const links = shareLinks({ locale, path, title, text });
  const message = shareMessage({ locale, path, title, text });
  const mode = useSyncExternalStore(subscribeCoarse, readShareMode, (): ShareMode => "pending");
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopy("done");
      resetTimer.current = setTimeout(() => setCopy("idle"), 2500);
    } catch {
      // No Clipboard API (old browser, insecure page) or permission refused:
      // show the address selected instead, so Ctrl+C still works.
      setCopy("failed");
    }
  }

  function openSheet() {
    // Rejects when the visitor just dismisses the sheet — nothing to report.
    navigator.share({ title, text: message, url }).catch(() => {
      /* dismissed */
    });
  }

  const targetLabel = (id: ShareTargetId, platform: string) => (id === "email" ? t.shareEmail : t.shareOn(platform));
  const announcement = copy === "done" ? t.shareCopied : copy === "failed" ? t.shareCopyFailed : "";

  return (
    <div data-mode={mode} className={`share-row flex flex-wrap items-center gap-x-3 gap-y-2 ${className}`}>
      <span className="share-lead text-sm text-muted-foreground">{label}</span>
      <ul className="flex flex-wrap items-center gap-1">
        {mode === "native" && (
          <li className="share-native">
            <button
              type="button"
              onClick={openSheet}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary-deep transition-colors cursor-pointer"
            >
              <IconShare className="h-4 w-4" />
              {t.shareNative}
            </button>
          </li>
        )}
        <li>
          <button
            type="button"
            onClick={copyLink}
            aria-label={t.shareCopy}
            className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium transition-colors cursor-pointer ${
              copy === "done" ? "border-good text-good" : "text-muted-foreground hover:border-primary hover:text-primary"
            }`}
          >
            {copy === "done" ? <IconCheck /> : <IconLink />}
            {/* Visual only — the result is announced once, by the status line below. */}
            <span aria-hidden="true">{copy === "done" ? t.shareCopied : t.shareCopy}</span>
          </button>
        </li>
        {SHARE_TARGETS.map(({ id, name: platform }) => {
          const Icon = TARGET_ICONS[id];
          const name = targetLabel(id, platform);
          return (
            <li key={id} className="share-target">
              <a
                href={links[id]}
                // A mailto opened in a new tab leaves an empty tab behind in some browsers.
                target={id === "email" ? undefined : "_blank"}
                rel="noopener noreferrer"
                aria-label={name}
                title={name}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:border-primary hover:text-primary"
              >
                <Icon />
              </a>
            </li>
          );
        })}
      </ul>
      {copy === "failed" && (
        <label className="flex w-full flex-wrap items-center gap-2 text-sm text-warn">
          <span>{t.shareCopyFailed}</span>
          <input
            autoFocus
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className="min-h-11 w-full rounded-lg border border-border bg-card px-3 font-mono text-xs text-foreground"
          />
        </label>
      )}
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}

type Props = ShareContent & {
  /** Visible lead — "Share", "Share this page", "Share this site". */
  label: string;
  className?: string;
};
