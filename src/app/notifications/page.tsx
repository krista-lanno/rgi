import Link from "next/link";
import { Card, PageHeader, Badge, EmptyState, Button, STATUS_TONE } from "@/components/ui";
import { listNotifications } from "@/lib/services/notifications";
import { fmtDateTime, humanize } from "@/lib/format";
import { markNotificationsRead } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const items = await listNotifications(100);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Notifications"
        sub="Earnings, guidance, major customer or regulatory developments, thesis changes, your price thresholds and planned stages. Minor daily moves are never notified."
        right={
          <form action={markNotificationsRead}>
            <Button type="submit" size="sm">Mark all read</Button>
          </form>
        }
      />
      {items.length ? (
        <div className="space-y-2">
          {items.map((n) => (
            <Card key={n.id} className={n.readAt ? "opacity-70" : ""}>
              <div className="flex flex-wrap items-center gap-2">
                {!n.readAt && <span className="h-2 w-2 rounded-full bg-rose" aria-label="Unread" />}
                <Badge tone={STATUS_TONE[n.importance]}>{humanize(n.importance)}</Badge>
                <Badge tone="muted">{humanize(n.type)}</Badge>
                <span className="text-xs text-faint">{fmtDateTime(n.createdAt)}</span>
                {n.emailedAt && <span className="text-[11px] text-faint">· e-mailed</span>}
              </div>
              <div className="mt-2 text-ink">{n.link ? <Link href={n.link} className="hover:text-lavender">{n.title}</Link> : n.title}</div>
              {n.body && <p className="mt-1 text-sm text-muted">{n.body}</p>}
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState title="No notifications yet">They appear here when the scheduler detects something worth your attention.</EmptyState>
      )}
    </div>
  );
}
