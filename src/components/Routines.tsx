import Link from "next/link";
import type { Routine, RoutinesTab, Verdict } from "@/lib/routines";

// Read-only on purpose: this tab audits jobs, it never pauses or edits one. Shib decides from what it shows.

function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
      <header className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-wide text-white/80 uppercase">{title}</h2>
        {right ? <div className="text-xs text-white/40">{right}</div> : null}
      </header>
      {children}
    </section>
  );
}

const VERDICT_STYLE: Record<Verdict, string> = {
  Failing: "bg-rose-500/20 text-rose-200 ring-rose-500/40",
  "Not delivering": "bg-orange-500/15 text-orange-200 ring-orange-500/30",
  Quiet: "bg-amber-500/15 text-amber-200 ring-amber-500/30",
  Idle: "bg-white/10 text-white/50 ring-white/15",
  OK: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
};

const VERDICT_RULE: Record<Verdict, string> = {
  Failing: "≥2 failed runs in 7d (incl. runs whose own output says FAILED), or the last run errored",
  "Not delivering": "ran, but a delivery attempt failed",
  Quiet: "every run in 7d said NO_REPLY / nothing — may not be needed",
  Idle: "disabled, or no runs in 7d",
  OK: "none of the above",
};

function when(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function tokens(n: number | null) {
  if (n === null) return "—";
  if (!n) return "0";
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

function Row({ r }: { r: Routine }) {
  const td = "px-2 py-2 align-top";
  return (
    <tr className="border-b border-white/5">
      <td className={`${td} w-[300px] min-w-[220px]`}>
        <div className="font-medium">{r.name}</div>
        <div className="text-[11px] text-white/35">
          {r.kind === "launchd" ? "launchd" : "openclaw cron"} · {r.target}
        </div>
        {r.description ? <div className="mt-0.5 line-clamp-2 text-[11px] text-white/30" title={r.description}>{r.description}</div> : null}
      </td>
      <td className={`${td} min-w-[150px] text-xs text-white/70`}>{r.schedule}</td>
      <td className={`${td} text-xs whitespace-nowrap text-white/70`}>{r.model}</td>
      <td className={`${td} text-xs whitespace-nowrap`}>
        <div>{when(r.lastRunAt)}</div>
        <div className="text-[11px] text-white/35">
          {r.lastStatus ?? "—"}
          {r.lastDelivery ? ` · ${r.lastDelivery}` : ""}
        </div>
      </td>
      <td className={`${td} text-right text-xs whitespace-nowrap tabular-nums`}>
        {r.runs7 === null ? (
          <span className="text-white/30">n/a</span>
        ) : (
          <>
            {r.runs7} / <span className={r.fails7 ? "text-rose-300" : "text-white/40"}>{r.fails7}</span>
          </>
        )}
      </td>
      <td className={`${td} text-right text-xs whitespace-nowrap tabular-nums`}>{tokens(r.tokens7)}</td>
      <td className={`${td} min-w-[260px] max-w-[420px] text-[11px] text-white/55`}>
        <div className="line-clamp-3" title={r.lastOutput ?? ""}>
          {r.lastOutput ?? "—"}
        </div>
      </td>
      <td className={`${td} min-w-[170px]`}>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ring-1 ${VERDICT_STYLE[r.verdict]}`}>
          {r.verdict}
        </span>
        <div className="mt-1 text-[11px] text-white/40">{r.why}</div>
      </td>
    </tr>
  );
}

function Table({ rows }: { rows: Routine[] }) {
  const th = "px-2 py-1.5 font-medium whitespace-nowrap";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-white/40">
          <tr className="border-b border-white/10">
            <th className={th}>Job</th>
            <th className={th}>Schedule</th>
            <th className={th}>Model</th>
            <th className={th}>Last run</th>
            <th className={`${th} text-right`}>7d runs / fails</th>
            <th className={`${th} text-right`}>7d tokens</th>
            <th className={th}>Last output</th>
            <th className={th}>Verdict</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Row key={`${r.kind}:${r.id}`} r={r} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Routines({ tab, generatedAt, source }: { tab: RoutinesTab | null; generatedAt: string | null; source: string }) {
  const header = (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Routines</h1>
        <p className="mt-1 text-sm text-white/40">
          Every scheduled job on the Mac — OpenClaw crons and com.bity.* launchd agents — with what it did in the last 7 days. Read-only:
          nothing here pauses or edits a job.
        </p>
        <p className="mt-0.5 text-xs text-white/30">
          {source === "local" ? "live from this Mac" : `snapshot collected ${when(generatedAt)} PT`} · tokens = usage.total_tokens incl.
          cache reads (no cost is logged) · launchd jobs have no per-run history, so 7d columns are n/a and the last run is the log&apos;s
          mtime
        </p>
      </div>
      <Link href="/" className="rounded-lg border border-white/15 px-3 py-2 text-sm hover:bg-white/5">
        ← Mission Control
      </Link>
    </div>
  );

  if (!tab) {
    return (
      <main className="mx-auto max-w-[1500px] p-6">
        {header}
        <Card title="No data">
          <p className="text-sm text-white/50">The snapshot has no routines yet — it arrives with the next 5-minute push from the Mac.</p>
        </Card>
      </main>
    );
  }

  const active = tab.routines.filter((r) => r.enabled);
  const disabled = tab.routines.filter((r) => !r.enabled);
  const verdicts = Object.keys(VERDICT_STYLE) as Verdict[];

  return (
    <main className="mx-auto max-w-[1600px] p-3 sm:p-6">
      {header}
      <div className="space-y-4">
        {tab.error ? (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">Partial data: {tab.error}</div>
        ) : null}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {verdicts.map((v) => (
            <div key={v} className="rounded-xl border border-white/10 bg-white/[0.02] p-3" title={VERDICT_RULE[v]}>
              <div className="text-2xl font-semibold tabular-nums">{tab.counts[v] ?? 0}</div>
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${VERDICT_STYLE[v]}`}>{v}</span>
              <div className="mt-1 text-[11px] text-white/35">{VERDICT_RULE[v]}</div>
            </div>
          ))}
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <div className="text-2xl font-semibold tabular-nums">{tokens(tab.tokens7)}</div>
            <div className="text-xs text-white/50">tokens, 7d, all crons</div>
            <div className="mt-1 text-[11px] text-white/35">
              {active.length} active · {disabled.length} disabled
            </div>
          </div>
        </div>

        <Card title={`Active jobs (${active.length})`} right="problems first, then by 7d tokens">
          <Table rows={active} />
        </Card>

        <Card title={`Disabled jobs (${disabled.length})`} right="kept for the record; they do not run">
          <details>
            <summary className="cursor-pointer text-xs text-white/50">show {disabled.length} disabled jobs</summary>
            <div className="mt-3">
              <Table rows={disabled} />
            </div>
          </details>
        </Card>
      </div>
    </main>
  );
}
