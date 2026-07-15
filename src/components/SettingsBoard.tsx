"use client";

import { useCallback, useEffect, useState } from "react";
import { apiGet, apiSend } from "@/lib/client";
import type { Audience, AudienceType, Settings } from "@/lib/types";

interface SettingsResponse {
  settings: Settings;
  llmAvailable: boolean;
}

function newAudience(): Audience {
  return {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    label: "",
    type: "company",
    value: "",
    enabled: true,
  };
}

export function SettingsBoard() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [llmAvailable, setLlmAvailable] = useState(false);
  const [keywordsText, setKeywordsText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<SettingsResponse>("/api/settings");
      setSettings(res.settings);
      setLlmAvailable(res.llmAvailable);
      setKeywordsText(res.settings.keywords.join(", "));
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

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    const payload: Settings = {
      ...settings,
      keywords: keywordsText
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean),
    };
    try {
      const res = await apiSend<SettingsResponse>("/api/settings", "PUT", payload);
      setSettings(res.settings);
      setLlmAvailable(res.llmAvailable);
      setMessage("Targeting saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return <p className="text-sm text-slate-500">Loading…</p>;
  }

  const update = (patch: Partial<Settings>) => setSettings((s) => (s ? { ...s, ...patch } : s));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Targeting</h1>
          <p className="mt-1 text-sm text-slate-500">
            Define who you want to reach and how the co-pilot should sound.
          </p>
        </div>
        <button className="btn-primary" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>

      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Audiences */}
      <section className="card p-5">
        <h2 className="text-base font-semibold text-slate-900">Audiences</h2>
        <p className="mt-1 text-sm text-slate-500">
          Candidates matching an enabled audience are prioritized. Company matches (like Cisco or
          Splunk) score highest.
        </p>
        <div className="mt-4 space-y-2">
          {settings.audiences.map((aud, idx) => (
            <div key={aud.id} className="flex flex-wrap items-center gap-2">
              <input
                className="input max-w-[10rem]"
                placeholder="Label"
                value={aud.label}
                onChange={(e) => {
                  const audiences = [...settings.audiences];
                  audiences[idx] = { ...aud, label: e.target.value };
                  update({ audiences });
                }}
              />
              <select
                className="input max-w-[9rem]"
                value={aud.type}
                onChange={(e) => {
                  const audiences = [...settings.audiences];
                  audiences[idx] = { ...aud, type: e.target.value as AudienceType };
                  update({ audiences });
                }}
              >
                <option value="location">Location</option>
                <option value="company">Company</option>
                <option value="keyword">Keyword</option>
              </select>
              <input
                className="input min-w-[10rem] flex-1"
                placeholder="Match value (e.g. Belgium)"
                value={aud.value}
                onChange={(e) => {
                  const audiences = [...settings.audiences];
                  audiences[idx] = { ...aud, value: e.target.value };
                  update({ audiences });
                }}
              />
              <label className="flex items-center gap-1.5 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={aud.enabled}
                  onChange={(e) => {
                    const audiences = [...settings.audiences];
                    audiences[idx] = { ...aud, enabled: e.target.checked };
                    update({ audiences });
                  }}
                />
                On
              </label>
              <button
                className="text-rose-500 hover:underline"
                onClick={() =>
                  update({ audiences: settings.audiences.filter((_, i) => i !== idx) })
                }
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <button
          className="btn-ghost mt-3"
          onClick={() => update({ audiences: [...settings.audiences, newAudience()] })}
        >
          Add audience
        </button>
      </section>

      {/* Keywords */}
      <section className="card p-5">
        <h2 className="text-base font-semibold text-slate-900">Topic keywords</h2>
        <p className="mt-1 text-sm text-slate-500">
          Comma-separated. Posts and profiles mentioning these get a relevance boost.
        </p>
        <textarea
          className="input mt-3 min-h-[70px] resize-y"
          value={keywordsText}
          onChange={(e) => setKeywordsText(e.target.value)}
        />
      </section>

      {/* Weekly caps */}
      <section className="card p-5">
        <h2 className="text-base font-semibold text-slate-900">Weekly volume</h2>
        <p className="mt-1 text-sm text-slate-500">
          Caps per week keep your activity human and safe. The queue never exceeds these.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {(
            [
              ["likes", "Likes"],
              ["comments", "Comments"],
              ["connects", "Connections"],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <label className="label">{label}</label>
              <input
                type="number"
                min={0}
                className="input"
                value={settings.caps[key]}
                onChange={(e) =>
                  update({
                    caps: { ...settings.caps, [key]: Math.max(0, Number(e.target.value) || 0) },
                  })
                }
              />
            </div>
          ))}
        </div>
      </section>

      {/* Voice / profile */}
      <section className="card p-5">
        <h2 className="text-base font-semibold text-slate-900">Your voice</h2>
        <p className="mt-1 text-sm text-slate-500">
          Used when drafting comments and connection notes so they sound like you.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Your name</label>
            <input
              className="input"
              value={settings.profile.name}
              onChange={(e) => update({ profile: { ...settings.profile, name: e.target.value } })}
            />
          </div>
          <div>
            <label className="label">Your headline</label>
            <input
              className="input"
              value={settings.profile.headline}
              onChange={(e) =>
                update({ profile: { ...settings.profile, headline: e.target.value } })
              }
            />
          </div>
        </div>
        <div className="mt-4">
          <label className="label">Tone &amp; voice guidance</label>
          <textarea
            className="input min-h-[90px] resize-y"
            value={settings.profile.voice}
            onChange={(e) => update({ profile: { ...settings.profile, voice: e.target.value } })}
          />
        </div>
      </section>

      {/* AI drafting */}
      <section className="card p-5">
        <h2 className="text-base font-semibold text-slate-900">AI drafting</h2>
        <p className="mt-1 text-sm text-slate-500">
          When enabled and an API key is configured, drafts are written by an LLM. Otherwise the
          co-pilot uses built-in templates — it always works.
        </p>
        <div className="mt-3 flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={settings.llmEnabled}
              onChange={(e) => update({ llmEnabled: e.target.checked })}
            />
            Use AI drafting when available
          </label>
          <span
            className={`badge ${
              llmAvailable ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
            }`}
          >
            {llmAvailable ? "API key detected" : "No API key — using templates"}
          </span>
        </div>
      </section>
    </div>
  );
}
