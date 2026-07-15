import { handle, ok } from "@/lib/api";
import { generateWeeklyQueue } from "@/lib/generate";
import { countUnconsumedCandidates, getSettings } from "@/lib/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/generate
// Builds (or tops up) the current week's queue from unconsumed candidates.
// This endpoint is safe to call on a weekly schedule (e.g. from cron) to fully
// automate queue creation; a human still reviews the result in the app.
export async function POST() {
  return handle(async () => {
    const settings = getSettings();
    const result = await generateWeeklyQueue(settings);
    return ok({ result, remainingCandidates: countUnconsumedCandidates() });
  });
}
