import { NextRequest } from "next/server";
import { idSchema, json, recordUserAudit, requireUserManagement } from "@/lib/user-management/route-helpers";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

/** Changes a login's name, email, access or on/off state (not its password). */
export async function PATCH(req: NextRequest, { params }: Params) {
  const gate = await requireUserManagement();
  if ("response" in gate) return gate.response;
  const { context } = gate;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return json({ error: "This login no longer exists." }, 404);
  const body = await req.json().catch(() => null);
  const result = await context.service.update(context.actor.adminUserId, id.data, body);
  if (!result.ok) return json({ error: result.error, code: result.code }, result.status);
  const changed = body && typeof body === "object" ? Object.keys(body) : [];
  await recordUserAudit(context, req, "USER_UPDATED", result.value, { changed, access: result.value.grants.map((grant) => grant.role), isActive: result.value.isActive });
  return json({ user: result.value });
}

/** Deletes a login. Refused for yourself, for the last all-access
 * administrator, and for anyone who has issued Cash Receipts (switch those off). */
export async function DELETE(req: NextRequest, { params }: Params) {
  const gate = await requireUserManagement();
  if ("response" in gate) return gate.response;
  const { context } = gate;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return json({ error: "This login no longer exists." }, 404);
  const result = await context.service.remove(context.actor.adminUserId, id.data);
  if (!result.ok) return json({ error: result.error, code: result.code }, result.status);
  await recordUserAudit(context, req, "USER_DELETED", result.value);
  return json({ ok: true });
}
