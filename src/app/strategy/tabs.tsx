"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

export function StrategyTabs() {
  const path = usePathname();
  const tabs = [
    { href: "/strategy", label: "Plan & tracker" },
    { href: "/strategy/scenarios", label: "Scenario simulator" },
  ];
  return (
    <div className="flex rounded-xl border border-line bg-surface-2 p-0.5">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={path === t.href ? "page" : undefined} className={clsx("rounded-lg px-3 py-1.5 text-xs", path === t.href ? "bg-surface-3 text-ink" : "text-muted hover:text-ink")}>
          {t.label}
        </Link>
      ))}
    </div>
  );
}
