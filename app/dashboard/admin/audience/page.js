"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";

const PERIODS = [7, 30, 90];

function formatNumber(value) {
  return new Intl.NumberFormat().format(value || 0);
}

function formatPercent(value) {
  return value == null ? "—" : `${(value * 100).toFixed(2)}%`;
}

function Metric({ label, value, detail }) {
  return (
    <section className="min-w-0 border-l-2 border-primary/70 pl-3 py-1">
      <p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </section>
  );
}

export default function AudienceDashboardPage() {
  const { data: session, status } = useSession();
  const [days, setDays] = useState(30);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const isAdmin = status === "authenticated" && session?.user?.role === "admin";

  useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");

    fetch(`/api/admin/audience?days=${days}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load audience report");
        setReport(data);
      })
      .catch((fetchError) => {
        if (fetchError.name !== "AbortError") setError(fetchError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [days, isAdmin]);

  if (status === "loading") {
    return <main className="mx-auto max-w-6xl p-6 text-sm text-muted-foreground">Loading session…</main>;
  }
  if (!isAdmin) {
    return <main className="mx-auto max-w-6xl p-6 text-sm text-destructive">Access denied. Admin only.</main>;
  }

  const totals = report?.totals;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="text-xs font-semibold uppercase text-primary">Admin / Audience</p>
          <h1 className="mt-1 text-2xl font-bold text-foreground">Audience baseline</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            First-party activity, qualified post exposures, and creator participation.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Period</span>
          <select
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            className="rounded-md border border-border bg-background px-2.5 py-2"
          >
            {PERIODS.map((period) => <option key={period} value={period}>{period} days</option>)}
          </select>
        </label>
      </header>

      {error && <p role="alert" className="border-l-2 border-destructive pl-3 text-sm text-destructive">{error}</p>}
      {loading && <p className="text-sm text-muted-foreground">Loading report…</p>}

      {totals && (
        <>
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 border-b border-border pb-6 sm:grid-cols-3 lg:grid-cols-4">
            <Metric label="Returning users" value={formatNumber(totals.returningUsers)} detail={`${formatNumber(totals.activeUsers)} signed-in active`} />
            <Metric label="All page views" value={formatNumber(totals.pageViews)} detail="Feed, hubs, and other public pages" />
            <Metric label="Feed views" value={formatNumber(totals.feedViews)} detail="First-party page views" />
            <Metric label="Hub views" value={formatNumber(totals.hubViews)} detail="Topic and tag hubs" />
            <Metric label="Poll vote rate" value={formatPercent(totals.pollVoteRate)} detail={`${formatNumber(totals.pollVotes)} votes / ${formatNumber(totals.pollImpressions)} exposures`} />
            <Metric label="Wheel spins" value={formatNumber(totals.wheelSpins)} detail="Tracked spin actions" />
            <Metric label="Repeat creators" value={formatNumber(totals.repeatCreators)} detail={`of ${formatNumber(totals.creators)} active creators`} />
          </div>

          {!report.activeUserTrackingConfigured && (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              Returning-user counts need AUDIENCE_HASH_SECRET or NEXTAUTH_SECRET configured.
            </p>
          )}

          <section aria-labelledby="daily-breakdown-title">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="daily-breakdown-title" className="text-lg font-semibold">Daily breakdown</h2>
              <p className="text-xs text-muted-foreground">Tracking starts at deployment; earlier activity is not reconstructed.</p>
            </div>
            <div className="overflow-x-auto border-y border-border">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-4 font-semibold">Day (UTC)</th>
                    <th className="py-2 px-3 text-right font-semibold">Feed</th>
                    <th className="py-2 px-3 text-right font-semibold">Hubs</th>
                    <th className="py-2 px-3 text-right font-semibold">Other</th>
                    <th className="py-2 px-3 text-right font-semibold">Poll views</th>
                    <th className="py-2 px-3 text-right font-semibold">Poll votes</th>
                    <th className="py-2 pl-3 text-right font-semibold">Spins</th>
                  </tr>
                </thead>
                <tbody>
                  {[...(report.series || [])].reverse().map((row) => (
                    <tr key={row.day} className="border-t border-border/70">
                      <td className="py-2 pr-4 font-medium">{row.day}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatNumber(row.feedViews)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatNumber(row.hubViews)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatNumber(row.otherViews)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatNumber(row.pollImpressions)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatNumber(row.pollVotes)}</td>
                      <td className="py-2 pl-3 text-right tabular-nums">{formatNumber(row.wheelSpins)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="flex flex-wrap gap-4">
            <Link href="/dashboard/admin/post-generator" className="inline-flex text-sm font-semibold text-primary hover:underline">
              Open post generator
            </Link>
            <Link href="/dashboard/admin/communities" className="inline-flex text-sm font-semibold text-primary hover:underline">
              Manage communities
            </Link>
          </div>
        </>
      )}
    </main>
  );
}