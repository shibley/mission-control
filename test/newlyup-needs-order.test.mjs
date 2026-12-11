// "Needs you" order on /newlyup (build:newlyup 2026-12-10): warm leads first. Live 12-10 07:4xZ, 20 drafts pending,
// sorted by last_at the top rows were cold re-asks whose last_at our own 12-09 19:4x bookkeeping bumped (Preston,
// Candace...), while Cozy Corners (card saved, wrote last) sat 14th and ProLine (#371: Tyler re-opened his preview
// 12-09 22:10Z) 9th. Shapes below are the live rows.
import test from "node:test";
import assert from "node:assert/strict";
import { byNeed } from "../src/lib/newlyupNeeds.ts";

const NOW = Date.parse("2026-12-10T07:45:00Z");
const L = (key, o) => ({ key, business: key, contact: null, source: "fb", city: null, stage: "price-quoted", group: null,
  next_action: null, next_action_at: null, preview_url: null, last_text: null, ...o });
const D = (lead_key, created_by, id) => ({ id, lead_key, created_by, status: "pending", channel: "fb-dm-personal" });

const leads = [
  L("christine-grace", { stage: "preview-built", last_at: "2026-12-10T06:46:46Z", last_in_at: "2026-12-09T18:20:00Z", last_out_at: "2026-12-09T18:40:00Z" }),
  L("preston-haynes", { last_at: "2026-12-09T19:42:25Z", last_out_at: "2026-11-20T10:00:00Z", last_in_at: "2026-11-19T10:00:00Z" }),
  L("candaces-clean-ups", { last_at: "2026-12-09T19:41:03Z", last_out_at: "2026-11-28T10:00:00Z" }),
  L("proline-power-equipment", { last_at: "2026-12-09T19:40:20Z", last_out_at: "2026-12-01T10:00:00Z", last_in_at: "2026-11-25T10:00:00Z" }),
  L("mickey-jade", { last_at: "2026-12-06T20:10:00Z", last_out_at: "2026-12-06T20:10:00Z", last_in_at: "2026-12-06T18:00:00Z" }),
  L("lopez-labor-llc", { stage: "new", last_at: "2026-12-09T19:11:02Z" }),
  L("cozy-corners-cleaning-id", { stage: "won", card_saved: true, last_at: "2026-12-04T00:35:18Z", last_in_at: "2026-12-04T00:35:18Z", last_out_at: "2026-12-03T20:00:00Z" }),
  L("david-vazquez", { stage: "replied", last_at: "2026-11-20T23:40:27Z", last_in_at: "2026-11-20T23:40:27Z", last_out_at: "2026-11-21T10:00:00Z" }),
];
const drafts = new Map([
  ["christine-grace", D("christine-grace", "acq-slot2", 372)],
  ["preston-haynes", D("preston-haynes", "lead-followups", 328)],
  ["candaces-clean-ups", D("candaces-clean-ups", "lead-followups", 326)],
  ["proline-power-equipment", { ...D("proline-power-equipment", "preview-views", 371), created_at: "2026-12-09T22:43:43Z" }],
  ["mickey-jade", D("mickey-jade", "free-offer-stalled", 366)],
  ["lopez-labor-llc", D("lopez-labor-llc", "fb-promo-miner", 370)],
  ["cozy-corners-cleaning-id", D("cozy-corners-cleaning-id", "autodraft", 316)],
  ["david-vazquez", D("david-vazquez", "lead-followups", 299)],
]);
const order = () => [...leads].sort(byNeed(drafts, NOW)).map((l) => l.key);

test("a carded client who wrote last is the first row", () => {
  assert.equal(order()[0], "cozy-corners-cleaning-id");
});

test("leads who moved this week (wrote, or came back to their preview) come before cold re-asks", () => {
  const o = order();
  const warm = ["christine-grace", "proline-power-equipment", "mickey-jade"];
  const cold = ["preston-haynes", "candaces-clean-ups", "lopez-labor-llc", "david-vazquez"];
  for (const w of warm) for (const c of cold) assert.ok(o.indexOf(w) < o.indexOf(c), `${w} before ${c}: ${o.join(", ")}`);
});

test("our own bookkeeping (last_at bumped by a note) does not lift a cold lead", () => {
  const o = order();
  assert.ok(o.indexOf("proline-power-equipment") < o.indexOf("preston-haynes"), o.join(", "));
});

test("within a tier, their newest move first (a return visit counts as a move)", () => {
  const o = order();
  assert.ok(o.indexOf("proline-power-equipment") < o.indexOf("christine-grace"), o.join(", "));
  assert.ok(o.indexOf("christine-grace") < o.indexOf("mickey-jade"), o.join(", "));
});

// build:newlyup 2026-12-11: since the free offer opened (12-02) no sent message has carried a kept owner's $49
// /upgrade link: 24 kept sites, 0 asks delivered. The 4 that exist (#377 Debbie, #379 Candace, #380 Preston, #390 KBHR,
// free-nudge) sat in tier 3 with every cold unpriced re-ask (#299-#305 'still happy to build you a free preview',
// promo comments), below the rows Shib reaches when he approves top-down. A draft carrying a pay link is the only
// row that can bill, so among cold rows it goes first; warm and carded rows still lead.
const P = (lead_key, created_by, id, text) => ({ ...D(lead_key, created_by, id), text });
const cold = [
  L("david-vazquez", { stage: "replied", last_at: "2026-12-04T02:35:56Z", last_in_at: "2026-11-20T23:40:27Z", last_out_at: "2026-11-21T10:00:00Z" }),
  L("toro-dumpsters", { stage: "new", last_at: "2026-12-09T17:44:06Z" }),
  L("preston-haynes", { last_at: "2026-12-10T17:38:58Z", last_out_at: "2026-12-02T10:00:00Z", last_in_at: "2026-11-19T10:00:00Z" }),
  L("kbhr-headlight", { last_at: "2026-12-11T08:06:27Z", last_out_at: "2026-12-02T10:00:00Z", last_in_at: "2026-11-27T10:00:00Z" }),
  L("mickey-jade", { last_at: "2026-12-11T09:00:00Z", last_out_at: "2026-12-06T20:10:00Z", last_in_at: "2026-12-06T18:00:00Z" }),
];
const coldDrafts = new Map([
  ["david-vazquez", P("david-vazquez", "lead-followups", 299, "Hi David! Still happy to build you a free website preview, no strings attached.")],
  ["toro-dumpsters", P("toro-dumpsters", "fb-promo-miner", 368, "Love this! Want me to put together a free website preview for Toro Dumpsters?")],
  ["preston-haynes", P("preston-haynes", "free-nudge", 380, "Subject: Your Tow Bro's Towing and Recovery website\n\nThat's $49/mo, cancel anytime:\nhttps://newlyup.com/upgrade?ref=fb%3A61559947935581&s=tow-bros-towing-and-recovery-grand-junction")],
  ["kbhr-headlight", P("kbhr-headlight", "free-nudge", 390, "Hi Sergio! ... $49/mo, cancel anytime: https://newlyup.com/upgrade?ref=fb%3A61593219784111&s=kbhr-headlight-restoration-klamath-falls")],
  ["mickey-jade", P("mickey-jade", "free-offer-stalled", 366, "Hi Mickey, good news. The site we built for The Cobalt Wolf is yours to keep.")],
]);
const coldOrder = () => [...cold].sort(byNeed(coldDrafts, NOW)).map((l) => l.key);

test("a cold draft carrying a pay link (/upgrade, /reserve) comes before cold unpriced re-asks", () => {
  const o = coldOrder();
  for (const p of ["preston-haynes", "kbhr-headlight"]) for (const c of ["david-vazquez", "toro-dumpsters"])
    assert.ok(o.indexOf(p) < o.indexOf(c), `${p} before ${c}: ${o.join(", ")}`);
});

test("a pay link does not jump a lead who moved this week", () => {
  const o = coldOrder();
  assert.ok(o.indexOf("mickey-jade") < o.indexOf("preston-haynes"), o.join(", "));
});

test("needTier: pay link only counts on the link itself, not a bare $49 mention", async () => {
  const { needTier } = await import("../src/lib/newlyupNeeds.ts");
  const lead = cold[0];
  const bare = P("david-vazquez", "x", 1, "If you ever want it on your own domain, that's $49/mo. No pressure.");
  const reserve = P("david-vazquez", "x", 2, "this link saves your spot: https://newlyup.com/reserve?ref=fb%3A1&tier=website");
  assert.ok(needTier(lead, reserve, NOW) < needTier(lead, bare, NOW));
});
