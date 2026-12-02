"use client";

import { useState } from "react";
import { useNow } from "./RenderNow";
import type { ClientSite, Measured, NewlyUpSites, SiteGroup } from "@/lib/newlyupSites";

// Client sites panel (Shib 2026-12-02): human visits + stored inquiries per client site, then the inquiries themselves.
// Read-only. "—" = never measured; a small "since <date>" = the window reaches back before measuring began.

const GROUP: Record<SiteGroup, { label: string; style: string }> = {
  paying: { label: "client", style: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30" },
  free: { label: "kept free", style: "bg-teal-500/15 text-teal-300 ring-teal-500/30" },
  preview: { label: "preview", style: "bg-violet-500/15 text-violet-300 ring-violet-500/30" },
};
const SEND: Record<string, string> = {
  sent: "emailed",
  failed: "email FAILED",
  none: "no owner email",
  pending: "sending",
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric" });
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function ago(iso: string | null, now: number) {
  if (!iso) return "—";
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60e3));
  if (m < 60) return `${m}m ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}

function Num({ m }: { m: Measured }) {
  if (m.value == null) return <span className="text-white/30" title="not measured">—</span>;
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className={m.value ? "text-white/90" : "text-white/35"}>{m.value}</span>
      {m.since ? <span className="text-[9px] whitespace-nowrap text-white/35">since {day(m.since)}</span> : null}
    </span>
  );
}

function Row({ s, now }: { s: ClientSite; now: number }) {
  return (
    <tr className="border-t border-white/5 align-top">
      <td className="py-1.5 pr-2">
        <div className="flex items-baseline gap-2">
          <a className="min-w-0 truncate underline decoration-white/20 hover:decoration-white" href={s.url} target="_blank" rel="noreferrer">
            {s.name}
          </a>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-white/40">
          <span className={`rounded px-1 py-px text-[9px] font-semibold uppercase ring-1 ${GROUP[s.group].style}`}>{GROUP[s.group].label}</span>
          <span className="truncate">{s.status}</span>
        </div>
      </td>
      <td className="px-1 py-1.5 text-right tabular-nums"><Num m={s.visits7} /></td>
      <td className="px-1 py-1.5 text-right tabular-nums"><Num m={s.visits30} /></td>
      <td className="px-1 py-1.5 text-right tabular-nums max-sm:hidden"><Num m={s.leads7} /></td>
      <td className="px-1 py-1.5 text-right tabular-nums"><Num m={s.leads30} /></td>
      <td className="px-1 py-1.5 text-right tabular-nums max-sm:hidden"><Num m={s.leadsAll} /></td>
      <td className="py-1.5 pl-2 text-right text-xs whitespace-nowrap text-white/60" title={s.lastLeadAt ? when(s.lastLeadAt) : undefined}>
        {ago(s.lastLeadAt, now)}
      </td>
    </tr>
  );
}

const PREVIEW_ROWS = 10;

export default function NewlyUpSitesPanel({ sites }: { sites?: NewlyUpSites | null }) {
  const now = useNow();
  const [allPreviews, setAllPreviews] = useState(false);
  if (sites === undefined) return null; // snapshot predates the panel
  const list = sites?.sites ?? [];
  const clients = list.filter((s) => s.group !== "preview");
  const previews = list.filter((s) => s.group === "preview");
  const shown = allPreviews ? previews : previews.slice(0, PREVIEW_ROWS);
  const leads = sites?.leads ?? [];
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.02] p-4">
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold tracking-wide text-white/80 uppercase">Client sites</h2>
        <div className="text-xs text-white/40">
          visits = human visitor-days (bots, link scanners, ?probe=1 and our own desktops excluded)
          {sites?.at ? ` · read ${ago(sites.at, now)}` : ""}
        </div>
      </header>
      {sites?.error ? <p className="mb-2 text-xs text-rose-300">{sites.error}</p> : null}
      {!sites ? (
        <p className="text-sm text-white/40">freesite.db unreadable.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
          <div className="min-w-0 xl:col-span-3">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[10px] text-white/40 uppercase">
                  <th className="pb-1 text-left font-medium">Site</th>
                  <th className="px-1 pb-1 text-right font-medium" colSpan={2}>Visits 7d · 30d</th>
                  <th className="px-1 pb-1 text-right font-medium max-sm:hidden">Leads 7d</th>
                  <th className="px-1 pb-1 text-right font-medium">30d</th>
                  <th className="px-1 pb-1 text-right font-medium max-sm:hidden">all</th>
                  <th className="pb-1 pl-2 text-right font-medium">Last lead</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((s) => (
                  <Row key={s.slug} s={s} now={now} />
                ))}
                {shown.map((s) => (
                  <Row key={s.slug} s={s} now={now} />
                ))}
              </tbody>
            </table>
            {clients.length === 0 ? <p className="mt-2 text-xs text-white/40">No client sites yet.</p> : null}
            {previews.length > PREVIEW_ROWS ? (
              <button onClick={() => setAllPreviews((v) => !v)} className="mt-2 text-xs text-sky-300 hover:text-sky-200">
                {allPreviews ? "Show fewer previews" : `Show all ${previews.length} previews with activity`}
              </button>
            ) : null}
          </div>
          <div className="min-w-0 xl:col-span-2">
            <h3 className="mb-1 text-xs font-semibold text-white/50 uppercase">Leads ({leads.filter((l) => !l.probe).length})</h3>
            {leads.length === 0 ? (
              <p className="text-sm text-white/40">No inquiries stored yet. Live sites since Nov 18, previews since Dec 2.</p>
            ) : (
              <ul className="space-y-2">
                {leads.map((l) => (
                  <li key={l.id} className={`text-sm ${l.probe ? "opacity-60" : ""}`}>
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-[11px] text-white/40 tabular-nums">{when(l.at)}</span>
                      <span className="font-medium text-white/90">{l.siteName}</span>
                      {l.probe ? <span className="rounded bg-white/10 px-1 text-[9px] font-semibold text-white/60 uppercase">probe</span> : null}
                      <span className={`text-[10px] ${l.sendStatus === "failed" ? "text-rose-300" : "text-white/35"}`}>
                        {l.siteType} · {SEND[l.sendStatus] ?? l.sendStatus}
                      </span>
                    </div>
                    <div className="text-xs text-white/70">
                      {[l.name, l.phone, l.email].filter(Boolean).join(" · ") || "—"}
                    </div>
                    {l.message ? <div className="line-clamp-2 text-xs text-white/45">{l.message}</div> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
