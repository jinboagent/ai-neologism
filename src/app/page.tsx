import { HomePage } from "@/components/pages/home-page";
import { localizedAlternates } from "@/lib/i18n/meta";

// ISR: the homepage's aggregate query scans the language's whole published
// partition — caching the rendered page at the edge is what keeps the Turso
// read bill flat under crawler traffic (30 min). Publishes bust it via
// revalidatePath("/", "layout") from the admin/community review routes, so a
// newly approved word still appears at once; vote counts may lag by up to half
// an hour. 1800 (not 3600) also bumps the cache generation: the shared ISR
// cache carried a poisoned "/" entry (the /index page's output) across
// deployments after the 2026-12-16 build-cache incident, and a manifest change
// is what retires it.
export const revalidate = 1800;

// The English edition owns the root. Localized siblings live in /[locale]/.
export function generateMetadata() {
  return { alternates: localizedAlternates("en", "/") };
}

export default function Page() {
  return <HomePage locale="en" />;
}
