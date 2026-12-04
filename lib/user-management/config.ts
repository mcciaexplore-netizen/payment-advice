import { hasRole, type AdminSessionPayload } from "@/lib/auth";

/** Switch for the Settings > Users screen (add, edit and remove logins). It
 * changes who can administer access, so it stays off until the owner approves
 * and sets USER_MANAGEMENT_ENABLED=true. That includes local development:
 * dev and prod share one database, so outside production the screen is a
 * preview that works on made-up sample users in memory and never touches the
 * real accounts. */
export function userManagementEnabled(): boolean {
  return process.env.USER_MANAGEMENT_ENABLED === "true";
}

/** Whether the Settings menu item and screen exist: always in local
 * development (as a preview while the switch is off), only with the switch on
 * in production. */
export function userManagementVisible(): boolean {
  return process.env.NODE_ENV !== "production" || userManagementEnabled();
}

/** Only an "All access" Finance administrator may manage logins. */
export function canManageUsers(session: Pick<AdminSessionPayload, "roles"> | null | undefined): boolean {
  return userManagementVisible() && hasRole(session, "ALL");
}
