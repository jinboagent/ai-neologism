import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Crawler policy (owner decision 2026-12-16): search engines stay welcome; AI
// crawlers are disallowed so the dictionary is not taken into training sets.
// robots only binds well-behaved crawlers — the verified-bot edge rules cover
// the rest, and datacenter ASNs are denied in the project firewall.
const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "CCBot",
  "Google-Extended",
  "meta-externalagent",
  "meta-webindexer",
  "Bytespider",
  "Amazonbot",
  "Applebot-Extended",
  "PerplexityBot",
  "cohere-ai",
  "Diffbot",
  "omgili",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // Search engines and everyone else: the site stays indexable.
      {
        userAgent: "*",
        allow: "/",
        // Gated, personalized or non-content routes: nothing here for a
        // crawler to index, and /search query combinations are a crawl trap.
        disallow: ["/admin", "/api/", "/my-words", "/review", "/search"],
      },
      // AI training crawlers: nothing at all.
      { userAgent: AI_CRAWLERS, disallow: "/" },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
