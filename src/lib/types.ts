// Shared domain types for the LinkedIn co-pilot.

export type AudienceType = "location" | "company" | "keyword";

export interface Audience {
  id: string;
  label: string;
  type: AudienceType;
  value: string;
  enabled: boolean;
}

export interface WeeklyCaps {
  likes: number;
  comments: number;
  connects: number;
}

export interface Profile {
  name: string;
  headline: string;
  about: string;
  voice: string;
}

export interface Settings {
  profile: Profile;
  audiences: Audience[];
  keywords: string[];
  caps: WeeklyCaps;
  llmEnabled: boolean;
}

export type CandidateKind = "post" | "person";

export interface Candidate {
  id: string;
  kind: CandidateKind;
  name: string;
  headline: string;
  company: string;
  location: string;
  url: string;
  text: string;
  source: string;
  importedAt: string;
  consumed: boolean;
}

export type ContactStatus =
  | "new"
  | "queued"
  | "connect_sent"
  | "connected"
  | "nurturing"
  | "skipped";

export interface Contact {
  id: string;
  name: string;
  headline: string;
  company: string;
  location: string;
  profileUrl: string;
  status: ContactStatus;
  tags: string[];
  source: string;
  notes: string;
  score: number;
  createdAt: string;
  updatedAt: string;
  lastActionAt: string | null;
}

export type ActionKind = "like" | "comment" | "connect";
export type ActionStatus = "pending" | "approved" | "rejected" | "done";

export interface ActionItem {
  id: string;
  weekOf: string; // ISO date (Monday) of the review week
  kind: ActionKind;
  contactId: string | null;
  targetName: string;
  targetHeadline: string;
  targetCompany: string;
  targetLocation: string;
  sourceUrl: string;
  context: string;
  draft: string;
  score: number;
  matchedAudiences: string[];
  status: ActionStatus;
  createdAt: string;
  decidedAt: string | null;
  actedAt: string | null;
}

export interface WeekStats {
  weekOf: string;
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  done: number;
  byKind: Record<ActionKind, { total: number; done: number }>;
}
