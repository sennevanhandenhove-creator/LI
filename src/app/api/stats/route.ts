import { handle, ok } from "@/lib/api";
import { countUnconsumedCandidates, listContacts, statsForWeek } from "@/lib/repo";
import type { ContactStatus } from "@/lib/types";
import { currentWeek } from "@/lib/week";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const contacts = listContacts();
    const byStatus = contacts.reduce<Record<string, number>>((acc, c) => {
      acc[c.status] = (acc[c.status] ?? 0) + 1;
      return acc;
    }, {});

    const statuses: ContactStatus[] = [
      "new",
      "queued",
      "connect_sent",
      "connected",
      "nurturing",
      "skipped",
    ];
    for (const s of statuses) byStatus[s] = byStatus[s] ?? 0;

    return ok({
      week: currentWeek(),
      weekStats: statsForWeek(currentWeek()),
      contacts: { total: contacts.length, byStatus },
      pendingCandidates: countUnconsumedCandidates(),
    });
  });
}
