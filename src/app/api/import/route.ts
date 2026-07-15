import { handle, ok } from "@/lib/api";
import { addCandidates, countUnconsumedCandidates } from "@/lib/repo";
import { seedDemoCandidates } from "@/lib/seed";
import { importSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    if (url.searchParams.get("demo") === "1") {
      const added = seedDemoCandidates();
      return ok({ added, pending: countUnconsumedCandidates(), demo: true });
    }

    const body = await req.json();
    const { candidates } = importSchema.parse(body);
    const added = addCandidates(candidates);
    return ok({ added, pending: countUnconsumedCandidates() });
  });
}

export async function GET() {
  return handle(async () => ok({ pending: countUnconsumedCandidates() }));
}
