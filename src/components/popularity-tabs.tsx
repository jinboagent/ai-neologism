"use client";
import { Children, useState } from "react";

/** Tab switcher for /popularity. The server renders all four lens tables and
 * passes them as children; this component just shows the active one. */
export function PopularityTabs({
  tabs,
  children,
}: {
  tabs: { key: string; label: string; blurb: string }[];
  children: React.ReactNode;
}) {
  const [active, setActive] = useState(0);
  const sections = Children.toArray(children);
  return (
    <div>
      <nav aria-label="Popularity" className="mt-4 flex flex-wrap gap-1.5">
        {tabs.map((t, i) => (
          <button
            key={t.key}
            type="button"
            aria-current={i === active ? "page" : undefined}
            onClick={() => setActive(i)}
            className={`min-h-9 rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors ${
              i === active
                ? "border-primary bg-primary text-white"
                : "border-border bg-card text-muted-foreground hover:border-primary hover:text-primary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <p className="mt-3 text-sm text-muted-foreground">{tabs[active].blurb}</p>
      {sections[active]}
    </div>
  );
}
