import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Who can see Settings > Users: the switch, the Payment Desk menu item, the
 * page, and the sign-in gate in front of the page and its API. */
const state = vi.hoisted(() => ({ session: null as null | { adminUserId: string; fullName: string; roles: string[]; recommendingAuthorityId: null } }));
vi.mock("@/lib/admin-session", () => ({ getAdminSession: async () => state.session }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/components/admin/UsersManager", () => ({ UsersManager: () => null }));

import { createAdminSessionToken } from "@/lib/auth";
import { proxy } from "../../proxy";
import { GET as sessionRoute } from "../../app/api/session/route";
import UsersSettingsPage from "../../app/admin/settings/users/page";
import { canManageUsers, userManagementEnabled, userManagementVisible } from "./config";

const as = (roles: string[]) => ({ adminUserId: "u1", fullName: "Someone", roles, recommendingAuthorityId: null as null });

describe("the switch and who may manage logins", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is on only when USER_MANAGEMENT_ENABLED is exactly 'true'", () => {
    for (const value of ["", "1", "TRUE", "yes", "false"]) { vi.stubEnv("USER_MANAGEMENT_ENABLED", value); expect(userManagementEnabled()).toBe(false); }
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "true");
    expect(userManagementEnabled()).toBe(true);
  });

  it("exists in production only with the switch on, and always (as a preview) in development", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    expect(userManagementVisible()).toBe(false);
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "true");
    expect(userManagementVisible()).toBe(true);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    expect(userManagementVisible()).toBe(true);
  });

  it("only an all-access administrator may manage logins, and not while the screen does not exist", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "true");
    expect(canManageUsers({ roles: ["ALL"] })).toBe(true);
    expect(canManageUsers({ roles: ["ALL", "AUTHORITY", "SELF"] })).toBe(true);
    for (const role of ["PAYMENT_ADVICE", "CASH_VOUCHER", "AUTHORITY", "BRANCH", "DEPARTMENT", "SELF", "CASH_RECEIPT"]) expect(canManageUsers({ roles: [role as never] }), role).toBe(false);
    expect(canManageUsers(null)).toBe(false);
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    expect(canManageUsers({ roles: ["ALL"] })).toBe(false);
  });
});

describe("Settings in the Payment Desk menu (/api/session)", () => {
  beforeEach(() => { vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("USER_MANAGEMENT_ENABLED", "true"); });
  afterEach(() => vi.unstubAllEnvs());

  it("is offered to an all-access administrator, pointing at the Users screen", async () => {
    state.session = as(["ALL", "SELF"]);
    const body = await (await sessionRoute()).json();
    expect(body.settings).toEqual({ href: "/admin/settings/users", title: "Settings", description: "Add, edit and delete user logins" });
    expect(body.dashboards.length).toBeGreaterThan(0);
  });

  it("is not offered to anyone else, or while the screen is off in production", async () => {
    for (const roles of [["SELF"], ["AUTHORITY"], ["PAYMENT_ADVICE"], ["CASH_VOUCHER"], ["BRANCH"]]) {
      state.session = as(roles);
      expect(await (await sessionRoute()).json(), roles.join()).not.toHaveProperty("settings");
    }
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    state.session = as(["ALL"]);
    expect(await (await sessionRoute()).json()).not.toHaveProperty("settings");
  });

  it("is absent when signed out", async () => {
    state.session = null;
    expect(await (await sessionRoute()).json()).toEqual({ signedIn: false });
  });
});

describe("the Users page", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("opens for an all-access administrator and is 'not found' for everyone else, signed in or not", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "true");
    state.session = as(["ALL"]);
    expect(await UsersSettingsPage()).toBeTruthy();
    for (const roles of [["SELF"], ["PAYMENT_ADVICE"], ["AUTHORITY"]]) { state.session = as(roles); await expect(UsersSettingsPage()).rejects.toThrow("NEXT_NOT_FOUND"); }
    state.session = null;
    await expect(UsersSettingsPage()).rejects.toThrow("NEXT_NOT_FOUND");
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    state.session = as(["ALL"]);
    await expect(UsersSettingsPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("the sign-in gate in front of Settings > Users and its API", () => {
  // (Other tests here unstub the environment after each run, so this is set per test.)
  beforeEach(() => { vi.stubEnv("AUTH_SECRET", "test-secret-at-least-this-long-for-hs256"); });
  async function visit(path: string, roles: string[] | null) {
    const headers: Record<string, string> = {};
    if (roles) headers.cookie = `mccia_admin_session=${await createAdminSessionToken({ adminUserId: "u1", fullName: "User", roles: roles as never, recommendingAuthorityId: null })}`;
    return proxy(new NextRequest(`http://localhost${path}`, { headers }));
  }
  const location = (response: Response) => response.headers.get("location");

  it("signed out or without a Finance role: the page goes to the Finance login and the API says 401", async () => {
    for (const roles of [null, ["SELF"], ["AUTHORITY"], ["BRANCH"]]) {
      expect(location(await visit("/admin/settings/users", roles)), String(roles)).toBe("http://localhost/admin/login");
      const api = await visit("/api/admin/users", roles);
      expect(api.status, String(roles)).toBe(401);
    }
  });

  it("with a Finance role the gate lets the request through (the route itself then still requires all access)", async () => {
    for (const roles of [["ALL"], ["PAYMENT_ADVICE"], ["CASH_VOUCHER"]]) {
      expect(location(await visit("/admin/settings/users", roles))).toBeNull();
      expect((await visit("/api/admin/users", roles)).status).toBe(200);
    }
  });
});
