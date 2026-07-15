"use client";

import { useCallback, useEffect, useState } from "react";
import { apiGet, apiSend } from "@/lib/client";
import type { CandidateKind } from "@/lib/types";

interface RawCandidate {
  kind: CandidateKind;
  name: string;
  headline: string;
  company: string;
  location: string;
  url: string;
  text: string;
  source: string;
}

const PLACEHOLDERS: Record<CandidateKind, string> = {
  person:
    "Marie Dubois | Network Architect at Cisco | Cisco | Brussels, Belgium | https://linkedin.com/in/…\nTom Peeters | Observability Lead | Splunk | Antwerp, Belgium | https://linkedin.com/in/…",
  post:
    "Marie Dubois | Cisco | Brussels, Belgium | https://linkedin.com/feed/update/… | Our SASE migration finally clicked. The biggest lesson was unifying networking and security teams…",
};

const FORMAT_HINTS: Record<CandidateKind, string> = {
  person: "One person per line:  Name | Headline | Company | Location | Profile URL",
  post: "One post per line:  Author | Company | Location | Post URL | Post text",
};

// Parses a single pipe-delimited line into a candidate. Only `name` is required;
// everything else is optional so partial data still imports cleanly.
function parseLine(line: string, kind: CandidateKind): RawCandidate | null {
  const parts = line.split("|").map((p) => p.trim());
  if (parts.length === 0 || !parts[0]) return null;

  if (kind === "person") {
    const [name, headline = "", company = "", location = "", url = ""] = parts;
    return { kind, name, headline, company, location, url, text: "", source: "import" };
  }
  const [name, company = "", location = "", url = "", ...rest] = parts;
  return {
    kind,
    name,
    headline: "",
    company,
    location,
    url,
    text: rest.join(" | ").trim(),
    source: "import",
  };
}

export function ImportBoard() {
  const [kind, setKind] = useState<CandidateKind>("person");
  const [raw, setRaw] = useState("");
  const [pending, setPending] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await apiGet<{ pending: number }>("/api/import");
      setPending(res.pending);
    } catch {
      /* non-fatal */
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const parsedCount = raw
    .split("\n")
    .map((l) => parseLine(l, kind))
    .filter(Boolean).length;

  const loadDemo = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiSend<{ added: number }>("/api/import?demo=1", "POST");
      setMessage(`Loaded ${res.added} demo candidates. Head to “This Week” and generate your queue.`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load demo");
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    const candidates = raw
      .split("\n")
      .map((l) => parseLine(l, kind))
      .filter((c): c is RawCandidate => c !== null);

    if (candidates.length === 0) {
      setError("Nothing to import — add at least one line.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiSend<{ added: number }>("/api/import", "POST", { candidates });
      setMessage(`Imported ${res.added} ${kind === "person" ? "people" : "posts"}.`);
      setRaw("");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to import");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Import candidates</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Bring your own candidates — for example, an export from LinkedIn Sales Navigator, a list
          of posts worth engaging with, or people you met at an event. The co-pilot scores them
          against your targets and drafts your engagement. Nothing is scraped from LinkedIn.
        </p>
        {pending !== null && (
          <p className="mt-2 text-sm font-medium text-brand-700">
            {pending} candidate{pending === 1 ? "" : "s"} waiting to be turned into a queue.
          </p>
        )}
      </div>

      <div className="card p-5">
        <h2 className="text-base font-semibold text-slate-900">Just exploring?</h2>
        <p className="mt-1 text-sm text-slate-500">
          Load a small illustrative dataset (Belgium, Luxembourg, Cisco &amp; Splunk personas) to
          see how the weekly workflow feels.
        </p>
        <button className="btn-ghost mt-3" onClick={loadDemo} disabled={busy}>
          Load demo candidates
        </button>
      </div>

      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1">
            {(["person", "post"] as CandidateKind[]).map((k) => (
              <button
                key={k}
                onClick={() => setKind(k)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  kind === k ? "bg-slate-900 text-white" : "bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {k === "person" ? "People" : "Posts"}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500">{parsedCount} line(s) detected</span>
        </div>

        <p className="mt-3 text-xs text-slate-500">{FORMAT_HINTS[kind]}</p>
        <textarea
          className="input mt-2 min-h-[180px] resize-y font-mono text-xs"
          placeholder={PLACEHOLDERS[kind]}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
        />

        {message && (
          <div className="mt-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800">
            {message}
          </div>
        )}
        {error && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="mt-4 flex gap-2">
          <button className="btn-primary" onClick={submit} disabled={busy || parsedCount === 0}>
            {busy ? "Importing…" : `Import ${parsedCount || ""} ${kind === "person" ? "people" : "posts"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
