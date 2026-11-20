"use client";

import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, ReferenceLine, CartesianGrid, LineChart, Line, BarChart, Bar, Legend, ComposedChart } from "recharts";

const C = { lav: "#b8a6f0", rose: "#e6a5b6", champ: "#e8d1a4", silver: "#c6c9d6", grid: "#22253a", muted: "#8f91a8", up: "#8fd1b4", down: "#ef8e8e" };
const RANGES = ["1D", "1W", "1M", "3M", "6M", "1Y", "5Y", "MAX"] as const;

const tooltipStyle = { contentStyle: { background: "#15171f", border: "1px solid #2a2e3f", borderRadius: 12, fontSize: 12, color: "#ecebf3" }, labelStyle: { color: "#8f91a8" } };

function fmtTick(t: number, interval: string) {
  const d = new Date(t);
  if (interval === "5min") return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" });
  return d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
}

type Point = { t: number; c: number };
type Level = { price: number; label: string };

export function PriceChart({ levels = [], showMA = false, height = 300 }: { levels?: Level[]; showMA?: boolean; height?: number }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>("1Y");
  const [mode, setMode] = useState<"price" | "change" | "drawdown">("price");
  const [data, setData] = useState<{ points: Point[]; interval: string; source: string | null; retrievedAt: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/market/chart?symbol=NVDA&range=${showMA && range !== "5Y" && range !== "MAX" ? "5Y" : range}`)
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        if (j.error) setError(j.error);
        else {
          setError(null);
          setData(j);
        }
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [range, showMA]);

  const series = useMemo(() => {
    if (!data?.points.length) return [];
    let pts = data.points;
    // MA needs history before the visible window; compute on the full set, then slice
    const ma = (w: number) => pts.map((_, i) => (i >= w - 1 ? pts.slice(i - w + 1, i + 1).reduce((a, p) => a + p.c, 0) / w : null));
    const ma50 = showMA ? ma(50) : [];
    const ma200 = showMA ? ma(200) : [];
    let rows = pts.map((p, i) => ({ t: p.t, c: p.c, ma50: ma50[i] ?? null, ma200: ma200[i] ?? null }));
    if (showMA && range !== "5Y" && range !== "MAX") {
      const days: Record<string, number> = { "1D": 1, "1W": 7, "1M": 31, "3M": 92, "6M": 183, "1Y": 366 };
      const cutoff = Date.now() - (days[range] ?? 366) * 86_400_000;
      rows = rows.filter((r) => r.t >= cutoff);
    }
    const base = rows[0]?.c ?? 1;
    let max = -Infinity;
    return rows.map((r) => {
      max = Math.max(max, r.c);
      return { ...r, change: (r.c / base - 1) * 100, drawdown: -((1 - r.c / max) * 100) };
    });
  }, [data, showMA, range]);

  const first = series[0]?.c;
  const last = series[series.length - 1]?.c;
  const up = first != null && last != null ? last >= first : true;
  const key = mode === "price" ? "c" : mode;
  const color = mode === "drawdown" ? C.rose : up ? C.lav : C.rose;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Chart period">
          {RANGES.map((r) => (
            <button key={r} onClick={() => setRange(r)} aria-pressed={range === r} className={clsx("rounded-lg px-2 py-1 text-xs", range === r ? "bg-surface-3 text-ink" : "text-muted hover:text-ink")}>
              {r}
            </button>
          ))}
        </div>
        <div className="flex gap-1" role="group" aria-label="Chart mode">
          {(["price", "change", "drawdown"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m} className={clsx("rounded-lg px-2 py-1 text-xs capitalize", mode === m ? "bg-lavender/15 text-lavender" : "text-muted hover:text-ink")}>
              {m === "change" ? "% change" : m}
            </button>
          ))}
        </div>
      </div>
      <div style={{ height }} className="relative">
        {loading && !series.length ? (
          <div className="h-full animate-pulse rounded-xl bg-surface-2/50" />
        ) : error ? (
          <div className="flex h-full items-center justify-center text-sm text-down">Could not load chart: {error}</div>
        ) : !series.length ? (
          <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-line text-center text-sm text-muted">
            No price history for this period yet.
            <span className="mt-1 text-xs text-faint">Add a Twelve Data key and refresh, or import a CSV in Settings.{range === "1D" ? " Intraday data is only kept for the latest session." : ""}</span>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={series} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="pc" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={C.grid} vertical={false} />
              <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} scale="time" tickFormatter={(t) => fmtTick(t, data?.interval ?? "1day")} stroke={C.muted} fontSize={11} tickLine={false} axisLine={false} minTickGap={40} />
              <YAxis domain={["auto", "auto"]} stroke={C.muted} fontSize={11} tickLine={false} axisLine={false} width={52} tickFormatter={(v) => (mode === "price" ? `$${Number(v).toFixed(0)}` : `${Number(v).toFixed(0)}%`)} />
              <Tooltip {...tooltipStyle} labelFormatter={(t) => new Date(Number(t)).toLocaleString("en-GB", { timeZone: "Europe/Tallinn", dateStyle: "medium", timeStyle: data?.interval === "5min" ? "short" : undefined })} formatter={(v, name) => [mode === "price" || name !== key ? `$${Number(v).toFixed(2)}` : `${Number(v).toFixed(2)}%`, name === "c" ? "Close" : name === "ma50" ? "50-day MA" : name === "ma200" ? "200-day MA" : mode === "change" ? "Change" : "Below high"]} />
              <Area type="monotone" dataKey={key} stroke={color} strokeWidth={1.6} fill="url(#pc)" dot={false} isAnimationActive={false} />
              {showMA && mode === "price" && <Line type="monotone" dataKey="ma50" stroke={C.champ} dot={false} strokeWidth={1.2} isAnimationActive={false} />}
              {showMA && mode === "price" && <Line type="monotone" dataKey="ma200" stroke={C.silver} dot={false} strokeWidth={1.2} strokeDasharray="4 3" isAnimationActive={false} />}
              {mode === "price" && levels.map((l) => <ReferenceLine key={l.label} y={l.price} stroke={C.champ} strokeDasharray="3 4" strokeOpacity={0.6} label={{ value: l.label, fill: C.champ, fontSize: 10, position: "insideTopRight" }} />)}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
      {data?.source && (
        <p className="mt-2 text-[11px] text-faint">
          {data.interval === "5min" ? "Intraday 5-min bars (US Eastern time)" : data.interval === "1week" ? "Weekly closes" : "Daily closes"} · source: {data.source} · split-adjusted · historical data, not real-time
          {showMA && " · MA = moving average (technical indicator, not a prediction)"}
        </p>
      )}
    </div>
  );
}

export function DrawdownChart({ points }: { points: { t: number; dd: number }[] }) {
  if (!points.length) return <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-line text-sm text-muted">No price history yet.</div>;
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={C.grid} vertical={false} />
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(t) => new Date(t).getFullYear().toString()} stroke={C.muted} fontSize={11} tickLine={false} axisLine={false} minTickGap={30} />
          <YAxis stroke={C.muted} fontSize={11} tickLine={false} axisLine={false} width={44} tickFormatter={(v) => `${v}%`} domain={[-100, 0]} />
          <Tooltip {...tooltipStyle} labelFormatter={(t) => new Date(Number(t)).toLocaleDateString("en-GB", { dateStyle: "medium" })} formatter={(v) => [`${Number(v).toFixed(1)}%`, "Below previous high"]} />
          <ReferenceLine y={-30} stroke={C.champ} strokeDasharray="3 4" strokeOpacity={0.5} />
          <Area type="monotone" dataKey="dd" stroke={C.rose} fill={C.rose} fillOpacity={0.15} strokeWidth={1.2} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function QuarterBars({ data, bars, lines = [], height = 240, unit = "$B" }: { data: Record<string, number | string | null>[]; bars: { key: string; label: string; color?: string }[]; lines?: { key: string; label: string; color?: string }[]; height?: number; unit?: string }) {
  if (!data.length) return <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-line text-sm text-muted">No data yet.</div>;
  const colors = [C.lav, C.rose, C.champ, C.silver];
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={C.grid} vertical={false} />
          <XAxis dataKey="label" stroke={C.muted} fontSize={10} tickLine={false} axisLine={false} />
          <YAxis yAxisId="l" stroke={C.muted} fontSize={11} tickLine={false} axisLine={false} width={44} tickFormatter={(v) => (unit === "%" ? `${v}%` : `${v}`)} />
          {lines.length > 0 && <YAxis yAxisId="r" orientation="right" stroke={C.muted} fontSize={11} tickLine={false} axisLine={false} width={40} tickFormatter={(v) => `${v}%`} />}
          <Tooltip {...tooltipStyle} formatter={(v, n) => [v == null ? "—" : `${Number(v).toFixed(1)}${lines.some((l) => l.label === n) || unit === "%" ? "%" : ` ${unit}`}`, n]} />
          <Legend wrapperStyle={{ fontSize: 11, color: C.muted }} />
          {bars.map((b, i) => (
            <Bar key={b.key} yAxisId="l" dataKey={b.key} name={b.label} fill={b.color ?? colors[i]} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          ))}
          {lines.map((l, i) => (
            <Line key={l.key} yAxisId="r" type="monotone" dataKey={l.key} name={l.label} stroke={l.color ?? colors[(i + 2) % 4]} strokeWidth={1.6} dot={{ r: 2 }} isAnimationActive={false} connectNulls />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SimpleLine({ data, lines, height = 220, unit = "", refY }: { data: Record<string, number | string | null>[]; lines: { key: string; label: string; color?: string; dashed?: boolean }[]; height?: number; unit?: "" | "%"; refY?: number }) {
  const yFmt = (v: number) => `${v.toFixed(unit === "%" ? 0 : 1)}${unit}`;
  if (!data.length) return <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-line text-sm text-muted">No data yet.</div>;
  const colors = [C.lav, C.rose, C.champ, C.silver];
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={C.grid} vertical={false} />
          <XAxis dataKey="label" stroke={C.muted} fontSize={10} tickLine={false} axisLine={false} minTickGap={20} />
          <YAxis stroke={C.muted} fontSize={11} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => yFmt(Number(v))} domain={["auto", "auto"]} />
          <Tooltip {...tooltipStyle} formatter={(v, n) => [v == null ? "—" : yFmt(Number(v)), n]} />
          <Legend wrapperStyle={{ fontSize: 11, color: C.muted }} />
          {refY != null && <ReferenceLine y={refY} stroke={C.muted} strokeDasharray="3 3" />}
          {lines.map((l, i) => (
            <Line key={l.key} type="monotone" dataKey={l.key} name={l.label} stroke={l.color ?? colors[i % 4]} strokeWidth={1.6} strokeDasharray={l.dashed ? "4 3" : undefined} dot={false} isAnimationActive={false} connectNulls />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MiniBars({ data, height = 160 }: { data: { label: string; value: number }[]; height?: number }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis type="category" dataKey="label" stroke={C.muted} fontSize={11} tickLine={false} axisLine={false} width={110} />
          <Tooltip {...tooltipStyle} formatter={(v) => [`${Number(v).toFixed(1)}%`, "Decline"]} />
          <Bar dataKey="value" fill={C.rose} radius={[0, 4, 4, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
