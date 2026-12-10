import type { NewlyUpLead, OutboxItem } from "./newlyup.ts";

// "Needs you" order on /newlyup (build:newlyup 2026-12-10). It was newest last_at first, but last_at moves on our own
// notes too: on 12-10 the 20 pending drafts opened with 11 cold re-asks a 12-09 bookkeeping pass had touched, while
// Cozy Corners (card saved, wrote last) sat 14th and ProLine (came back to his preview 12-09) 9th. Shib approves top-down, so
// rows now go warmest first, each tier by THEIR newest move (a message, or a preview return visit), never by ours:
//   0 card saved / won / live: the go-live step is the only one that bills
//   1 they wrote last and we have not answered
//   2 they moved in the last 7 days (wrote, or a preview-views draft = they came back to their preview)
//   3 everything else (follow-up nudges, promo comments to people who have not answered)
const WEEK = 7 * 864e5;
const RETURN_VISIT = new Set(["preview-views"]);

const t = (s?: string | null) => (s ? Date.parse(s) || 0 : 0);

export function theirMove(l: NewlyUpLead, d?: OutboxItem): number {
  const visit = d && RETURN_VISIT.has(d.created_by || "") ? t(d.created_at) : 0;
  return Math.max(t(l.last_in_at), visit);
}

export function needTier(l: NewlyUpLead, d?: OutboxItem, nowMs: number = Date.now()): number {
  if (l.card_saved || l.live || l.stage === "won") return 0;
  if (l.last_in_at && (!l.last_out_at || l.last_in_at > l.last_out_at)) return 1;
  const m = theirMove(l, d);
  if (m && nowMs - m <= WEEK) return 2;
  return 3;
}

export function byNeed(drafts: Map<string, OutboxItem>, nowMs: number = Date.now()) {
  return (a: NewlyUpLead, b: NewlyUpLead) => {
    const da = drafts.get(a.key), db = drafts.get(b.key);
    return (
      needTier(a, da, nowMs) - needTier(b, db, nowMs) ||
      theirMove(b, db) - theirMove(a, da) ||
      (b.last_at || "").localeCompare(a.last_at || "")
    );
  };
}
