import { getAdminSession } from "@/lib/admin-session";
import { hashPassword } from "@/lib/admin-users";
import { canManageUsers } from "./access";
import { userManagementEnabled } from "./config";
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
  | { ok: false; status: 401 | 404; error: string };

/** Who may use the Users screen, and on what. Every Users route and page asks
 * this first: signed in, a developer account (see `isSettingsDeveloper`), and
 * the screen switched on (or running as a preview outside production). Anyone
 * else, however senior, gets "not found": for them the screen does not exist. */
export async function resolveUserManagement(): Promise<UserManagementAccess> {
  const session = await getAdminSession();
  if (!session) return { ok: false, status: 401, error: "Not signed in." };
  if (!(await canManageUsers(session))) return { ok: false, status: 404, error: "Not found." };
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
