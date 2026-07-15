"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AudienceTags, KindBadge, StatusBadge } from "@/components/Badges";
import { apiGet, apiSend } from "@/lib/client";
import type { ActionItem, ActionKind, ActionStatus, WeekStats } from "@/lib/types";
import { CONNECTION_NOTE_LIMIT } from "@/lib/constants";

interface ItemsResponse {
  week: string;
  items: ActionItem[];
  stats: WeekStats;
  weeks: string[];
}

interface GenerateResponse {
  result: {
    created: Record<ActionKind, number>;
    candidatesConsidered: number;
    skipped: number;
  };
  remainingCandidates: number;
}

const FILTERS: { key: ActionStatus | "all"; label: string }[] = [
  { key: "pending", label: "To review" },
  { key: "approved", label: "Ready to post" },
  { key: "done", label: "Done" },
  { key: "all", label: "All" },
];

function formatWeekRange(weekOf: string): string {
  const start = new Date(`${weekOf}T00:00:00Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${fmt(start)} – ${fmt(end)}, ${end.getUTCFullYear()}`;
}

export function WeekBoard() {
  const [data, setData] = useState<ItemsResponse | null>(null);
  const [week, setWeek] = useState<string | null>(null);
  const [filter, setFilter] = useState<ActionStatus | "all">("pending");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (targetWeek?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const qs = targetWeek ? `?week=${encodeURIComponent(targetWeek)}` : "";
      const res = await apiGet<ItemsResponse>(`/api/items${qs}`);
      setData(res);
      setWeek(res.week);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const generate = useCallback(async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiSend<GenerateResponse>("/api/generate", "POST");
      const { created, skipped } = res.result;
      const total = created.like + created.comment + created.connect;
      setMessage(
        total > 0
          ? `Added ${created.like} likes, ${created.comment} comments and ${created.connect} connection requests to review.`
          : `No new items generated. ${res.remainingCandidates === 0 ? "Import candidates first." : `${skipped} candidates were off-target or already handled.`}`,
      );
      await load(week);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to generate");
    } finally {
      setBusy(false);
    }
  }, [load, week]);

  const updateItem = useCallback(
    async (id: string, fields: Partial<Pick<ActionItem, "status" | "draft">>) => {
      // Optimistic update.
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) => (it.id === id ? { ...it, ...fields } : it)),
            }
          : prev,
      );
      try {
        await apiSend(`/api/items/${id}`, "PATCH", fields);
        if (fields.status) await load(week);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to update");
        await load(week);
      }
    },
    [load, week],
  );

  const approveAllPending = useCallback(async () => {
    if (!data) return;
    const pending = data.items.filter((i) => i.status === "pending");
    if (pending.length === 0) return;
    setBusy(true);
    try {
      await Promise.all(
        pending.map((i) => apiSend(`/api/items/${i.id}`, "PATCH", { status: "approved" })),
      );
      await load(week);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to approve");
    } finally {
      setBusy(false);
    }
  }, [data, load, week]);

  const items = useMemo(() => {
    if (!data) return [];
    return filter === "all" ? data.items : data.items.filter((i) => i.status === filter);
  }, [data, filter]);

  const stats = data?.stats;
  const pendingCount = stats?.pending ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">This Week</h1>
          <p className="mt-1 text-sm text-slate-500">
            {week ? formatWeekRange(week) : "Loading…"} — review your drafted engagement, then act.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data && data.weeks.length > 0 && (
            <select
              className="input max-w-[12rem]"
              value={week ?? ""}
              onChange={(e) => {
                setWeek(e.target.value);
                void load(e.target.value);
              }}
            >
              {(data.weeks.includes(week ?? "") ? data.weeks : [week ?? "", ...data.weeks]).map(
                (w) =>
                  w ? (
                    <option key={w} value={w}>
                      Week of {w}
                    </option>
                  ) : null,
              )}
            </select>
          )}
          <button className="btn-primary" onClick={generate} disabled={busy}>
            {busy ? "Working…" : "Generate queue"}
          </button>
        </div>
      </div>

      {stats && <ProgressCards stats={stats} />}

      {message && (
        <div className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => {
            const count =
              f.key === "all" ? (stats?.total ?? 0) : (stats?.[f.key as keyof WeekStats] as number);
            return (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  filter === f.key
                    ? "bg-slate-900 text-white"
                    : "bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {f.label}
                {typeof count === "number" ? ` (${count})` : ""}
              </button>
            );
          })}
        </div>
        {pendingCount > 0 && (
          <button className="btn-ghost" onClick={approveAllPending} disabled={busy}>
            Approve all {pendingCount} pending
          </button>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : items.length === 0 ? (
        <EmptyState hasAny={(data?.items.length ?? 0) > 0} onGenerate={generate} busy={busy} />
      ) : (
        <ul className="space-y-4">
          {items.map((item) => (
            <ItemCard key={item.id} item={item} onUpdate={updateItem} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ProgressCards({ stats }: { stats: WeekStats }) {
  const cards: { kind: ActionKind; label: string }[] = [
    { kind: "like", label: "Likes" },
    { kind: "comment", label: "Comments" },
    { kind: "connect", label: "Connections" },
  ];
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {cards.map(({ kind, label }) => {
        const k = stats.byKind[kind];
        const pct = k.total > 0 ? Math.round((k.done / k.total) * 100) : 0;
        return (
          <div key={kind} className="card p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-600">{label}</span>
              <span className="text-sm text-slate-500">
                {k.done}/{k.total} done
              </span>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function EmptyState({
  hasAny,
  onGenerate,
  busy,
}: {
  hasAny: boolean;
  onGenerate: () => void;
  busy: boolean;
}) {
  return (
    <div className="card flex flex-col items-center gap-3 p-10 text-center">
      <div className="text-lg font-medium text-slate-800">
        {hasAny ? "Nothing in this view" : "Your weekly queue is empty"}
      </div>
      <p className="max-w-md text-sm text-slate-500">
        {hasAny
          ? "Try a different filter above."
          : "Import candidates (or load the demo set) on the Import page, then generate this week's queue. Everything gets scored against your targets and drafted for you."}
      </p>
      {!hasAny && (
        <button className="btn-primary" onClick={onGenerate} disabled={busy}>
          Generate queue
        </button>
      )}
    </div>
  );
}

function ItemCard({
  item,
  onUpdate,
}: {
  item: ActionItem;
  onUpdate: (id: string, fields: Partial<Pick<ActionItem, "status" | "draft">>) => Promise<void>;
}) {
  const [draft, setDraft] = useState(item.draft);
  const [copied, setCopied] = useState(false);
  const editable = item.kind !== "like";
  const dirty = draft !== item.draft;

  useEffect(() => setDraft(item.draft), [item.draft]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const overLimit = item.kind === "connect" && draft.length > CONNECTION_NOTE_LIMIT;

  return (
    <li className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <KindBadge kind={item.kind} />
            <StatusBadge status={item.status} />
            <span className="text-xs text-slate-400">score {Math.round(item.score)}</span>
          </div>
          <h3 className="mt-2 truncate text-base font-semibold text-slate-900">
            {item.targetName || "Unknown"}
          </h3>
          <p className="truncate text-sm text-slate-500">
            {[item.targetHeadline, item.targetCompany, item.targetLocation]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="mt-2">
            <AudienceTags audiences={item.matchedAudiences} />
          </div>
        </div>
      </div>

      {item.context && (
        <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          {item.kind === "connect" ? "About: " : "Post: "}
          <span className="line-clamp-4">{item.context}</span>
        </p>
      )}

      {editable && (
        <div className="mt-3">
          <div className="flex items-center justify-between">
            <span className="label mb-0">
              {item.kind === "comment" ? "Drafted comment" : "Drafted connection note"}
            </span>
            {item.kind === "connect" && (
              <span className={`text-xs ${overLimit ? "text-rose-600" : "text-slate-400"}`}>
                {draft.length}/{CONNECTION_NOTE_LIMIT}
              </span>
            )}
          </div>
          <textarea
            className="input mt-1 min-h-[84px] resize-y"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          {dirty && (
            <div className="mt-2 flex gap-2">
              <button
                className="btn-ghost"
                onClick={() => onUpdate(item.id, { draft })}
                disabled={overLimit}
              >
                Save edit
              </button>
              <button className="btn-ghost" onClick={() => setDraft(item.draft)}>
                Reset
              </button>
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {item.status === "pending" && (
          <>
            <button className="btn-success" onClick={() => onUpdate(item.id, { status: "approved" })}>
              Approve
            </button>
            <button className="btn-danger" onClick={() => onUpdate(item.id, { status: "rejected" })}>
              Reject
            </button>
          </>
        )}

        {(item.status === "approved" || item.status === "done") && (
          <>
            {item.sourceUrl && (
              <a
                className="btn-primary"
                href={item.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open in LinkedIn ↗
              </a>
            )}
            {editable && (
              <button className="btn-ghost" onClick={copy}>
                {copied ? "Copied!" : "Copy draft"}
              </button>
            )}
            {item.status === "approved" && (
              <button className="btn-success" onClick={() => onUpdate(item.id, { status: "done" })}>
                Mark done
              </button>
            )}
            {item.status === "done" && (
              <button className="btn-ghost" onClick={() => onUpdate(item.id, { status: "approved" })}>
                Undo
              </button>
            )}
          </>
        )}

        {item.status === "rejected" && (
          <button className="btn-ghost" onClick={() => onUpdate(item.id, { status: "pending" })}>
            Restore
          </button>
        )}
      </div>
    </li>
  );
}
