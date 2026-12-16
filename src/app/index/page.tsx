import { IndexPage } from "@/components/pages/index-page";
import { getDictionary } from "@/lib/i18n";
import { localizedAlternates } from "@/lib/i18n/meta";

// ISR (1 h): the alphabetical index is the most expensive public page and a
// scraper magnet (one response = a whole language edition), so it is rendered
// at most hourly and served from the edge in between. Publishes, edits and
// deletes mark it stale at once via revalidatePath("/", "layout").
export const revalidate = 3600;

export function generateMetadata() {
  const t = getDictionary("en");
  return { title: t.metaIndexTitle, alternates: localizedAlternates("en", "/index") };
}

export default function Page() {
  return <IndexPage locale="en" />;
}
