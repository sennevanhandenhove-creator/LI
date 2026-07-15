import { handle, notFound, ok } from "@/lib/api";
import { getActionItem, updateActionItem, updateContactFields } from "@/lib/repo";
import { itemUpdateSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const body = await req.json();
    const fields = itemUpdateSchema.parse(body);

    const existing = getActionItem(id);
    if (!existing) return notFound("Item not found");

    const updated = updateActionItem(id, fields);
    if (!updated) return notFound("Item not found");

    // When a connection request is marked done, reflect it in the CRM so the
    // contact's lifecycle stays in sync automatically.
    if (fields.status === "done" && updated.kind === "connect" && updated.contactId) {
      updateContactFields(updated.contactId, {
        status: "connect_sent",
        markActedNow: true,
      });
    }

    return ok({ item: updated });
  });
}
