import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-session";
import { dashboardLinksFor } from "@/lib/desk-dashboards";
import { canManageUsers } from "@/lib/user-management/config";

export const runtime = "nodejs";

/** Who is signed in, for the Payment Desk's Login menu: the caller's own
 * name and the dashboards their own session can open. Nothing about anyone
 * else, and nothing when signed out. */
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ signedIn: false }, { headers: { "Cache-Control": "private, no-store" } });
  return NextResponse.json(
    {
      signedIn: true,
      fullName: session.fullName,
      dashboards: dashboardLinksFor(session.roles),
      // Settings (add, edit and delete logins): only for an all-access
      // administrator, and only while the screen is switched on or previewed.
      // Left out entirely otherwise, so everyone else's answer is unchanged.
      ...(canManageUsers(session) ? { settings: { href: "/admin/settings/users", title: "Settings", description: "Add, edit and delete user logins" } } : {}),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
