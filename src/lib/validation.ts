import { z } from "zod";

export const audienceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(80),
  type: z.enum(["location", "company", "keyword"]),
  value: z.string().min(1).max(120),
  enabled: z.boolean(),
});

export const settingsSchema = z.object({
  profile: z.object({
    name: z.string().max(120),
    headline: z.string().max(220),
    about: z.string().max(2000),
    voice: z.string().max(1000),
  }),
  audiences: z.array(audienceSchema).max(50),
  keywords: z.array(z.string().min(1).max(60)).max(100),
  caps: z.object({
    likes: z.number().int().min(0).max(200),
    comments: z.number().int().min(0).max(100),
    connects: z.number().int().min(0).max(100),
  }),
  llmEnabled: z.boolean(),
});

const contactStatus = z.enum([
  "new",
  "queued",
  "connect_sent",
  "connected",
  "nurturing",
  "skipped",
]);

export const contactUpdateSchema = z
  .object({
    status: contactStatus.optional(),
    notes: z.string().max(4000).optional(),
    tags: z.array(z.string().max(60)).max(30).optional(),
    markActedNow: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No fields to update" });

export const itemUpdateSchema = z
  .object({
    status: z.enum(["pending", "approved", "rejected", "done"]).optional(),
    draft: z.string().max(4000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No fields to update" });

const candidateSchema = z.object({
  kind: z.enum(["post", "person"]),
  name: z.string().max(160).default(""),
  headline: z.string().max(300).default(""),
  company: z.string().max(160).default(""),
  location: z.string().max(160).default(""),
  url: z.string().max(500).default(""),
  text: z.string().max(6000).default(""),
  source: z.string().max(80).default("import"),
});

export const importSchema = z.object({
  candidates: z.array(candidateSchema).min(1).max(500),
});

export const manualContactSchema = z.object({
  name: z.string().min(1).max(160),
  headline: z.string().max(300).optional(),
  company: z.string().max(160).optional(),
  location: z.string().max(160).optional(),
  profileUrl: z.string().max(500).optional(),
  tags: z.array(z.string().max(60)).max(30).optional(),
  notes: z.string().max(4000).optional(),
});
