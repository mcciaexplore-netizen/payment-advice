import { eq } from "drizzle-orm";
import { hasRole, type AdminSessionPayload } from "@/lib/auth";
import { db } from "@/lib/db";
import { adminUsers } from "@/lib/db/schema";
import { developerEmails, userManagementVisible } from "./config";

type SessionLike = Pick<AdminSessionPayload, "adminUserId" | "roles"> | null | undefined;

/** Whether this session belongs to one of the developer accounts. Three things
 * must all hold: it carries the ALL role; its account's email is listed in
 * USER_MANAGEMENT_DEVELOPER_EMAILS; and that account is still switched on. The
 * email is read from the database on every check, not trusted from the session
 * cookie, so deleting or switching off the developer login shuts Settings at
 * once. Nothing listed means nobody. */
export async function isSettingsDeveloper(session: SessionLike): Promise<boolean> {
  if (!session || !hasRole(session, "ALL")) return false;
  const allowed = developerEmails();
  if (allowed.length === 0) return false;
  const [account] = await db
    .select({ email: adminUsers.email, isActive: adminUsers.isActive })
    .from(adminUsers)
    .where(eq(adminUsers.id, session.adminUserId))
    .limit(1);
  return Boolean(account?.isActive && allowed.includes(account.email.trim().toLowerCase()));
}

/** Who may see and use Settings > Users: a developer account, and only while the
 * screen exists (switched on, or a preview outside production). */
export async function canManageUsers(session: SessionLike): Promise<boolean> {
  return userManagementVisible() && (await isSettingsDeveloper(session));
}
