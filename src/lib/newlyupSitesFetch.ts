import fs from "node:fs";
import path from "node:path";

// Newly Up "Client sites" panel (Shib 2026-12-02: "Build it. Also need to track website visits per client site").
// Fetched here by scripts/push-snapshot.mjs (this Mac, async, throttled) into memory/newlyup/client-sites-cache.json;
// lib/newlyupSites.ts reads the cache synchronously into the snapshot. Never imported by the Next app.
// Sources, both in the shared Supabase (ANALYTICS_DATABASE_URL):
//   newlyup.site_leads        — every form inquiry: live domains (newlyup api/site-lead.js) and /p/ previews + kept-free
//                               sites (api/quote.js, from 2026-12-02), is_probe = our own tests
//   newlyup.site_visits_daily — human visitor-days per slug/day from analytics.events (newlyup api/_lib/site-visit.js):
//                               kind preview = /p/<slug> (/api/seen), live = the client's own domain (/api/hit)

export type SiteStat = {
  slug: string;
  /** Human visitor-days (distinct daily visitor ids summed over days). Per kind: preview (/p/) and live (own domain). */
  visits: { preview: { d7: number; d30: number }; live: { d7: number; d30: number } };
  leads: { d7: number; d30: number; all: number };
  lastLeadAt: string | null;
};
export type SiteLeadRow = {
  id: number;
  at: string;
  slug: string;
  siteType: string;
  probe: boolean;
  name: string | null;
  phone: string | null;
  email: string | null;
  message: string | null;
  sendStatus: string;
};
export type SitesCache = {
  at: string;
  error: string | null;
  /** First beacon row per surface: a window that starts earlier is only partly measured. null = nothing yet. */
  measuredSince: { preview: string | null; live: string | null; leadsPreview: string; leadsLive?: string };
  stats: SiteStat[];
  leads: SiteLeadRow[];
};

export const sitesCachePath = (ROOT: string) => path.join(ROOT, "memory/newlyup/client-sites-cache.json");
// When each surface's inquiries started being stored: live domains with site-lead.js's lead store (first row 11-18),
// /p/ previews + kept-free sites with newlyup deploy 15bc8a5 of api/quote.js (before it they reached Telegram only).
export const LIVE_LEADS_SINCE = "2026-11-18T22:17:35Z";
export const PREVIEW_LEADS_SINCE = "2026-12-02T22:12:25Z";

function cred(ROOT: string, key: string): string | null {
  if (process.env[key]) return process.env[key]!.trim().replace(/\\n$/, "");
  try {
    const m = fs.readFileSync(path.join(ROOT, ".credentials.env"), "utf8").match(new RegExp(`^${key}=(.*)$`, "m"));
    return m ? m[1].trim().replace(/^["']|["']$/g, "").replace(/\\n$/, "") : null;
  } catch {
    return null;
  }
}

const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);

export async function fetchSites(ROOT: string): Promise<Omit<SitesCache, "at" | "error">> {
  const url = cred(ROOT, "ANALYTICS_DATABASE_URL");
  if (!url) throw new Error("ANALYTICS_DATABASE_URL not in .credentials.env");
  const { default: pg } = await import("pg");
  const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false }, statement_timeout: 20_000 });
  await c.connect();
  try {
    const visits = (
      await c.query(`select slug,
          coalesce(sum(visitors) filter (where kind = 'preview' and day > current_date - 7), 0)::int pv7,
          coalesce(sum(visitors) filter (where kind = 'preview' and day > current_date - 30), 0)::int pv30,
          coalesce(sum(visitors) filter (where kind = 'live' and day > current_date - 7), 0)::int lv7,
          coalesce(sum(visitors) filter (where kind = 'live' and day > current_date - 30), 0)::int lv30
        from newlyup.site_visits_daily group by slug`)
    ).rows;
    const leadAgg = (
      await c.query(`select slug,
          count(*) filter (where received_at > now() - interval '7 days')::int l7,
          count(*) filter (where received_at > now() - interval '30 days')::int l30,
          count(*)::int lall, max(received_at) last_at
        from newlyup.site_leads where not is_probe group by slug`)
    ).rows;
    // Probes stay listed for a day (labelled), so a live check can see its row; they never count.
    const leadRows = (
      await c.query(`select id, received_at, slug, site_type, is_probe, fields, send_status from newlyup.site_leads
        where not is_probe or received_at > now() - interval '1 day' order by received_at desc limit 60`)
    ).rows;
    const since = (
      await c.query(`select (select min(ts) from analytics.events where site = 'freesite' and path like '/p/%') p,
        (select min(ts) from analytics.events where site = 'nu-live') l`)
    ).rows[0];
    const by = new Map<string, SiteStat>();
    const get = (slug: string) => {
      let s = by.get(slug);
      if (!s) by.set(slug, (s = { slug, visits: { preview: { d7: 0, d30: 0 }, live: { d7: 0, d30: 0 } }, leads: { d7: 0, d30: 0, all: 0 }, lastLeadAt: null }));
      return s;
    };
    for (const r of visits) {
      const s = get(r.slug);
      s.visits = { preview: { d7: r.pv7, d30: r.pv30 }, live: { d7: r.lv7, d30: r.lv30 } };
    }
    for (const r of leadAgg) {
      const s = get(r.slug);
      s.leads = { d7: r.l7, d30: r.l30, all: r.lall };
      s.lastLeadAt = r.last_at ? new Date(r.last_at).toISOString() : null;
    }
    const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
    return {
      measuredSince: { preview: iso(since.p), live: iso(since.l), leadsPreview: PREVIEW_LEADS_SINCE, leadsLive: LIVE_LEADS_SINCE },
      stats: [...by.values()],
      leads: leadRows.map((r) => {
        const f = (r.fields || {}) as Record<string, unknown>;
        return {
          id: Number(r.id),
          at: new Date(r.received_at).toISOString(),
          slug: r.slug,
          siteType: r.site_type,
          probe: !!r.is_probe,
          name: str(f.name, 100),
          phone: str(f.phone, 40),
          email: str(f.email, 200),
          message: str(f.message, 160) ?? str(f.service, 160),
          sendStatus: r.send_status,
        };
      }),
    };
  } finally {
    await c.end().catch(() => {});
  }
}

/** Refreshes the cache when older than maxAgeMs. Never throws; a failure keeps the previous numbers + the error. */
export async function refreshSitesCache(ROOT: string, maxAgeMs = 4 * 60e3): Promise<string> {
  const file = sitesCachePath(ROOT);
  let prev: SitesCache | null = null;
  try {
    prev = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {}
  if (prev && !prev.error && Date.now() - Date.parse(prev.at) < maxAgeMs) return "sites cache fresh";
  let next: SitesCache;
  try {
    next = { at: new Date().toISOString(), error: null, ...(await fetchSites(ROOT)) };
  } catch (e) {
    next = {
      at: prev?.at ?? new Date().toISOString(),
      error: String((e as Error).message || e),
      measuredSince: prev?.measuredSince ?? { preview: null, live: null, leadsPreview: PREVIEW_LEADS_SINCE, leadsLive: LIVE_LEADS_SINCE },
      stats: prev?.stats ?? [],
      leads: prev?.leads ?? [],
    };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 1));
  return next.error ? `sites cache failed: ${next.error}` : `sites cache refreshed (${next.stats.length} slugs, ${next.leads.length} leads)`;
}
