import { NextRequest } from "next/server";
import { json, recordUserAudit, requireUserManagement } from "@/lib/user-management/route-helpers";
import { BRANCH_CHOICES, DEPARTMENT_CHOICES } from "@/lib/user-management/types";

export const runtime = "nodejs";

/** The Users screen's data: every login (never a password or hash), the
 * choices its forms offer, and whether this is the real list or the preview. */
export async function GET() {
  const gate = await requireUserManagement();
  if ("response" in gate) return gate.response;
  const { context } = gate;
  const [users, authorities] = await Promise.all([context.service.list(), context.store.authorities()]);
  return json({ mode: context.mode, currentUserId: context.actor.adminUserId, users, authorities, branches: BRANCH_CHOICES, departments: DEPARTMENT_CHOICES });
}

/** Adds a login with a temporary password the administrator chose. */
export async function POST(req: NextRequest) {
  const gate = await requireUserManagement();
  if ("response" in gate) return gate.response;
  const { context } = gate;
  const result = await context.service.create(await req.json().catch(() => null));
  if (!result.ok) return json({ error: result.error, code: result.code }, result.status);
  await recordUserAudit(context, req, "USER_CREATED", result.value, { access: result.value.grants.map((grant) => grant.role) });
  return json({ user: result.value }, 201);
}
