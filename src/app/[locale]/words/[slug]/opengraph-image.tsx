import { ImageResponse } from "next/og";
import { getWord } from "@/lib/words";
import { isLocale, UI_LOCALES } from "@/lib/i18n/core";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "AI Neologism entry";

// ISR 6h — see src/app/words/[slug]/opengraph-image.tsx for the rationale,
// including why generateStaticParams must enumerate the locale segment for
// revalidate to apply at all (without it the route built as ƒ Dynamic).
export const revalidate = 21600;

export function generateStaticParams() {
  return UI_LOCALES.map((locale) => ({ locale }));
}

// Localized dynamic share card: the headword and definition in the entry's
// own language (a German entry shares a German card).
export default async function OpengraphImage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const safe = isLocale(locale) ? locale : "en";
  const word = await getWord(slug, null, safe);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
          color: "#f8fafc",
        }}
      >
        <div style={{ display: "flex", fontSize: 26, color: "#94a3b8", letterSpacing: 2 }}>
          AI NEOLOGISM · {safe.toUpperCase()}
        </div>
        <div style={{ display: "flex", fontSize: 96, fontWeight: 700, marginTop: 20 }}>
          {word?.word ?? "AI Neologism"}
        </div>
        <div style={{ display: "flex", fontSize: 36, color: "#cbd5e1", marginTop: 24, maxWidth: 1000 }}>
          {(word?.definition ?? "Words for what we feel but can't name yet.").slice(0, 160)}
        </div>
        <div style={{ display: "flex", fontSize: 26, color: "#64748b", marginTop: "auto" }}>
          www.ai-neologism.com · search-verified · human-reviewed
        </div>
      </div>
    ),
    { ...size }
  );
}
