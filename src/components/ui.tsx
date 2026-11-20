import clsx from "clsx";
import Link from "next/link";
import type { ReactNode, ButtonHTMLAttributes, InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import type { Freshness } from "@/lib/freshness";
import { fmtPct } from "@/lib/format";

export function Card({ children, className, accent }: { children: ReactNode; className?: string; accent?: "lavender" | "rose" | "champagne" | "crit" | "warn" }) {
  return (
    <section
      className={clsx(
        "fade-in rounded-2xl border border-line bg-surface/80 p-5 shadow-[0_1px_0_rgba(255,255,255,0.03)_inset] backdrop-blur-sm",
        accent === "lavender" && "border-lavender/30",
        accent === "rose" && "border-rose/30",
        accent === "champagne" && "border-champagne/30",
        accent === "crit" && "border-crit/50",
        accent === "warn" && "border-warn/40",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function CardTitle({ children, right, sub }: { children: ReactNode; right?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h2 className="font-display text-lg tracking-tight text-ink">{children}</h2>
        {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </div>
  );
}

export function PageHeader({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="font-display text-3xl tracking-tight text-ink">{title}</h1>
        {sub && <p className="mt-1 max-w-2xl text-sm text-muted">{sub}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </header>
  );
}

const TONES = {
  neutral: "bg-surface-3 text-ink-soft border-line",
  lavender: "bg-lavender/10 text-lavender border-lavender/30",
  rose: "bg-rose/10 text-rose border-rose/30",
  champagne: "bg-champagne/10 text-champagne border-champagne/30",
  up: "bg-up/10 text-up border-up/30",
  down: "bg-down/10 text-down border-down/30",
  warn: "bg-warn/10 text-warn border-warn/30",
  crit: "bg-crit/15 text-crit border-crit/40",
  muted: "bg-transparent text-muted border-line",
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ children, tone = "neutral", className, title }: { children: ReactNode; tone?: Tone; className?: string; title?: string }) {
  return (
    <span title={title} className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4", TONES[tone], className)}>
      {children}
    </span>
  );
}

export function FreshnessBadge({ f, source }: { f: Freshness; source?: string | null }) {
  const tone: Tone = f.state === "live" ? "up" : f.state === "delayed" ? "champagne" : f.state === "last_close" || f.state === "historical" ? "neutral" : f.state === "stale" ? "warn" : "muted";
  return (
    <Badge tone={tone} title={`${f.detail}${source ? ` Source: ${source}.` : ""}`}>
      <span className={clsx("h-1.5 w-1.5 rounded-full", f.state === "live" ? "bg-up" : f.state === "stale" ? "bg-warn" : f.state === "delayed" ? "bg-champagne" : "bg-muted")} />
      {f.label}
    </Badge>
  );
}

export function Delta({ value, digits = 1, className, suffix }: { value: number | null | undefined; digits?: number; className?: string; suffix?: string }) {
  return <span className={clsx("tabular", value == null ? "text-muted" : value > 0 ? "text-up" : value < 0 ? "text-down" : "text-ink-soft", className)}>{fmtPct(value, digits)}{suffix}</span>;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" };
export function Button({ variant = "secondary", size = "md", className, ...p }: BtnProps) {
  return (
    <button
      {...p}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-xl border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-2 text-sm",
        variant === "primary" && "border-lavender/40 bg-lavender/90 text-[#16131f] hover:bg-lavender",
        variant === "secondary" && "border-line bg-surface-2 text-ink hover:bg-surface-3",
        variant === "ghost" && "border-transparent bg-transparent text-ink-soft hover:bg-surface-2",
        variant === "danger" && "border-down/40 bg-down/10 text-down hover:bg-down/20",
        className,
      )}
    />
  );
}

export function LinkButton({ href, children, variant = "secondary", size = "md", className }: { href: string; children: ReactNode; variant?: BtnProps["variant"]; size?: BtnProps["size"]; className?: string }) {
  return (
    <Link
      href={href}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-xl border font-medium transition-colors",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-2 text-sm",
        variant === "primary" ? "border-lavender/40 bg-lavender/90 text-[#16131f] hover:bg-lavender" : variant === "ghost" ? "border-transparent text-ink-soft hover:bg-surface-2" : "border-line bg-surface-2 text-ink hover:bg-surface-3",
        className,
      )}
    >
      {children}
    </Link>
  );
}

const field = "w-full rounded-xl border border-line bg-bg/60 px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-lavender/60 focus:outline-none focus:ring-2 focus:ring-lavender/20";
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={clsx(field, className)} />;
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={clsx(field, className)} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={clsx(field, className)} />;

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      <span className="mb-1 block text-xs font-medium text-ink-soft">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-faint">{hint}</span>}
    </label>
  );
}

export function Stat({ label, value, sub, className }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={clsx("min-w-0", className)}>
      <div className="text-[11px] uppercase tracking-wider text-faint">{label}</div>
      <div className="tabular mt-0.5 truncate text-base text-ink">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-bg/30 p-5 text-center">
      <div className="text-sm font-medium text-ink-soft">{title}</div>
      {children && <div className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted">{children}</div>}
      {action && <div className="mt-3 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "neutral", title, children }: { tone?: "neutral" | "warn" | "crit" | "lavender"; title?: string; children: ReactNode }) {
  return (
    <div
      className={clsx(
        "rounded-xl border px-4 py-3 text-sm",
        tone === "warn" && "border-warn/40 bg-warn/5 text-ink-soft",
        tone === "crit" && "border-crit/50 bg-crit/10 text-ink",
        tone === "lavender" && "border-lavender/30 bg-lavender/5 text-ink-soft",
        tone === "neutral" && "border-line bg-surface-2/60 text-ink-soft",
      )}
    >
      {title && <div className={clsx("mb-0.5 font-medium", tone === "crit" ? "text-crit" : tone === "warn" ? "text-warn" : "text-ink")}>{title}</div>}
      <div className="leading-relaxed">{children}</div>
    </div>
  );
}

export function Disclosure({ summary, children, className, defaultOpen }: { summary: ReactNode; children: ReactNode; className?: string; defaultOpen?: boolean }) {
  return (
    <details className={clsx("group", className)} open={defaultOpen}>
      <summary className="flex items-center gap-1.5 text-xs text-lavender hover:text-ink">
        <span className="chev inline-block transition-transform">›</span>
        {summary}
      </summary>
      <div className="mt-2 text-sm leading-relaxed text-ink-soft">{children}</div>
    </details>
  );
}

export function Table({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={clsx("overflow-x-auto", className)}>
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead>
          <tr className="border-b border-line text-[11px] uppercase tracking-wider text-faint">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-2 py-2 font-medium first:pl-0">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">{children}</tbody>
      </table>
    </div>
  );
}

export const Td = ({ children, className, colSpan }: { children?: ReactNode; className?: string; colSpan?: number }) => <td colSpan={colSpan} className={clsx("px-2 py-2 align-top first:pl-0", className)}>{children}</td>;

export const STATUS_TONE: Record<string, Tone> = {
  healthy: "up",
  watch: "champagne",
  concerning: "warn",
  critical: "crit",
  insufficient_data: "muted",
  low: "neutral",
  medium: "champagne",
  high: "rose",
  positive: "up",
  negative: "down",
  neutral: "neutral",
  confirmed: "up",
  reported: "neutral",
  alleged: "warn",
  speculative: "muted",
};

export function SourceLink({ href, children }: { href?: string | null; children: ReactNode }) {
  if (!href) return <span className="text-muted">{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-lavender underline decoration-lavender/30 underline-offset-2 hover:decoration-lavender">
      {children}
    </a>
  );
}
