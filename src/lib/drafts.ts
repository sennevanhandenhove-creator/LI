import { CONNECTION_NOTE_LIMIT } from "./constants";
import { chat, llmConfigured } from "./llm";
import type { Candidate, Settings } from "./types";
import type { MatchResult } from "./targeting";

export { CONNECTION_NOTE_LIMIT };

interface DraftContext {
  candidate: Candidate;
  match: MatchResult;
  settings: Settings;
}

function firstName(fullName: string): string {
  const n = fullName.trim().split(/\s+/)[0];
  return n && n.length > 1 ? n : "there";
}

function topicPhrase(match: MatchResult, candidate: Candidate): string {
  if (match.matchedKeywords.length > 0) return match.matchedKeywords[0];
  if (candidate.company) return `what's happening at ${candidate.company}`;
  return "this";
}

/* ----------------------------------------------------------------------------
 * Comment drafting
 * -------------------------------------------------------------------------- */

export async function draftComment(ctx: DraftContext): Promise<string> {
  const { candidate, settings } = ctx;
  if (settings.llmEnabled && llmConfigured()) {
    const system =
      "You are a LinkedIn engagement assistant that writes short, thoughtful, human comments. " +
      "Rules: 1-3 sentences, no hashtags, no emojis unless clearly natural, no generic praise " +
      "like 'Great post!'. Add one specific insight or a genuine question. Never sound like a bot. " +
      `Match this voice: ${settings.profile.voice || "warm, concise, specific"}.`;
    const user =
      `Write a comment reacting to this LinkedIn post by ${candidate.name || "the author"}` +
      `${candidate.headline ? ` (${candidate.headline})` : ""}.\n\nPOST:\n"""${candidate.text}"""\n\n` +
      "Return only the comment text.";
    const out = await chat({ system, user, temperature: 0.75, maxTokens: 160 });
    if (out) return sanitizeOneLine(out);
  }
  return templateComment(ctx);
}

function templateComment(ctx: DraftContext): string {
  const { candidate, match } = ctx;
  const topic = topicPhrase(match, candidate);
  const author = firstName(candidate.name);

  const openers = [
    `Really useful framing here, ${author}.`,
    `This resonates, ${author}.`,
    `Appreciate you sharing this, ${author}.`,
    `Strong point on ${topic}.`,
  ];
  const middles = [
    `The part about ${topic} matches what we're seeing on the ground.`,
    `We've been wrestling with ${topic} recently, so the timing is spot on.`,
    `The trade-offs around ${topic} rarely get discussed this clearly.`,
    `I think ${topic} is exactly where teams are underinvesting right now.`,
  ];
  const questions = [
    `How are you measuring impact so far?`,
    `Curious what tooling you'd recommend to get started?`,
    `What surprised you most while working through it?`,
    `Would love to hear how this plays out over the next quarter.`,
  ];

  const seed = hashString(candidate.id || candidate.text);
  const opener = openers[seed % openers.length];
  const middle = middles[(seed >> 2) % middles.length];
  const question = questions[(seed >> 4) % questions.length];
  return `${opener} ${middle} ${question}`;
}

/* ----------------------------------------------------------------------------
 * Connection note drafting
 * -------------------------------------------------------------------------- */

export async function draftConnectionNote(ctx: DraftContext): Promise<string> {
  const { candidate, match, settings } = ctx;
  const commonGround = match.matchedAudiences[0] ?? candidate.company ?? "your work";

  if (settings.llmEnabled && llmConfigured()) {
    const system =
      "You write concise, warm LinkedIn connection notes under 280 characters. " +
      "No flattery, no sales pitch. Reference specific common ground and keep it human. " +
      `Voice: ${settings.profile.voice || "warm, concise, specific"}.` +
      (settings.profile.name ? ` You are ${settings.profile.name}.` : "");
    const user =
      `Write a connection request note to ${candidate.name || "this person"}` +
      `${candidate.headline ? `, ${candidate.headline}` : ""}` +
      `${candidate.company ? ` at ${candidate.company}` : ""}` +
      `${candidate.location ? ` in ${candidate.location}` : ""}.\n` +
      `Common ground / reason to connect: ${match.matchedAudiences.join(", ") || commonGround}.\n` +
      "Return only the note text, under 280 characters.";
    const out = await chat({ system, user, temperature: 0.7, maxTokens: 140 });
    if (out) return clamp(sanitizeOneLine(out), CONNECTION_NOTE_LIMIT);
  }
  return clamp(templateConnectionNote(ctx, commonGround), CONNECTION_NOTE_LIMIT);
}

function templateConnectionNote(ctx: DraftContext, commonGround: string): string {
  const { candidate, settings } = ctx;
  const author = firstName(candidate.name);
  const me = settings.profile.name ? ` I'm ${settings.profile.name}.` : "";

  const reasons: string[] = [];
  if (candidate.company) reasons.push(`I follow the work coming out of ${candidate.company}`);
  if (candidate.location) reasons.push(`I'm building my network across ${candidate.location}`);
  if (reasons.length === 0) reasons.push(`I really value connecting around ${commonGround}`);

  const reason = reasons[hashString(candidate.id || candidate.name) % reasons.length];
  return `Hi ${author},${me} ${reason} and would love to stay connected and swap notes. No agenda — always glad to learn from peers in the space.`;
}

/* ----------------------------------------------------------------------------
 * Helpers
 * -------------------------------------------------------------------------- */

function sanitizeOneLine(text: string): string {
  return text
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .replace(/\s+\n/g, "\n")
    .trim();
}

function clamp(text: string, max: number): string {
  if (text.length <= max) return text;
  const truncated = text.slice(0, max - 1);
  const lastSpace = truncated.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? truncated.slice(0, lastSpace) : truncated).trim()}…`;
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}
