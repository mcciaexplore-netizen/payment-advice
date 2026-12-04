import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { auditLog } from "@/lib/db/schema";
import { resolveUserManagement, type UserManagementContext } from "./context";

const NO_STORE = { "Cache-Control": "private, no-store" };

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

/** The login a route acts on, from its URL: must look like an id, otherwise it is simply not there. */
export const idSchema = z.string().uuid();

/** The shared start of every Users route: who is asking, and may they. */
export async function requireUserManagement(): Promise<{ context: UserManagementContext } | { response: NextResponse }> {
  const access = await resolveUserManagement();
  return access.ok ? { context: access.context } : { response: json({ error: access.error }, access.status) };
}

/** A permanent record of who changed which login, in the same audit log as
 * password changes. Kept only for the real logins (the preview changes nothing
 * real), and it never carries a password or hash. */
export async function recordUserAudit(
  context: UserManagementContext,
  req: NextRequest,
  action: "USER_CREATED" | "USER_UPDATED" | "USER_PASSWORD_RESET" | "USER_DELETED",
  target: { email: string; fullName: string },
  details: Record<string, unknown> = {},
): Promise<void> {
  if (context.mode !== "live") return;
  try {
    await db.insert(auditLog).values({
      paymentAdviceId: null,
      action,
      actor: `${context.actor.fullName} (administrator)`,
      ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      details: { target: `${target.fullName} <${target.email}>`, ...details },
    });
  } catch (error) {
    // The change itself already succeeded; losing the log line must not undo or hide it.
    console.error("[Settings] could not write the user audit entry", error);
  }
}
