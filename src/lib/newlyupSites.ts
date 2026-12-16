import fs from "node:fs";
import path from "node:path";
import type { SiteLeadRow, SitesCache } from "./newlyupSitesFetch.ts";

// Newly Up "Client sites" panel (2026-12-02). Which sites exist and what they are comes from freesite.db on this Mac:
//   golive_pending          — client domains (paying: billing, or go-live in progress)
//   leads stage won/upgraded — card saved but no domain yet (still served at /p/<slug>)
//   previews.free_kept_at   — previews the owner kept free
// Visits + leads per slug come from memory/newlyup/client-sites-cache.json (newlyupSitesFetch.ts). A number we never
// measured is null (rendered "—"); a window that starts before measuring began is flagged partial with its start.

export type SiteGroup = "paying" | "free" | "preview";
export type Measured = { value: number | null; since: string | null };
export type ClientSite = {
  slug: string;
  name: string;
  group: SiteGroup;
  status: string;
  url: string;
  visits7: Measured;
  visits30: Measured;
  leads7: Measured;
  leads30: Measured;
  leadsAll: Measured;
  lastLeadAt: string | null;
};
export type NewlyUpSites = {
  at: string | null;
  error: string | null;
  sites: ClientSite[];
  leads: (SiteLeadRow & { siteName: string })[];
};

type Db = { prepare(sql: string): { all(...a: unknown[]): Record<string, unknown>[] }; close(): void };

function readJson<T>(p: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) as T;
  } catch {
    return null;
  }
}

const DAY = 86_400e3;
// value over a window of `days` that began measuring at `since`: null if never measured, else the count plus the
// start date when the window reaches back before it.
function measured(value: number, days: number | null, since: string | null, nowMs: number): Measured {
  if (!since) return { value: null, since: null };
  const start = days == null ? -Infinity : nowMs - days * DAY;
  return { value, since: Date.parse(since) > start ? since : null };
}

export function newlyupSites(ROOT: string, nowMs = Date.now()): NewlyUpSites | null {
  const cache = readJson<SitesCache>(path.join(ROOT, "memory/newlyup/client-sites-cache.json"));
  const file = path.join(ROOT, "freesite/data/freesite.db");
  if (!fs.existsSync(file)) return null;
  let db: Db | null = null;
  const sites = new Map<string, Omit<ClientSite, "visits7" | "visits30" | "leads7" | "leads30" | "leadsAll" | "lastLeadAt">>();
  const names = new Map<string, string>();
  try {
    const mod = (
      process as unknown as { getBuiltinModule?: (id: string) => { DatabaseSync: new (f: string, o: object) => Db } }
    ).getBuiltinModule?.("node:sqlite");
    if (!mod) return null;
    db = new mod.DatabaseSync(file, { readOnly: true });
    for (const r of db.prepare("select slug, name from previews").all()) if (r.name) names.set(String(r.slug), String(r.name));
    for (const r of db.prepare("select preview_slug slug, business from leads where preview_slug is not null and business is not null").all())
      if (!names.has(String(r.slug))) names.set(String(r.slug), String(r.business));
    for (const r of db.prepare("select slug, domain, name, status from golive_pending order by deployed_at").all()) {
      const slug = String(r.slug);
      sites.set(slug, {
        slug,
        name: String(r.name || names.get(slug) || slug),
        group: "paying",
        status: r.status === "billing" ? `live · ${r.domain}` : `${r.domain} · ${String(r.status).replace(/-/g, " ")}`,
        url: `https://${r.domain}`,
      });
    }
    for (const r of db
      .prepare("select preview_slug slug, business from leads where stage in ('won','upgraded') and preview_slug is not null")
      .all()) {
      const slug = String(r.slug);
      if (!sites.has(slug))
        sites.set(slug, { slug, name: String(r.business || names.get(slug) || slug), group: "paying", status: "card saved · go-live pending", url: `https://newlyup.com/p/${slug}` });
    }
    // A lead marked lost isn't a client even if they tapped "Keep it free" (Joyful Home & Life, 12-03).
    for (const r of db
      .prepare(
        "select p.slug, p.name from previews p where p.free_kept_at is not null and not exists (select 1 from leads l where l.preview_slug = p.slug and l.stage = 'lost')"
      )
      .all()) {
      const slug = String(r.slug);
      if (!sites.has(slug))
        sites.set(slug, { slug, name: String(r.name || slug), group: "free", status: "kept free", url: `https://newlyup.com/p/${slug}` });
    }
  } catch {
    return null;
  } finally {
    db?.close();
  }

  const stats = new Map((cache?.stats ?? []).map((s) => [s.slug, s]));
  // Previews with any activity in 30d (a human visit or a stored inquiry) join the list after the clients.
  for (const s of cache?.stats ?? []) {
    if (sites.has(s.slug) || s.slug.startsWith("nu-test")) continue;
    if (s.visits.preview.d30 + s.leads.d30 > 0)
      sites.set(s.slug, { slug: s.slug, name: names.get(s.slug) || s.slug, group: "preview", status: "preview", url: `https://newlyup.com/p/${s.slug}` });
  }

  const ms = cache?.measuredSince;
  const out: ClientSite[] = [...sites.values()].map((site) => {
    const s = stats.get(site.slug);
    // A paying site on its own domain is measured by the live beacon; everything at /p/<slug> by the preview beacon.
    const live = site.group === "paying" && site.url.startsWith("https://") && !site.url.includes("newlyup.com/p/");
    const v = live ? s?.visits.live : s?.visits.preview;
    const vSince = cache ? (live ? ms?.live ?? null : ms?.preview ?? null) : null;
    // Live-domain inquiries are stored since 2026-11-18 (site-lead.js lead store); /p/ ones since 2026-12-02 (quote.js).
    const lSince = cache ? (live ? ms?.leadsLive ?? "2026-11-18T22:17:35Z" : ms?.leadsPreview ?? null) : null;
    return {
      ...site,
      visits7: measured(v?.d7 ?? 0, 7, vSince, nowMs),
      visits30: measured(v?.d30 ?? 0, 30, vSince, nowMs),
      leads7: measured(s?.leads.d7 ?? 0, 7, lSince, nowMs),
      leads30: measured(s?.leads.d30 ?? 0, 30, lSince, nowMs),
      leadsAll: measured(s?.leads.all ?? 0, null, lSince, nowMs),
      lastLeadAt: s?.lastLeadAt ?? null,
    };
  });
  const rank: Record<SiteGroup, number> = { paying: 0, free: 1, preview: 2 };
  out.sort(
    (a, b) =>
      rank[a.group] - rank[b.group] ||
      Number(b.status.startsWith("live")) - Number(a.status.startsWith("live")) ||
      (b.leads30.value ?? 0) - (a.leads30.value ?? 0) ||
      (b.visits30.value ?? 0) - (a.visits30.value ?? 0) ||
      a.name.localeCompare(b.name),
  );
  return {
    at: cache?.at ?? null,
    error: cache ? cache.error : "client-sites-cache.json not written yet (push-snapshot)",
    sites: out,
    leads: (cache?.leads ?? []).map((l) => ({ ...l, siteName: sites.get(l.slug)?.name || names.get(l.slug) || l.slug })),
  };
}
