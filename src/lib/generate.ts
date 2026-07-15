import { draftComment, draftConnectionNote } from "./drafts";
import {
  addActionItems,
  findContactByProfileUrl,
  listActionItemsForWeek,
  listUnconsumedCandidates,
  markCandidatesConsumed,
  upsertContact,
  type NewActionItem,
} from "./repo";
import { scoreCandidate } from "./targeting";
import type { ActionKind, Candidate, Settings } from "./types";
import { currentWeek } from "./week";

export interface GenerationResult {
  weekOf: string;
  created: Record<ActionKind, number>;
  candidatesConsidered: number;
  candidatesConsumed: number;
  skipped: number;
}

const COMMENT_SCORE_FLOOR = 40; // at least one audience match, roughly.

// Turns raw candidates into a scored, de-duplicated, drafted weekly queue.
// This is the "automate as much as possible" core: research synthesis, scoring,
// dedupe, and drafting all happen here. The human only reviews the output.
export async function generateWeeklyQueue(settings: Settings): Promise<GenerationResult> {
  const weekOf = currentWeek();
  const candidates = listUnconsumedCandidates();

  const existing = listActionItemsForWeek(weekOf);
  const usedUrls = new Set(
    existing.filter((i) => i.status !== "rejected").map((i) => normalizeUrl(i.sourceUrl)),
  );

  const remaining: Record<ActionKind, number> = {
    like: cap(settings.caps.likes, existing, "like"),
    comment: cap(settings.caps.comments, existing, "comment"),
    connect: cap(settings.caps.connects, existing, "connect"),
  };

  const scored = candidates
    .map((candidate) => ({ candidate, match: scoreCandidate(candidate, settings) }))
    .filter(({ match }) => match.matchedAudiences.length > 0 || match.matchedKeywords.length > 0)
    .sort((a, b) => b.match.score - a.match.score);

  const created: Record<ActionKind, number> = { like: 0, comment: 0, connect: 0 };
  const newItems: NewActionItem[] = [];
  const consumedIds: string[] = [];
  let skipped = 0;

  for (const { candidate, match } of scored) {
    const url = normalizeUrl(candidate.url);
    consumedIds.push(candidate.id);

    if (candidate.kind === "post") {
      let usedThisPost = false;

      if (remaining.like > 0 && !usedUrls.has(url)) {
        newItems.push(baseItem(weekOf, "like", candidate, match, ""));
        remaining.like -= 1;
        created.like += 1;
        usedThisPost = true;
      }

      const commentWorthy =
        match.matchedAudiences.length > 0 ||
        match.score >= COMMENT_SCORE_FLOOR ||
        match.matchedKeywords.length >= 2;

      if (remaining.comment > 0 && commentWorthy && candidate.text.trim().length > 0) {
        const draft = await draftComment({ candidate, match, settings });
        newItems.push(baseItem(weekOf, "comment", candidate, match, draft));
        remaining.comment -= 1;
        created.comment += 1;
        usedThisPost = true;
      }

      if (usedThisPost && url) usedUrls.add(url);
      else if (!usedThisPost) skipped += 1;
      continue;
    }

    // People → connection requests (only if genuinely on-target).
    if (match.matchedAudiences.length === 0) {
      skipped += 1;
      continue;
    }

    const existingContact = candidate.url ? findContactByProfileUrl(candidate.url) : null;
    if (
      existingContact &&
      ["connect_sent", "connected", "skipped"].includes(existingContact.status)
    ) {
      skipped += 1;
      continue;
    }

    if (remaining.connect <= 0) {
      skipped += 1;
      continue;
    }

    const contact = upsertContact({
      id: existingContact?.id,
      name: candidate.name,
      headline: candidate.headline,
      company: candidate.company,
      location: candidate.location,
      profileUrl: candidate.url,
      status: "queued",
      tags: match.matchedAudiences,
      source: candidate.source || "generated",
      score: match.score,
    });

    const draft = await draftConnectionNote({ candidate, match, settings });
    const item = baseItem(weekOf, "connect", candidate, match, draft);
    item.contactId = contact.id;
    newItems.push(item);
    remaining.connect -= 1;
    created.connect += 1;
  }

  if (newItems.length > 0) addActionItems(newItems);
  if (consumedIds.length > 0) markCandidatesConsumed(consumedIds);

  return {
    weekOf,
    created,
    candidatesConsidered: scored.length,
    candidatesConsumed: consumedIds.length,
    skipped,
  };
}

function baseItem(
  weekOf: string,
  kind: ActionKind,
  candidate: Candidate,
  match: { score: number; matchedAudiences: string[] },
  draft: string,
): NewActionItem {
  return {
    weekOf,
    kind,
    contactId: null,
    targetName: candidate.name,
    targetHeadline: candidate.headline,
    targetCompany: candidate.company,
    targetLocation: candidate.location,
    sourceUrl: candidate.url,
    context: candidate.text,
    draft,
    score: match.score,
    matchedAudiences: match.matchedAudiences,
  };
}

function cap(
  configured: number,
  existing: { kind: ActionKind; status: string }[],
  kind: ActionKind,
): number {
  const used = existing.filter((i) => i.kind === kind && i.status !== "rejected").length;
  return Math.max(0, configured - used);
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/$/, "").toLowerCase();
}
