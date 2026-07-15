import type { Audience, Candidate, Settings } from "./types";

export interface MatchResult {
  score: number;
  matchedAudiences: string[];
  matchedKeywords: string[];
}

function haystack(candidate: Candidate): string {
  return [
    candidate.name,
    candidate.headline,
    candidate.company,
    candidate.location,
    candidate.text,
  ]
    .join(" \n ")
    .toLowerCase();
}

function audienceHits(candidate: Candidate, audience: Audience): boolean {
  const value = audience.value.trim().toLowerCase();
  if (!value) return false;

  if (audience.type === "location") {
    return (
      candidate.location.toLowerCase().includes(value) ||
      haystack(candidate).includes(value)
    );
  }
  if (audience.type === "company") {
    return (
      candidate.company.toLowerCase().includes(value) ||
      haystack(candidate).includes(value)
    );
  }
  // keyword-type audience
  return haystack(candidate).includes(value);
}

// Scores a candidate against the configured targeting. Higher is better.
// Audience matches (Belgium/Luxembourg/Cisco/Splunk) are weighted heavily so
// on-target people and posts always float to the top of the weekly queue.
export function scoreCandidate(candidate: Candidate, settings: Settings): MatchResult {
  const matchedAudiences: string[] = [];
  let score = 0;

  for (const audience of settings.audiences) {
    if (!audience.enabled) continue;
    if (audienceHits(candidate, audience)) {
      matchedAudiences.push(audience.label);
      score += audience.type === "company" ? 45 : 40;
    }
  }

  const text = haystack(candidate);
  const matchedKeywords: string[] = [];
  for (const keyword of settings.keywords) {
    const k = keyword.trim().toLowerCase();
    if (k && text.includes(k)) {
      matchedKeywords.push(keyword);
      score += 8;
    }
  }

  // A little signal for richer posts: more substance is more comment-worthy.
  if (candidate.kind === "post" && candidate.text.length > 220) score += 6;

  // Slight preference for people we can act on directly.
  if (candidate.url) score += 4;

  return { score, matchedAudiences, matchedKeywords };
}
