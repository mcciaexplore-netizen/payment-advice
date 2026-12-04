import { NextRequest } from "next/server";
import { idSchema, json, recordUserAudit, requireUserManagement } from "@/lib/user-management/route-helpers";

export const runtime = "nodejs";

/** Sets a new temporary password for a login that has forgotten theirs. The
 * password is stored only as a hash and never written to the audit log. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireUserManagement();
  if ("response" in gate) return gate.response;
  const { context } = gate;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return json({ error: "This login no longer exists." }, 404);
  const result = await context.service.resetPassword(id.data, await req.json().catch(() => null));
  if (!result.ok) return json({ error: result.error, code: result.code }, result.status);
  const user = await context.store.get(id.data);
  if (user) await recordUserAudit(context, req, "USER_PASSWORD_RESET", user);
  return json({ ok: true });
}
