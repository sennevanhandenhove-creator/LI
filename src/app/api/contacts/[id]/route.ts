import { handle, notFound, ok } from "@/lib/api";
import { deleteContact, getContact, updateContactFields } from "@/lib/repo";
import { contactUpdateSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const body = await req.json();
    const fields = contactUpdateSchema.parse(body);
    const updated = updateContactFields(id, fields);
    if (!updated) return notFound("Contact not found");
    return ok({ contact: updated });
  });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    if (!getContact(id)) return notFound("Contact not found");
    deleteContact(id);
    return ok({ deleted: true });
  });
}
