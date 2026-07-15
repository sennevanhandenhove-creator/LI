import { handle, ok } from "@/lib/api";
import { llmConfigured } from "@/lib/llm";
import { getSettings, saveSettings } from "@/lib/repo";
import { settingsSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    return ok({ settings: getSettings(), llmAvailable: llmConfigured() });
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const body = await req.json();
    const parsed = settingsSchema.parse(body);
    const saved = saveSettings(parsed);
    return ok({ settings: saved, llmAvailable: llmConfigured() });
  });
}
