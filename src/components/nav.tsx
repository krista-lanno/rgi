"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { IconChart, IconNews, IconOverview, IconRadar, IconSettings, IconSpark, IconStrategy } from "./icons";

export const NAV = [
  { href: "/", label: "Overview", icon: IconOverview, mobile: true },
  { href: "/newsroom", label: "Newsroom", icon: IconNews, mobile: true },
  { href: "/analyst", label: "AI Analyst", icon: IconSpark, mobile: true },
  { href: "/strategy", label: "My Strategy", icon: IconStrategy, mobile: true },
  { href: "/risk", label: "Risk Radar", icon: IconRadar, mobile: true },
  { href: "/fundamentals", label: "Company Fundamentals", icon: IconChart, mobile: false },
  { href: "/settings", label: "Settings", icon: IconSettings, mobile: false },
];

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

export function SideNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {NAV.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          aria-current={isActive(path, n.href) ? "page" : undefined}
          className={clsx(
            "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors",
            isActive(path, n.href) ? "bg-surface-2 text-ink shadow-[inset_2px_0_0_var(--color-lavender)]" : "text-muted hover:bg-surface-2/60 hover:text-ink",
          )}
        >
          <n.icon />
          {n.label}
        </Link>
      ))}
    </nav>
  );
}

export function BottomNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <div className="grid grid-cols-6">
        {NAV.filter((n) => n.mobile).map((n) => (
          <Link key={n.href} href={n.href} aria-current={isActive(path, n.href) ? "page" : undefined} className={clsx("flex flex-col items-center gap-0.5 py-2 text-[10px]", isActive(path, n.href) ? "text-lavender" : "text-muted")}>
            <n.icon />
            {n.label.replace("My ", "").replace("AI ", "")}
          </Link>
        ))}
        <details className="relative">
          <summary className={clsx("flex flex-col items-center gap-0.5 py-2 text-[10px]", ["/fundamentals", "/settings"].some((h) => path.startsWith(h)) ? "text-lavender" : "text-muted")}>
            <span className="text-lg leading-[18px]">⋯</span>More
          </summary>
          <div className="absolute bottom-14 right-2 w-52 rounded-xl border border-line bg-surface p-1 shadow-xl">
            {NAV.filter((n) => !n.mobile).map((n) => (
              <Link key={n.href} href={n.href} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink-soft hover:bg-surface-2">
                <n.icon />
                {n.label}
              </Link>
            ))}
          </div>
        </details>
      </div>
    </nav>
  );
}
