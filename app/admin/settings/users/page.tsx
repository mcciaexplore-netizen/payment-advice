import { notFound } from "next/navigation";
import { UsersManager } from "@/components/admin/UsersManager";
import { getAdminSession } from "@/lib/admin-session";
import { canManageUsers } from "@/lib/user-management/access";

export const dynamic = "force-dynamic";

/** Settings > Users: add, edit, reset the password of and delete logins.
 * Only a developer account sees it (USER_MANAGEMENT_DEVELOPER_EMAILS), and only
 * once it is switched on (a made-up-people preview outside production). Every
 * action also checks that in /api/admin/users, so hiding this page is never the
 * only protection. */
export default async function UsersSettingsPage() {
  const session = await getAdminSession();
  if (!(await canManageUsers(session))) notFound();
  return <UsersManager />;
}
