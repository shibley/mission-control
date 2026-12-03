import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

// Routines tab (2026-12-03): every scheduled job on this Mac — OpenClaw crons and com.bity.* launchd agents — with
// what it did over the last 7 days and a rule-based verdict. Read-only by design: nothing here pauses or edits a job.
//
// Sources, all read-only:
//   cron_jobs  (~/.openclaw/state/openclaw.sqlite) — the job definitions + state_json (what `openclaw cron list` prints)
//   task_runs  (same db, runtime='cron')           — one row per run; detail_json holds status, delivery, model, usage
//                                                    and summary (what `openclaw cron runs <id>` prints). Kept ~7 days.
//   ~/Library/LaunchAgents/com.bity.*.plist + `launchctl print` + the job's StandardOutPath
//
// ⛔ cron_run_logs (what scripts/quota-watch.mjs reads) no longer exists — OpenClaw 2026.9.6 dropped it. task_runs is
// the replacement. Read straight from sqlite so the push works without the gateway being up.

export type Verdict = "Failing" | "Not delivering" | "Quiet" | "Idle" | "OK";

export type Routine = {
  kind: "cron" | "launchd";
  id: string;
  name: string;
  description: string | null;
  enabled: boolean;
  schedule: string;
  /** script | heartbeat | system event | the model a turn runs on */
  model: string;
  /** Where output goes, e.g. "telegram", "none", "main session". */
  target: string;
  lastRunAt: string | null;
  lastStatus: string | null;
  lastDelivery: string | null;
  runs7: number | null;
  fails7: number | null;
  skipped7: number | null;
  delivered7: number | null;
  /** usage.total_tokens summed over 7d, cache reads included (that is what the field counts). */
  tokens7: number | null;
  lastOutput: string | null;
  verdict: Verdict;
  why: string;
};

export type RoutinesTab = {
  at: string;
  error: string | null;
  routines: Routine[];
  counts: Record<Verdict, number>;
  tokens7: number;
};

const DAY = 86_400e3;
const TZ = "America/Los_Angeles";
const DB = path.join(os.homedir(), ".openclaw/state/openclaw.sqlite");

function sql<T>(q: string): T[] {
  const out = execFileSync("sqlite3", ["-json", `file:${DB}?mode=ro`, q], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 20_000,
  }).trim();
  return out ? (JSON.parse(out) as T[]) : [];
}

// ---------- schedules → readable PT ----------

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function clock(h: number, m: number) {
  const hh = ((h % 24) + 24) % 24;
  const ap = hh < 12 ? "am" : "pm";
  const h12 = hh % 12 || 12;
  return m ? `${h12}:${String(m).padStart(2, "0")}${ap}` : `${h12}${ap}`;
}

/** Hours offset of `tz` from PT right now (UTC → PT is -8 in winter, -7 in summer). */
function shiftToPt(tz: string | undefined): number {
  if (!tz || tz === TZ) return 0;
  const at = (zone: string) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(new Date());
    return Number(p);
  };
  try {
    const d = (((at(TZ) - at(tz)) % 24) + 24) % 24;
    return d > 12 ? d - 24 : d;
  } catch {
    return 0;
  }
}

function expand(field: string, lo: number, hi: number): number[] | null {
  if (field === "*") return null;
  const out: number[] = [];
  for (const part of field.split(",")) {
    const [range, stepS] = part.split("/");
    const step = stepS ? Number(stepS) : 1;
    const [a, b0] = range === "*" ? [lo, hi] : range.split("-").map(Number);
    const b = b0 ?? (stepS ? hi : a);
    for (let v = a; v <= b; v += step) out.push(v);
  }
  return out;
}

function dowText(field: string) {
  if (field === "*") return "daily";
  if (field === "1-5") return "Mon–Fri";
  const d = expand(field, 0, 6);
  return d ? d.map((x) => DOW[x % 7]).join("/") : field;
}

export function cronText(expr: string, tz?: string): string {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) return expr;
  const [min, hour, dom, mon, dow] = f;
  const shift = shiftToPt(tz);
  let when: string;
  const mm = /^\d+$/.test(min) ? Number(min) : null;
  if (/^\*\/\d+$/.test(min) && hour === "*") when = `every ${min.slice(2)} min`;
  else if (mm !== null && hour === "*") when = `hourly at :${String(mm).padStart(2, "0")}`;
  else if (mm !== null && /^\*\/\d+$/.test(hour)) when = `every ${hour.slice(2)}h at :${String(mm).padStart(2, "0")}`;
  else if (mm !== null && /^\d+-\d+$/.test(hour)) {
    const [a, b] = hour.split("-").map(Number);
    when = `hourly at :${String(mm).padStart(2, "0")}, ${clock(a + shift, 0)}–${clock(b + shift, 0)}`;
  } else if (mm !== null) {
    const hs = expand(hour, 0, 23) ?? [];
    when = hs.map((h) => clock(h + shift, mm)).join(", ");
  } else when = `${min} ${hour}`;
  const days = dowText(dow);
  let out = days === "daily" ? when : `${days} ${when}`;
  if (days === "daily" && !/^every|^hourly/.test(when)) out = `daily ${when}`;
  if (dom !== "*" || mon !== "*") {
    const m = mon === "*" ? "" : `${expand(mon, 1, 12)?.map((x) => MONTH[x]).join("/")} `;
    out += ` (${m}${dom === "*" ? "" : dom.startsWith("*/") ? `every ${dom.slice(2)} days` : `days ${dom}`})`.replace("( ", "(");
  }
  return out + (tz && tz !== TZ ? ` PT (set in ${tz})` : " PT");
}

function everyText(ms: number) {
  const m = ms / 60_000;
  if (m < 60) return `every ${m} min`;
  if (m < 1440) return `every ${+(m / 60).toFixed(1)}h`;
  return `every ${+(m / 1440).toFixed(1)}d`;
}

function ptStamp(ms: number) {
  return new Date(ms).toLocaleString("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

type Schedule = { kind: "cron"; expr: string; tz?: string } | { kind: "every"; everyMs: number } | { kind: "at"; at: string };

function scheduleText(s: Schedule | undefined): string {
  if (!s) return "—";
  if (s.kind === "cron") return cronText(s.expr, s.tz);
  if (s.kind === "every") return everyText(s.everyMs);
  if (s.kind === "at") return `once, ${ptStamp(Date.parse(s.at))} PT`;
  return JSON.stringify(s);
}

// ---------- OpenClaw crons ----------

type JobJson = {
  id: string;
  name: string;
  description?: string;
  enabled: boolean;
  schedule?: Schedule;
  sessionTarget?: string;
  payload?: { kind: string; model?: string };
  delivery?: { mode?: string; channel?: string; to?: string };
};
type StateJson = {
  lastRunAtMs?: number;
  lastRunStatus?: string;
  lastStatus?: string;
  lastDeliveryStatus?: string;
  lastError?: string;
};
type RunRow = {
  job: string;
  at: number;
  status: string | null;
  delivery: string | null;
  suppression: string | null;
  deliveryError: string | null;
  delivered: number | null;
  tokens: number | null;
  model: string | null;
  summary: string | null;
  error: string | null;
};

// "said nothing": the turn ended on NO_REPLY / HEARTBEAT_OK, said nothing at all, or opened with "nothing …".
const QUIET = /(^|\s)(NO_REPLY|HEARTBEAT_OK)\W*$|^\W*(nothing|no new|no change|no action)\b/i;
const isQuiet = (s: string | null) => !s || !s.trim() || QUIET.test(s.trim());
// A script that swallows its own exit code still says so: "… FAILED (exit 1)", or a Node crash ending "Node.js v26.x".
const SELF_FAILED = /\bFAILED\b|Node\.js v\d+\.\d+\.\d+\s*$/;

function short(model: string) {
  return model.replace(/^anthropic\/|^claude-cli\//, "").replace(/^claude-/, "");
}

function snippet(s: string | null | undefined, n = 200) {
  if (!s) return null;
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

/** The most common error among a job's failed runs, with its count, e.g. `"runtime superseded" ×40`. */
function topError(rs: RunRow[]): string | null {
  const n = new Map<string, number>();
  for (const r of rs) {
    if (r.status !== "error" || !r.error) continue;
    const k = snippet(r.error.replace(/\/Users\/[^\s]+/g, "…"), 70)!;
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  const best = [...n].sort((a, b) => b[1] - a[1])[0];
  return best ? `"${best[0]}" ×${best[1]}` : null;
}

function cronRoutines(nowMs: number): Routine[] {
  const jobs = sql<{ job_json: string; state_json: string }>(
    "SELECT job_json, state_json FROM cron_jobs ORDER BY sort_order, updated_at"
  );
  const since = nowMs - 7 * DAY;
  const runs = sql<RunRow>(`
    SELECT source_id AS job, COALESCE(json_extract(detail_json,'$.runAtMs'), created_at) AS at,
           json_extract(detail_json,'$.status') AS status,
           json_extract(detail_json,'$.deliveryStatus') AS delivery,
           json_extract(detail_json,'$.deliverySuppressionReason') AS suppression,
           json_extract(detail_json,'$.deliveryError') AS deliveryError,
           json_extract(detail_json,'$.delivered') AS delivered,
           json_extract(detail_json,'$.usage.total_tokens') AS tokens,
           json_extract(detail_json,'$.model') AS model,
           substr(json_extract(detail_json,'$.summary'), 1, 600) AS summary,
           substr(COALESCE(json_extract(detail_json,'$.error'), error), 1, 300) AS error
    FROM task_runs
    WHERE runtime = 'cron' AND status != 'running' AND created_at >= ${since}
    ORDER BY at`);
  const byJob = new Map<string, RunRow[]>();
  for (const r of runs) {
    if (!byJob.has(r.job)) byJob.set(r.job, []);
    byJob.get(r.job)!.push(r);
  }

  return jobs.map(({ job_json, state_json }) => {
    const j = JSON.parse(job_json) as JobJson;
    const st = JSON.parse(state_json || "{}") as StateJson;
    const rs = byJob.get(j.id) ?? [];
    const last = rs[rs.length - 1];
    const fails7 = rs.filter((r) => r.status === "error").length;
    // Runs recorded ok whose own output reports a failure — the X jobs did this for every run for a week.
    const selfFailed = rs.filter((r) => r.status === "ok" && r.summary && SELF_FAILED.test(r.summary.trim())).length;
    const skipped7 = rs.filter((r) => r.status === "skipped").length;
    const delivered7 = rs.filter((r) => r.delivered === 1 || r.delivery === "delivered").length;
    const tokens7 = rs.reduce((a, r) => a + (r.tokens ?? 0), 0);
    // Delivery failed = a delivery was attempted and errored. "silent"/"empty" suppression is the job choosing to
    // say nothing, and "not-requested" means it never meant to deliver.
    const deliveryFails = rs.filter((r) => r.deliveryError || (r.delivery === "not-delivered" && !r.suppression && r.status === "ok"));
    const pk = j.payload?.kind ?? "?";
    const lastModel = [...rs].reverse().find((r) => r.model)?.model;
    const model =
      pk === "command"
        ? "script"
        : pk === "heartbeat"
          ? "heartbeat"
          : pk === "systemEvent"
            ? "system event"
            : j.payload?.model
              ? short(j.payload.model)
              : lastModel
                ? `${short(lastModel)} (default)`
                : "default";
    const target =
      j.sessionTarget === "main"
        ? "main session"
        : !j.delivery || j.delivery.mode === "none"
          ? "none"
          : `${j.delivery.channel ?? "?"}${j.delivery.mode && j.delivery.mode !== "announce" ? ` (${j.delivery.mode})` : ""}`;
    const lastStatus = last?.status ?? st.lastRunStatus ?? st.lastStatus ?? null;
    const lastOut = [...rs].reverse().find((r) => r.summary?.trim() || r.error);

    let verdict: Verdict = "OK";
    let why = `${rs.length} runs, ${fails7} failed`;
    const lastErrored = (last?.status ?? st.lastRunStatus) === "error";
    if (!j.enabled) {
      verdict = "Idle";
      why = "disabled";
    } else if (fails7 >= 2 || lastErrored) {
      verdict = "Failing";
      const top = topError(rs);
      why = lastErrored
        ? `last run errored: ${snippet(last?.error ?? st.lastError, 120) ?? "?"}${fails7 > 1 ? ` · ${fails7} failures in 7d` : ""}`
        : `${fails7} failures in 7d${top ? ` — mostly ${top}` : ""}`;
    } else if (selfFailed >= 2) {
      verdict = "Failing";
      why = `${selfFailed} of ${rs.length} runs recorded ok but their output reports FAILED / a crash`;
    } else if (deliveryFails.length) {
      verdict = "Not delivering";
      why = `${deliveryFails.length} run(s) failed to deliver: ${snippet(deliveryFails[deliveryFails.length - 1].deliveryError, 100) ?? "not delivered"}`;
    } else if (!rs.length) {
      verdict = "Idle";
      why = "no runs in 7d";
    } else if (rs.filter((r) => r.status === "ok").length && !delivered7 && rs.every((r) => r.status !== "ok" || isQuiet(r.summary))) {
      verdict = "Quiet";
      why = `${rs.length} runs, every one said NO_REPLY/nothing`;
    }

    return {
      kind: "cron" as const,
      id: j.id,
      name: j.name,
      description: snippet(j.description, 400),
      enabled: Boolean(j.enabled),
      schedule: scheduleText(j.schedule),
      model,
      target,
      lastRunAt: last ? new Date(last.at).toISOString() : st.lastRunAtMs ? new Date(st.lastRunAtMs).toISOString() : null,
      lastStatus,
      lastDelivery: last?.delivery ?? st.lastDeliveryStatus ?? null,
      runs7: rs.length,
      fails7,
      skipped7,
      delivered7,
      tokens7,
      lastOutput: snippet(lastOut ? lastOut.summary?.trim() || `error: ${lastOut.error}` : null),
      verdict,
      why,
    };
  });
}

// ---------- launchd ----------

type Plist = {
  Label: string;
  Disabled?: boolean;
  StartInterval?: number;
  StartCalendarInterval?: CalEntry | CalEntry[];
  KeepAlive?: unknown;
  ProgramArguments?: string[];
  StandardOutPath?: string;
  StandardErrorPath?: string;
};
type CalEntry = { Minute?: number; Hour?: number; Weekday?: number; Day?: number; Month?: number };

function calText(c: CalEntry | CalEntry[]): string {
  const list = Array.isArray(c) ? c : [c];
  // Group entries sharing a time so "Mon 8:10, Tue 8:10, …" reads as "Mon/Tue/… 8:10am".
  const byTime = new Map<string, number[]>();
  for (const e of list) {
    const t = e.Hour === undefined ? `hourly at :${String(e.Minute ?? 0).padStart(2, "0")}` : clock(e.Hour, e.Minute ?? 0);
    if (!byTime.has(t)) byTime.set(t, []);
    if (e.Weekday !== undefined) byTime.get(t)!.push(e.Weekday % 7);
  }
  const dayText = (days: number[]) => {
    const u = [...new Set(days)].sort();
    return u.join() === "1,2,3,4,5" ? "Mon–Fri" : u.map((d) => DOW[d]).join("/");
  };
  const parts = [...byTime].map(([t, days]) => (days.length ? `${dayText(days)} ${t}` : t));
  const allDaily = [...byTime.values()].every((d) => !d.length);
  return (allDaily && parts.length <= 4 ? "daily " : "") + (parts.length > 4 ? `${parts.length}×/day: ${parts.slice(0, 2).join(", ")} … ${parts[parts.length - 1]}` : parts.join(", ")) + " PT";
}

function tailLine(file: string | undefined): string | null {
  if (!file) return null;
  try {
    const fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, 8192);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    const lines = buf.toString("utf8").split("\n").map((l) => l.trim()).filter(Boolean);
    return lines.length ? lines[lines.length - 1] : null;
  } catch {
    return null;
  }
}

function mtime(file: string | undefined): number | null {
  try {
    return file ? fs.statSync(file).mtimeMs : null;
  } catch {
    return null;
  }
}

function fileSize(file: string | undefined): number {
  try {
    return file ? fs.statSync(file).size : 0;
  } catch {
    return 0;
  }
}

function launchdRoutines(nowMs: number): Routine[] {
  const dir = path.join(os.homedir(), "Library/LaunchAgents");
  let files: string[] = [];
  try {
    files = fs.readdirSync(dir).filter((f) => /^com\.bity\..*\.plist$/.test(f));
  } catch {
    return [];
  }
  const uid = os.userInfo().uid;
  return files.map((f) => {
    let p: Plist;
    try {
      p = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", path.join(dir, f)], { encoding: "utf8" }));
    } catch {
      p = { Label: f.replace(/\.plist$/, "") };
    }
    let info = "";
    try {
      info = execFileSync("launchctl", ["print", `gui/${uid}/${p.Label}`], { encoding: "utf8", timeout: 5000 });
    } catch {
      // Not loaded.
    }
    const loaded = Boolean(info);
    const pid = info.match(/^\s*pid = (\d+)/m)?.[1];
    const exit = info.match(/last exit code = (-?\d+)/)?.[1];
    const runs = info.match(/^\s*runs = (\d+)/m)?.[1];
    const keepAlive = Boolean(p.KeepAlive);
    const log = p.StandardOutPath;
    // An empty stdout log says nothing about when the job ran (cron-delivery-resend writes its own log elsewhere).
    const lastMs = fileSize(log) ? mtime(log) : null;
    const schedule = keepAlive
      ? "always on (KeepAlive)"
      : p.StartInterval
        ? everyText(p.StartInterval * 1000)
        : p.StartCalendarInterval
          ? calText(p.StartCalendarInterval)
          : "at load only";
    const enabled = loaded && !p.Disabled;
    const exitCode = exit === undefined ? null : Number(exit);
    let verdict: Verdict = "OK";
    let why = keepAlive ? (pid ? `running, pid ${pid}` : "not running") : `last exit ${exit ?? "?"}`;
    if (!enabled) {
      verdict = "Idle";
      why = loaded ? "disabled" : "not loaded in launchd";
    } else if (keepAlive && !pid) {
      verdict = "Failing";
      why = "KeepAlive service not running";
    } else if (exitCode !== null && exitCode !== 0) {
      verdict = "Failing";
      why = `last exit code ${exitCode}`;
    } else if (!keepAlive && lastMs && nowMs - lastMs > 7 * DAY) {
      verdict = "Idle";
      why = "log untouched for 7d+";
    } else if (!keepAlive && !lastMs) {
      why += " · stdout log empty, last run time unknown";
    }
    const program = (p.ProgramArguments ?? []).join(" ");
    const script = program.match(/[\w./-]+\.(?:mjs|js|sh)\b[^'"]*/)?.[0]?.trim() ?? program;
    return {
      kind: "launchd" as const,
      id: p.Label,
      name: p.Label.replace(/^com\.bity\./, ""),
      description: snippet(script, 200),
      enabled,
      schedule,
      model: "script",
      target: log ? `log: ${log.replace(os.homedir(), "~")}` : "none",
      lastRunAt: keepAlive ? null : lastMs ? new Date(lastMs).toISOString() : null,
      lastStatus: keepAlive ? (pid ? "running" : "stopped") : exitCode === null ? null : exitCode === 0 ? "ok" : `exit ${exitCode}`,
      lastDelivery: null,
      runs7: null,
      fails7: null,
      skipped7: null,
      delivered7: null,
      tokens7: null,
      lastOutput: snippet(tailLine(log)),
      verdict,
      why: runs ? `${why} · ${runs} runs since load` : why,
    };
  });
}

// ---------- tab ----------

const ORDER: Verdict[] = ["Failing", "Not delivering", "Quiet", "Idle", "OK"];

export function routinesTab(nowMs = Date.now()): RoutinesTab {
  const errors: string[] = [];
  let routines: Routine[] = [];
  try {
    routines = routines.concat(cronRoutines(nowMs));
  } catch (e) {
    errors.push(`crons: ${(e as Error).message.slice(0, 200)}`);
  }
  try {
    routines = routines.concat(launchdRoutines(nowMs));
  } catch (e) {
    errors.push(`launchd: ${(e as Error).message.slice(0, 200)}`);
  }
  // Problems first; within a verdict, the most expensive first, then by name.
  routines.sort(
    (a, b) =>
      ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) ||
      Number(b.enabled) - Number(a.enabled) ||
      (b.tokens7 ?? -1) - (a.tokens7 ?? -1) ||
      a.name.localeCompare(b.name)
  );
  const counts = Object.fromEntries(ORDER.map((v) => [v, routines.filter((r) => r.verdict === v).length])) as Record<Verdict, number>;
  return {
    at: new Date(nowMs).toISOString(),
    error: errors.length ? errors.join(" · ") : null,
    routines,
    counts,
    tokens7: routines.reduce((a, r) => a + (r.tokens7 ?? 0), 0),
  };
}
