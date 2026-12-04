import { getAdminSession } from "@/lib/admin-session";
import { hashPassword } from "@/lib/admin-users";
import { canManageUsers, userManagementEnabled } from "./config";
import { DbUserStore } from "./db-store";
import { createUserService, type UserService } from "./service";
import { previewStore, type UserStore } from "./store";

export type UserManagementContext = {
  /** "live": the real logins. "preview": made-up sample people in memory. */
  mode: "live" | "preview";
  actor: { adminUserId: string; fullName: string };
  store: UserStore;
  service: UserService;
};

export type UserManagementAccess =
  | { ok: true; context: UserManagementContext }
  | { ok: false; status: 401 | 403 | 404; error: string };

/** Who may use the Users screen, and on what. Every Users route and page asks
 * this first: signed in, holding "all access", and the screen switched on (or
 * running as a preview outside production). Anything else is refused, and with
 * the screen off in production it simply does not exist (404). */
export async function resolveUserManagement(): Promise<UserManagementAccess> {
  const session = await getAdminSession();
  if (!session) return { ok: false, status: 401, error: "Not signed in." };
  if (!canManageUsers(session)) {
    // Hide that the screen exists from anyone who could not use it anyway.
    return session.roles.includes("ALL") ? { ok: false, status: 404, error: "Not found." } : { ok: false, status: 403, error: "Only an all-access administrator can manage logins." };
  }
  const live = userManagementEnabled();
  const store: UserStore = live ? new DbUserStore() : previewStore();
  return {
    ok: true,
    context: {
      mode: live ? "live" : "preview",
      actor: { adminUserId: session.adminUserId, fullName: session.fullName },
      store,
      service: createUserService(store, { hash: hashPassword }),
    },
  };
}
