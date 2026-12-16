import { HomePage } from "@/components/pages/home-page";
import { localizedAlternates } from "@/lib/i18n/meta";

// ISR: the homepage's aggregate query scans the language's whole published
// partition — caching the rendered page at the edge is what keeps the Turso
// read bill flat under crawler traffic (1 h; it was 5 min, which re-rendered
// every locale up to 288 times a day per region). Publishes bust it via
// revalidatePath("/", "layout") from the admin/community review routes, so a
// newly approved word still appears at once; vote counts may lag by up to an hour.
export const revalidate = 3600;

// The English edition owns the root. Localized siblings live in /[locale]/.
export function generateMetadata() {
  return { alternates: localizedAlternates("en", "/") };
}

export default function Page() {
  return <HomePage locale="en" />;
}
