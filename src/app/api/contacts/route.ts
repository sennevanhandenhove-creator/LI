import { handle, ok } from "@/lib/api";
import { listContacts, upsertContact } from "@/lib/repo";
import { manualContactSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => ok({ contacts: listContacts() }));
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = await req.json();
    const input = manualContactSchema.parse(body);
    const contact = upsertContact({
      name: input.name,
      headline: input.headline,
      company: input.company,
      location: input.location,
      profileUrl: input.profileUrl,
      tags: input.tags,
      notes: input.notes,
      source: "manual",
    });
    return ok({ contact }, { status: 201 });
  });
}
