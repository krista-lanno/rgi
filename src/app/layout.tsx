import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { SideNav, BottomNav } from "@/components/nav";
import { IconBell } from "@/components/icons";
import { ActionButton } from "@/components/action-form";
import { refreshDue } from "./actions";
import { notificationCounts } from "@/lib/services/notifications";

export const metadata: Metadata = {
  title: { default: "Rich Girl Prediction Dashboard", template: "%s · Rich Girl Prediction Dashboard" },
  description: "Personal NVIDIA investment intelligence: news, fundamentals, risk and a staged strategy. Decision support, not financial advice.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0d0e13", width: "device-width", initialScale: 1 };

export const dynamic = "force-dynamic";
// Data refreshes triggered from the UI can take a few minutes (SEC files, throttled APIs, AI retries).
export const maxDuration = 300;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  let unread = 0;
  try {
    unread = await notificationCounts();
  } catch {
    /* database errors are surfaced by the page's error boundary */
  }
  return (
    <html lang="en">
      <body className="min-h-screen">
        <div className="mx-auto flex max-w-[1440px]">
          <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line-soft px-4 py-6 lg:flex">
            <Link href="/" className="mb-8 block px-3">
              <div className="font-display text-xl leading-tight text-ink">
                Rich Girl
                <span className="block text-lavender">Prediction Dashboard</span>
              </div>
              <div className="mt-1 text-[11px] uppercase tracking-[0.18em] text-faint">NVDA intelligence</div>
            </Link>
            <SideNav />
            <p className="mt-auto px-3 text-[11px] leading-relaxed text-faint">
              Don&apos;t chase the hype. Don&apos;t panic at the dip. Understand what changed, check the fundamentals, follow the plan.
              <span className="mt-2 block">Decision support only. Not financial advice. No trades are ever executed.</span>
            </p>
          </aside>
          <div className="min-w-0 flex-1">
            <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line-soft bg-bg/85 px-4 py-3 backdrop-blur lg:px-8">
              <Link href="/" className="font-display text-base text-ink lg:hidden">
                Rich Girl <span className="text-lavender">Dashboard</span>
              </Link>
              <div className="hidden text-xs text-faint lg:block">Times shown in Europe/Tallinn · prices in USD unless noted</div>
              <div className="flex items-center gap-2">
                <ActionButton action={refreshDue} pendingLabel="Refreshing…">Refresh data</ActionButton>
                <Link href="/notifications" className="relative rounded-xl border border-line bg-surface-2 p-2 text-ink-soft hover:text-ink" aria-label={`Notifications (${unread} unread)`}>
                  <IconBell />
                  {unread > 0 && <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-rose px-1 text-center text-[10px] font-semibold leading-4 text-[#1a1016]">{unread > 99 ? "99+" : unread}</span>}
                </Link>
              </div>
            </div>
            <main className="px-4 pb-28 pt-6 lg:px-8 lg:pb-12">{children}</main>
          </div>
        </div>
        <BottomNav />
      </body>
    </html>
  );
}
