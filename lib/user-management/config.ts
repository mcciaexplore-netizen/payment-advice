/** Switches for the Settings > Users screen (add, edit and remove logins). It
 * changes who can administer access, so it stays off until the owner approves
 * and sets USER_MANAGEMENT_ENABLED=true. That includes local development:
 * dev and prod share one database, so outside production, with the switch off,
 * the screen is a preview that works on made-up sample users in memory and
 * never touches the real accounts. With the switch on (in production or in
 * .env.local) it works on the real logins. */
export function userManagementEnabled(): boolean {
  return process.env.USER_MANAGEMENT_ENABLED === "true";
}

/** Whether the Settings menu item and screen exist: always in local
 * development (as a preview while the switch is off), only with the switch on
 * in production. */
export function userManagementVisible(): boolean {
  return process.env.NODE_ENV !== "production" || userManagementEnabled();
}

/** The developer accounts allowed into Settings: the emails in
 * USER_MANAGEMENT_DEVELOPER_EMAILS (comma separated, any letter case). Nothing
 * set means nobody, so the screen can never open by accident. The emails live in
 * the environment, not in the code, so they are not in the repository. */
export function developerEmails(): string[] {
  return (process.env.USER_MANAGEMENT_DEVELOPER_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}
