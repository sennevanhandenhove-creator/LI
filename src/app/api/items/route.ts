import { handle, ok } from "@/lib/api";
import { listActionItemsForWeek, listWeeks, statsForWeek } from "@/lib/repo";
import { currentWeek } from "@/lib/week";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    const week = url.searchParams.get("week") || currentWeek();
    return ok({
      week,
      items: listActionItemsForWeek(week),
      stats: statsForWeek(week),
      weeks: listWeeks(),
    });
  });
}
