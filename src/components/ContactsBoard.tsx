"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ContactStatusBadge } from "@/components/Badges";
import { apiGet, apiSend } from "@/lib/client";
import type { Contact, ContactStatus } from "@/lib/types";

const STATUS_OPTIONS: ContactStatus[] = [
  "new",
  "queued",
  "connect_sent",
  "connected",
  "nurturing",
  "skipped",
];

interface ContactsResponse {
  contacts: Contact[];
}

export function ContactsBoard() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [filter, setFilter] = useState<ContactStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<ContactsResponse>("/api/contacts");
      setContacts(res.contacts);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = useCallback(async (id: string, status: ContactStatus) => {
    setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)));
    try {
      await apiSend(`/api/contacts/${id}`, "PATCH", { status, markActedNow: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update");
    }
  }, []);

  const remove = useCallback(async (id: string) => {
    setContacts((prev) => prev.filter((c) => c.id !== id));
    try {
      await apiSend(`/api/contacts/${id}`, "DELETE");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete");
    }
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts.filter((c) => {
      if (filter !== "all" && c.status !== filter) return false;
      if (!q) return true;
      return [c.name, c.company, c.location, c.headline, ...c.tags]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [contacts, filter, query]);

  const counts = useMemo(() => {
    const acc: Record<string, number> = { all: contacts.length };
    for (const s of STATUS_OPTIONS) acc[s] = 0;
    for (const c of contacts) acc[c.status] = (acc[c.status] ?? 0) + 1;
    return acc;
  }, [contacts]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Network</h1>
          <p className="mt-1 text-sm text-slate-500">
            Your outreach CRM. Statuses update automatically when you act on connection requests.
          </p>
        </div>
        <button className="btn-primary" onClick={() => setShowAdd((s) => !s)}>
          {showAdd ? "Close" : "Add contact"}
        </button>
      </div>

      {showAdd && <AddContactForm onAdded={load} />}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select
          className="input max-w-[10rem]"
          value={filter}
          onChange={(e) => setFilter(e.target.value as ContactStatus | "all")}
        >
          <option value="all">All ({counts.all})</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s} ({counts[s] ?? 0})
            </option>
          ))}
        </select>
        <input
          className="input max-w-xs"
          placeholder="Search name, company, tag…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : filtered.length === 0 ? (
        <div className="card p-10 text-center text-sm text-slate-500">
          No contacts yet. People become contacts automatically when connection requests are
          generated, or add them manually above.
        </div>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Company / Location</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Tags</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{c.name}</div>
                    <div className="text-xs text-slate-500">{c.headline}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <div>{c.company || "—"}</div>
                    <div className="text-xs text-slate-500">{c.location}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-1">
                      <ContactStatusBadge status={c.status} />
                      <select
                        className="mt-1 rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
                        value={c.status}
                        onChange={(e) => setStatus(c.id, e.target.value as ContactStatus)}
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.tags.map((t) => (
                        <span key={t} className="badge bg-slate-100 text-slate-600">
                          {t}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {c.profileUrl && (
                        <a
                          className="text-brand-600 hover:underline"
                          href={c.profileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Profile ↗
                        </a>
                      )}
                      <button
                        className="text-rose-500 hover:underline"
                        onClick={() => remove(c.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AddContactForm({ onAdded }: { onAdded: () => void }) {
  const [form, setForm] = useState({
    name: "",
    headline: "",
    company: "",
    location: "",
    profileUrl: "",
    tags: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!form.name.trim()) {
      setError("Name is required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiSend("/api/contacts", "POST", {
        name: form.name.trim(),
        headline: form.headline.trim() || undefined,
        company: form.company.trim() || undefined,
        location: form.location.trim() || undefined,
        profileUrl: form.profileUrl.trim() || undefined,
        tags: form.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      });
      setForm({ name: "", headline: "", company: "", location: "", profileUrl: "", tags: "" });
      onAdded();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to add");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
      {(
        [
          ["name", "Name *"],
          ["headline", "Headline"],
          ["company", "Company"],
          ["location", "Location"],
          ["profileUrl", "LinkedIn profile URL"],
          ["tags", "Tags (comma separated)"],
        ] as const
      ).map(([key, label]) => (
        <div key={key}>
          <label className="label">{label}</label>
          <input
            className="input"
            value={form[key]}
            onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          />
        </div>
      ))}
      {error && <p className="text-sm text-rose-600 sm:col-span-2">{error}</p>}
      <div className="sm:col-span-2">
        <button className="btn-primary" onClick={submit} disabled={saving}>
          {saving ? "Saving…" : "Save contact"}
        </button>
      </div>
    </div>
  );
}
